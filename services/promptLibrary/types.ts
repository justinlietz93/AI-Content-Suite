/**
 * Prompt Library contracts.
 *
 * Purpose: stable data shapes shared by the Prompt Library build script (Node), the search
 * engine (browser worker or in-process), and the React views. These are the TypeScript
 * successors of the Perfect Prompts `contracts/dto.py` dataclasses, so exported query files
 * keep the same field meanings.
 *
 * External dependencies: none (pure types and constants).
 * Fallback semantics: not applicable.
 * Timeout strategy: not applicable; no I/O happens here.
 */

/** The kind of filesystem node an index entry describes. */
export type LibraryNodeKind = 'file' | 'directory';

/** Path-derived classification of one library artifact. */
export interface ArtifactClassification {
  area: string;
  artifactType: string;
  runtime: string;
  sourceScope: 'project' | 'external_reference';
}

/** Metadata for one indexed node (file or directory), relative to the library root. */
export interface LibraryNode extends ArtifactClassification {
  /** POSIX path relative to the library root, e.g. `Prompts/Templates/x.md`. */
  path: string;
  name: string;
  kind: LibraryNodeKind;
  /** Lower-cased extension including the dot, or `''` for directories. */
  extension: string;
  size: number;
  /** Modification time in milliseconds; used by incremental sync. */
  mtimeMs: number;
  /** True when searchable text was extracted for this file. */
  contentIndexed: boolean;
}

/** A node together with its extracted searchable text (empty for directories). */
export interface LibraryDocument extends LibraryNode {
  body: string;
}

/** Search filters and limits; mirrors Perfect Prompts `SearchRequest`. */
export interface SearchRequest {
  query: string;
  area?: string | null;
  artifactType?: string | null;
  runtime?: string | null;
  sourceScope?: string | null;
  pathPrefix?: string | null;
  limit?: number;
}

/** One ranked match. `snippet` is HTML-escaped text with `<mark>` around matched tokens. */
export interface SearchHit {
  path: string;
  name: string;
  area: string;
  artifactType: string;
  runtime: string;
  sourceScope: ArtifactClassification['sourceScope'];
  kind: LibraryNodeKind;
  extension: string;
  contentIndexed: boolean;
  snippet: string;
  /** BM25 score; higher is better. */
  score: number;
}

/** Result of one query inside a batch run. */
export interface BatchQueryResult {
  query: string;
  hits: SearchHit[];
  durationMs: number;
  error?: string;
}

/** Summary counts of an index build or sync, mirroring Perfect Prompts `IndexReport`. */
export interface IndexReport {
  nodes: number;
  indexedFiles: number;
  skippedFiles: number;
  errors: number;
  added: number;
  updated: number;
  removed: number;
}

/** Index status shown in the Library status view. */
export interface IndexStatus {
  sourceLabel: string;
  builtAt: string | null;
  nodeCount: number;
  indexedFileCount: number;
  skippedFileCount: number;
  errorCount: number;
  areaCounts: Record<string, number>;
  typeCounts: Record<string, number>;
}

/** Catalog file written by the build script and served at `prompt-library/catalog.json`. */
export interface LibraryCatalogFile {
  schema: typeof CATALOG_SCHEMA;
  builtAt: string;
  report: IndexReport;
  nodes: LibraryNode[];
}

/** Corpus file: extracted bodies keyed by path (only files with text are present). */
export interface LibraryCorpusFile {
  schema: typeof CORPUS_SCHEMA;
  builtAt: string;
  bodies: Record<string, string>;
}

export const CATALOG_SCHEMA = 'ai-content-suite.prompt-library.catalog.v1' as const;
export const CORPUS_SCHEMA = 'ai-content-suite.prompt-library.corpus.v1' as const;
/** Kept identical to Perfect Prompts so existing tooling can read exported queries. */
export const QUERY_EXPORT_SCHEMA = 'perfect-prompts.prompt-beacon.query.v1' as const;

export const DEFAULT_SEARCH_LIMIT = 100;
export const MAX_SEARCH_LIMIT = 500;
export const DEFAULT_BATCH_LIMIT = 40;
