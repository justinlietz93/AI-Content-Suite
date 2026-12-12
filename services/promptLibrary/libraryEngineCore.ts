/**
 * Prompt Library engine core.
 *
 * Purpose: own one `LibrarySearchIndex` and expose the operations the UI needs (load the
 * bundled corpus or a set of documents, search, batch, read, status). The same core runs
 * inside the Web Worker (`promptLibrary.worker.ts`) and in-process when workers are not
 * available (tests, very old browsers), so both paths behave identically.
 *
 * External dependencies: `fetch` for the bundled catalog/corpus (injectable for tests).
 * Fallback semantics: a failed or timed-out bundled fetch throws with the HTTP status or
 * timeout cause; the previous index (if any) stays active. Searching before a load throws
 * `LibraryNotLoadedError`.
 * Timeout strategy: each fetch is bounded by `AbortSignal.timeout(timeoutMs)` (callers pass
 * `LIBRARY_FETCH_TIMEOUT_MS`).
 */
import { runBatch } from './queryExport.ts';
import { LibrarySearchIndex } from './searchIndex.ts';
import {
  CATALOG_SCHEMA,
  CORPUS_SCHEMA,
  type BatchQueryResult,
  type IndexStatus,
  type LibraryCatalogFile,
  type LibraryCorpusFile,
  type LibraryDocument,
  type LibraryNode,
  type SearchHit,
  type SearchRequest,
} from './types.ts';

export class LibraryNotLoadedError extends Error {
  constructor() {
    super('The Prompt Library index has not been loaded yet.');
    this.name = 'LibraryNotLoadedError';
  }
}

export interface LibraryLoadResult {
  status: IndexStatus;
  nodes: LibraryNode[];
}

export interface BundledLoadRequest {
  catalogUrl: string;
  corpusUrl: string;
  sourceLabel: string;
  timeoutMs: number;
}

export interface DocumentsLoadRequest {
  documents: LibraryDocument[];
  sourceLabel: string;
  errorCount: number;
  builtAt?: string;
}

export interface SearchResponse {
  hits: SearchHit[];
  durationMs: number;
}

/** The operations offered by the engine; every method may be called across a worker boundary. */
export interface LibraryEngineApi {
  loadBundled(request: BundledLoadRequest): Promise<LibraryLoadResult>;
  loadDocuments(request: DocumentsLoadRequest): Promise<LibraryLoadResult>;
  search(request: SearchRequest): Promise<SearchResponse>;
  batch(text: string, limit: number, filters: Omit<SearchRequest, 'query' | 'limit'>): Promise<BatchQueryResult[]>;
  read(path: string): Promise<string | null>;
}

const fetchJson = async <T>(fetchImpl: typeof fetch, url: string, timeoutMs: number): Promise<T> => {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    throw new Error(`Could not load ${url} (HTTP ${response.status}). Run "npm run library:index" and reload.`);
  }
  return (await response.json()) as T;
};

const stripBody = ({ body: _body, ...node }: LibraryDocument): LibraryNode => node;

/**
 * Creates an engine core.
 *
 * @param fetchImpl - Fetch implementation (defaults to the global `fetch`).
 * @returns The engine API backed by a single in-memory index.
 */
export const createLibraryEngineCore = (fetchImpl: typeof fetch = (input, init) => fetch(input, init)): LibraryEngineApi => {
  let index: LibrarySearchIndex | null = null;

  const requireIndex = (): LibrarySearchIndex => {
    if (!index) throw new LibraryNotLoadedError();
    return index;
  };

  const install = (documents: LibraryDocument[], label: string, errors: number, builtAt?: string): LibraryLoadResult => {
    index = new LibrarySearchIndex(documents, builtAt);
    return { status: index.status(label, errors), nodes: documents.map(stripBody) };
  };

  return {
    async loadBundled({ catalogUrl, corpusUrl, sourceLabel, timeoutMs }) {
      const [catalog, corpus] = await Promise.all([
        fetchJson<LibraryCatalogFile>(fetchImpl, catalogUrl, timeoutMs),
        fetchJson<LibraryCorpusFile>(fetchImpl, corpusUrl, timeoutMs),
      ]);
      if (catalog.schema !== CATALOG_SCHEMA || corpus.schema !== CORPUS_SCHEMA) {
        throw new Error('The bundled Prompt Library index uses an unknown schema. Run "npm run library:index -- --rebuild".');
      }
      const documents = catalog.nodes.map(node => ({ ...node, body: corpus.bodies[node.path] ?? '' }));
      return install(documents, sourceLabel, catalog.report.errors, catalog.builtAt);
    },
    async loadDocuments({ documents, sourceLabel, errorCount, builtAt }) {
      return install(documents, sourceLabel, errorCount, builtAt);
    },
    async search(request) {
      const started = performance.now();
      const hits = requireIndex().search(request);
      return { hits, durationMs: performance.now() - started };
    },
    async batch(text, limit, filters) {
      return runBatch(requireIndex(), text, limit, filters);
    },
    async read(path) {
      return requireIndex().get(path)?.body ?? null;
    },
  };
};
