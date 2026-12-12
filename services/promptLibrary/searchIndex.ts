/**
 * Prompt Beacon search index (in-memory BM25F).
 *
 * Purpose: rank library documents for a query exactly the way Perfect Prompts ranked them
 * with SQLite FTS5: columns `path, name, area, artifact_type, runtime, body` weighted
 * 3.5 / 5.0 / 1.2 / 2.0 / 1.2 / 1.0, Okapi BM25 (k1 = 1.2, b = 0.75) over the whole row,
 * broad terms OR-matched as prefixes, quoted phrases all required as exact token sequences,
 * and metadata filters (area, type, runtime, source scope, path prefix).
 *
 * External dependencies: none; runs in Node, a Web Worker, or the main thread.
 * Fallback semantics: an empty or stop-word-only query returns no hits (as Perfect Prompts
 * did); a malformed query throws `QuerySyntaxError` from the parser.
 * Timeout strategy: building is O(total tokens); a search is O(postings touched) plus
 * snippet work bounded by `MAX_SNIPPET_SCAN_CHARS` per returned hit.
 */
import { fieldsMatchAllPhrases, parseSearchQuery } from './queryParser.ts';
import { buildSnippet } from './snippet.ts';
import { tokenize } from './textTokenizer.ts';
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  type IndexStatus,
  type LibraryDocument,
  type SearchHit,
  type SearchRequest,
} from './types.ts';

/** FTS5 bm25() column weights used by Perfect Prompts, in column order. */
export const COLUMN_WEIGHTS = { path: 3.5, name: 5.0, area: 1.2, artifactType: 2.0, runtime: 1.2, body: 1.0 } as const;
const K1 = 1.2;
const B = 0.75;
const MIN_IDF = 1e-6;

/** Postings stored as parallel arrays: document ids (ascending) and weighted term frequency. */
interface Posting {
  docs: number[];
  weights: number[];
}

const columnText = (doc: LibraryDocument): Array<[text: string, weight: number]> => [
  [doc.path, COLUMN_WEIGHTS.path],
  [doc.name, COLUMN_WEIGHTS.name],
  [doc.area, COLUMN_WEIGHTS.area],
  [doc.artifactType, COLUMN_WEIGHTS.artifactType],
  [doc.runtime, COLUMN_WEIGHTS.runtime],
  [doc.body, COLUMN_WEIGHTS.body],
];

const lowerBound = (sorted: string[], target: string): number => {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
};

const clampLimit = (limit: number | undefined): number =>
  Math.max(1, Math.min(Math.trunc(limit ?? DEFAULT_SEARCH_LIMIT) || DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT));

/** One query unit after tokenization: a token, either prefix-expanded or exact. */
interface QueryUnit {
  token: string;
  prefix: boolean;
}

export class LibrarySearchIndex {
  private readonly documents: LibraryDocument[];
  private readonly byPath = new Map<string, number>();
  private readonly postings = new Map<string, Posting>();
  private readonly docLengths: Float64Array;
  private readonly vocabulary: string[];
  private readonly averageLength: number;
  readonly builtAt: string;

  /**
   * Builds the index.
   *
   * @param documents - Nodes with extracted bodies; the array is retained, not copied.
   * @param builtAt - ISO timestamp describing when the underlying corpus was captured.
   */
  constructor(documents: LibraryDocument[], builtAt: string = new Date().toISOString()) {
    this.documents = documents;
    this.builtAt = builtAt;
    this.docLengths = new Float64Array(documents.length);
    let totalLength = 0;
    documents.forEach((doc, docId) => {
      this.byPath.set(doc.path, docId);
      const local = new Map<string, number>();
      let length = 0;
      for (const [text, weight] of columnText(doc)) {
        for (const token of tokenize(text)) {
          local.set(token, (local.get(token) ?? 0) + weight);
          length += 1;
        }
      }
      this.docLengths[docId] = length;
      totalLength += length;
      for (const [token, weight] of local) {
        let posting = this.postings.get(token);
        if (!posting) {
          posting = { docs: [], weights: [] };
          this.postings.set(token, posting);
        }
        posting.docs.push(docId);
        posting.weights.push(weight);
      }
    });
    this.averageLength = documents.length ? totalLength / documents.length : 0;
    this.vocabulary = Array.from(this.postings.keys()).sort();
  }

  /** Number of indexed nodes. */
  get size(): number {
    return this.documents.length;
  }

  /**
   * Returns a document (metadata and body) by library-relative path.
   *
   * @param path - Library-relative POSIX path.
   * @returns The document, or `undefined` when the path is not indexed.
   */
  get(path: string): LibraryDocument | undefined {
    const docId = this.byPath.get(path);
    return docId === undefined ? undefined : this.documents[docId];
  }

  /** All indexed documents in index order (directories and files). */
  all(): readonly LibraryDocument[] {
    return this.documents;
  }

  /**
   * Runs a ranked search.
   *
   * @param request - Query text, optional filters and limit (clamped to 1..500).
   * @returns Hits ordered by descending score, then path.
   * @throws QuerySyntaxError for an unbalanced double quote.
   */
  search(request: SearchRequest): SearchHit[] {
    const parsed = parseSearchQuery(request.query);
    const termUnits: QueryUnit[] = parsed.terms.flatMap(term => tokenize(term).map(token => ({ token, prefix: true })));
    const phraseTokenSets = parsed.quotedPhrases.map(phrase => tokenize(phrase.raw));
    if (!termUnits.length && !phraseTokenSets.some(tokens => tokens.length)) return [];

    const passesFilters = this.filterPredicate(request);
    const termScores = termUnits.map(unit => this.unitScores(unit));
    const phraseScores = phraseTokenSets.flat().map(token => this.unitScores({ token, prefix: false }));

    let candidates: Set<number>;
    if (phraseTokenSets.length) {
      candidates = this.intersectPhraseCandidates(phraseTokenSets);
      if (termScores.length) {
        const anyTerm = new Set(termScores.flatMap(scores => Array.from(scores.keys())));
        candidates = new Set(Array.from(candidates).filter(docId => anyTerm.has(docId)));
      }
    } else {
      candidates = new Set(termScores.flatMap(scores => Array.from(scores.keys())));
    }

    const ranked: Array<{ docId: number; score: number }> = [];
    for (const docId of candidates) {
      const doc = this.documents[docId];
      if (!passesFilters(doc)) continue;
      if (parsed.quotedPhrases.length && !fieldsMatchAllPhrases(parsed.quotedPhrases, doc.path, doc.name, doc.body)) {
        continue;
      }
      let score = 0;
      for (const scores of termScores) score += scores.get(docId) ?? 0;
      for (const scores of phraseScores) score += scores.get(docId) ?? 0;
      ranked.push({ docId, score });
    }
    ranked.sort((left, right) =>
      right.score - left.score || (this.documents[left.docId].path < this.documents[right.docId].path ? -1 : 1));

    const units = [...termUnits, ...phraseTokenSets.flat().map(token => ({ token, prefix: false }))];
    const isMatch = (token: string) => units.some(unit => (unit.prefix ? token.startsWith(unit.token) : token === unit.token));
    return ranked.slice(0, clampLimit(request.limit)).map(({ docId, score }) => {
      const doc = this.documents[docId];
      return {
        path: doc.path,
        name: doc.name,
        area: doc.area,
        artifactType: doc.artifactType,
        runtime: doc.runtime,
        sourceScope: doc.sourceScope,
        kind: doc.kind,
        extension: doc.extension,
        contentIndexed: doc.contentIndexed,
        snippet: buildSnippet(doc.body, doc.path, isMatch),
        score,
      };
    });
  }

  /**
   * Summarizes the index for the status view.
   *
   * @param sourceLabel - Human-readable name of where the corpus came from.
   * @param errorCount - Extraction errors reported by the loader.
   * @returns Counts by area and artifact type plus file totals.
   */
  status(sourceLabel: string, errorCount = 0): IndexStatus {
    const areaCounts: Record<string, number> = {};
    const typeCounts: Record<string, number> = {};
    let indexed = 0;
    let skipped = 0;
    for (const doc of this.documents) {
      areaCounts[doc.area] = (areaCounts[doc.area] ?? 0) + 1;
      typeCounts[doc.artifactType] = (typeCounts[doc.artifactType] ?? 0) + 1;
      if (doc.kind === 'file') {
        if (doc.contentIndexed) indexed += 1;
        else skipped += 1;
      }
    }
    return {
      sourceLabel,
      builtAt: this.builtAt,
      nodeCount: this.documents.length,
      indexedFileCount: indexed,
      skippedFileCount: skipped,
      errorCount,
      areaCounts,
      typeCounts,
    };
  }

  /** BM25 contribution per document for one query unit (prefix units sum all expansions). */
  private unitScores(unit: QueryUnit): Map<number, number> {
    const weighted = new Map<number, number>();
    const add = (posting: Posting) => {
      for (let index = 0; index < posting.docs.length; index += 1) {
        const docId = posting.docs[index];
        weighted.set(docId, (weighted.get(docId) ?? 0) + posting.weights[index]);
      }
    };
    if (unit.prefix) {
      for (let index = lowerBound(this.vocabulary, unit.token); index < this.vocabulary.length; index += 1) {
        const token = this.vocabulary[index];
        if (!token.startsWith(unit.token)) break;
        add(this.postings.get(token)!);
      }
    } else {
      const posting = this.postings.get(unit.token);
      if (posting) add(posting);
    }
    const total = this.documents.length;
    const matching = weighted.size;
    const idf = Math.max(MIN_IDF, Math.log((total - matching + 0.5) / (matching + 0.5)));
    const scores = new Map<number, number>();
    for (const [docId, tf] of weighted) {
      const norm = 1 - B + B * (this.docLengths[docId] / (this.averageLength || 1));
      scores.set(docId, idf * ((tf * (K1 + 1)) / (tf + K1 * norm)));
    }
    return scores;
  }

  private intersectPhraseCandidates(phraseTokenSets: string[][]): Set<number> {
    let result: Set<number> | null = null;
    for (const token of phraseTokenSets.flat()) {
      const docs: number[] = this.postings.get(token)?.docs ?? [];
      const previous: Set<number> | null = result;
      result = new Set(previous ? docs.filter(docId => previous.has(docId)) : docs);
      if (!result.size) break;
    }
    return result ?? new Set<number>();
  }

  private filterPredicate(request: SearchRequest): (doc: LibraryDocument) => boolean {
    const prefix = request.pathPrefix ? request.pathPrefix.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') : '';
    return doc =>
      (!request.area || doc.area === request.area)
      && (!request.artifactType || doc.artifactType === request.artifactType)
      && (!request.runtime || doc.runtime === request.runtime)
      && (!request.sourceScope || doc.sourceScope === request.sourceScope)
      && (!prefix || doc.path.startsWith(prefix));
  }
}
