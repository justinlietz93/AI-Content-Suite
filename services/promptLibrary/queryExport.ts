/**
 * Prompt Beacon query exports and batch execution.
 *
 * Purpose: capture a query and its ranked matches as a portable JSON document (schema
 * `perfect-prompts.prompt-beacon.query.v1`, unchanged from Perfect Prompts so existing
 * consumers keep working) and run batches of queries with per-query timing and errors.
 * Field names inside `ranked_matches` keep the snake_case of the original exports.
 *
 * External dependencies: none; the caller decides where exports go (download, clipboard).
 * Fallback semantics: a failing query in a batch is captured with its error message and
 * does not stop the remaining queries.
 * Timeout strategy: not applicable; searches are synchronous and in-memory.
 */
import { splitBatchQueries } from './queryParser.ts';
import type { LibrarySearchIndex } from './searchIndex.ts';
import {
  DEFAULT_BATCH_LIMIT,
  QUERY_EXPORT_SCHEMA,
  type BatchQueryResult,
  type SearchHit,
  type SearchRequest,
} from './types.ts';

export interface BatchContext {
  batchExecutionId: string;
  position: number;
  queryCount: number;
}

/** Portable export of one query. */
export interface QueryExport {
  schema: typeof QUERY_EXPORT_SCHEMA;
  captured_at: string;
  root: string;
  query: {
    text: string;
    area: string | null;
    artifact_type: string | null;
    runtime: string | null;
    source_scope: string | null;
    path_prefix: string | null;
    limit: number | null;
    returned_count: number;
    search_duration_ms: number | null;
  };
  batch: { batch_execution_id: string; position: number; query_count: number } | null;
  ranked_matches: Array<Record<string, unknown>>;
}

const randomHex = (length: number): string => {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').slice(0, length);
};

const compactStamp = (date: Date): string => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '');

/** Identifier like `bq_20261212T101500_ab12cd34ef`, as Perfect Prompts generated. */
export const newBatchExecutionId = (now: Date = new Date()): string => `bq_${compactStamp(now)}_${randomHex(10)}`;

/** File name like `query_20261212T101500_ab12cd34ef.json`. */
export const exportFileName = (now: Date = new Date()): string => `query_${compactStamp(now)}_${randomHex(10)}.json`;

/**
 * Builds a query export.
 *
 * @param root - Label of the library source (e.g. `Bundled library` or a folder name).
 * @param request - The request that produced `hits`.
 * @param hits - Ranked hits.
 * @param durationMs - Search duration, if measured.
 * @param batch - Batch context, when the query ran as part of a batch.
 * @returns Export document ready for `JSON.stringify`.
 */
export const captureQuery = (
  root: string,
  request: SearchRequest,
  hits: SearchHit[],
  durationMs: number | null = null,
  batch: BatchContext | null = null,
): QueryExport => ({
  schema: QUERY_EXPORT_SCHEMA,
  captured_at: new Date().toISOString(),
  root,
  query: {
    text: request.query,
    area: request.area ?? null,
    artifact_type: request.artifactType ?? null,
    runtime: request.runtime ?? null,
    source_scope: request.sourceScope ?? null,
    path_prefix: request.pathPrefix ?? null,
    limit: request.limit ?? null,
    returned_count: hits.length,
    search_duration_ms: durationMs === null ? null : Math.round(durationMs * 1000) / 1000,
  },
  batch: batch ? { batch_execution_id: batch.batchExecutionId, position: batch.position, query_count: batch.queryCount } : null,
  ranked_matches: hits.map((hit, index) => ({
    path: hit.path,
    name: hit.name,
    area: hit.area,
    artifact_type: hit.artifactType,
    runtime: hit.runtime,
    source_scope: hit.sourceScope,
    kind: hit.kind,
    extension: hit.extension,
    content_indexed: hit.contentIndexed,
    snippet: hit.snippet,
    // FTS5 bm25() reports better matches as more negative numbers; keep that convention.
    rank: -hit.score,
    position: index + 1,
  })),
});

/**
 * Runs every query in a batch.
 *
 * @param index - Search index.
 * @param text - Batch input (one query per line, or comma-separated on one line).
 * @param limit - Per-query hit limit (default 40, as in Perfect Prompts).
 * @param filters - Optional filters applied to every query.
 * @returns One result per query, in input order.
 * @throws QuerySyntaxError when the batch text itself has an unclosed quote.
 */
export const runBatch = (
  index: LibrarySearchIndex,
  text: string,
  limit: number = DEFAULT_BATCH_LIMIT,
  filters: Omit<SearchRequest, 'query' | 'limit'> = {},
): BatchQueryResult[] =>
  splitBatchQueries(text).map(query => {
    const started = performance.now();
    try {
      const hits = index.search({ ...filters, query, limit });
      return { query, hits, durationMs: performance.now() - started };
    } catch (error) {
      return { query, hits: [], durationMs: performance.now() - started, error: (error as Error).message };
    }
  });

/**
 * Builds the export documents for a batch, one per query, sharing a batch execution id.
 *
 * @param root - Library source label.
 * @param results - Output of `runBatch`.
 * @param limit - Limit used for the batch.
 * @param filters - Filters used for the batch.
 * @returns Export documents in batch order.
 */
export const captureBatch = (
  root: string,
  results: BatchQueryResult[],
  limit: number,
  filters: Omit<SearchRequest, 'query' | 'limit'> = {},
): QueryExport[] => {
  const batchExecutionId = newBatchExecutionId();
  return results.map((result, index) =>
    captureQuery(root, { ...filters, query: result.query, limit }, result.hits, result.durationMs, {
      batchExecutionId,
      position: index + 1,
      queryCount: results.length,
    }));
};
