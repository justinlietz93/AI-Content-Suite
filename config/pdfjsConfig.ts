/**
 * pdf.js worker configuration.
 *
 * Purpose: single source for the pdf.js worker URL so every pdf.js consumer (PDF input
 * extraction and Prompt Library indexing) loads a worker that matches the npm package.
 *
 * External dependencies: jsDelivr CDN (HTTPS) for the worker script.
 * Fallback semantics: none; pdf.js reports a load error if the worker can't be fetched.
 * Timeout strategy: governed by the browser's script loading.
 */

/** Must match the exact `pdfjs-dist` version in package.json. */
export const PDFJS_VERSION = '6.5.438';

export const PDFJS_WORKER_SRC = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;
