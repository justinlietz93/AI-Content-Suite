/**
 * PDF text-layer reader factory for library indexing.
 *
 * Purpose: read the embedded text of a PDF page by page using pdf.js, stopping once a byte
 * budget is reached. Library indexing never OCRs (Perfect Prompts used pypdf, which also
 * reads only the text layer), so scanned PDFs index by path and name only.
 *
 * External dependencies: a pdf.js `getDocument` function injected by the caller — the
 * legacy Node build in the build script, the browser build (with its worker) in the app.
 * Fallback semantics: errors from pdf.js propagate so the corpus builder can count them.
 * Timeout strategy: bounded by `maxBytes`; the loading task is always destroyed.
 */
import type { PdfTextReader } from './textExtraction.ts';

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfPageLike {
  getTextContent(): Promise<{ items: unknown[] }>;
}

interface PdfDocumentLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

interface PdfLoadingTaskLike {
  promise: Promise<PdfDocumentLike>;
  destroy(): Promise<void>;
}

/** Minimal shape of pdf.js `getDocument` used here. */
export type PdfGetDocument = (source: { data: Uint8Array; isEvalSupported?: boolean; verbosity?: number }) => PdfLoadingTaskLike;

const itemsToText = (items: unknown[]): string =>
  (items as PdfTextItem[]).map(item => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('');

/**
 * Creates a `PdfTextReader` backed by pdf.js.
 *
 * @param getDocument - pdf.js `getDocument`.
 * @returns Reader that returns page texts joined by newlines.
 */
export const createPdfTextReader = (getDocument: PdfGetDocument): PdfTextReader => async (bytes, maxBytes) => {
  // pdf.js may transfer (detach) the buffer it is given, so hand it a copy.
  const task = getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const encoder = new TextEncoder();
    const pieces: string[] = [];
    let length = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages && length < maxBytes; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const text = itemsToText((await page.getTextContent()).items);
      pieces.push(text);
      length += encoder.encode(text).length;
    }
    return pieces.join('\n');
  } finally {
    await task.destroy();
  }
};
