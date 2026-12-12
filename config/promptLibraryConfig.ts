/**
 * Prompt Library runtime configuration.
 *
 * Purpose: one place for the Prompt Library's asset locations, fetch timeout and preview
 * limits, so no numeric timeouts are hard-coded in services or tests.
 *
 * External dependencies: Vite's `import.meta.env.BASE_URL` (falls back to `/`).
 * Fallback semantics: not applicable.
 * Timeout strategy: `LIBRARY_FETCH_TIMEOUT_MS` bounds each bundled-index request; the corpus
 * is ~30 MB uncompressed, so the budget is generous.
 */

const baseUrl = (): string => {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  return env?.BASE_URL ?? '/';
};

/** URL of the build-time catalog (metadata for every node). */
export const libraryCatalogUrl = (): string => `${baseUrl()}prompt-library/catalog.json`;

/** URL of the build-time corpus (extracted text per file). */
export const libraryCorpusUrl = (): string => `${baseUrl()}prompt-library/corpus.json`;

/** Upper bound for fetching each bundled index file. */
export const LIBRARY_FETCH_TIMEOUT_MS = 120_000;

/** Previews longer than this are truncated (same limit as the Perfect Prompts desktop app). */
export const PREVIEW_CHAR_LIMIT = 160_000;

/** Label used for the bundled corpus in status lines and exports. */
export const BUNDLED_SOURCE_LABEL = 'Bundled library';
