/**
 * Browser implementations of the library extraction dependencies.
 *
 * Purpose: supply `ExtractionDependencies` for local-folder sources: raw-deflate and gzip
 * decompression via the native `DecompressionStream`, and PDF text layers via pdf.js.
 *
 * External dependencies: `DecompressionStream` (all evergreen browsers), `pdfjs-dist`
 * (configured the first time a PDF is met; its worker comes from the URL in
 * `config/pdfjsConfig.ts`).
 * Fallback semantics: without `DecompressionStream`, archive members can't be read and the
 * extractor throws, which the corpus builder counts as an extraction error (path-only index).
 * Timeout strategy: none; all inputs are local and bounded by the extractor's size caps.
 */
import * as pdfjs from 'pdfjs-dist';
import { PDFJS_WORKER_SRC } from '../../config/pdfjsConfig';
import { createPdfTextReader, type PdfGetDocument } from './pdfText.ts';
import type { ExtractionDependencies, PdfTextReader } from './textExtraction.ts';

const decompress = async (data: Uint8Array, format: 'deflate-raw' | 'gzip'): Promise<Uint8Array> => {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress archives (DecompressionStream is unavailable).');
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

let pdfReader: PdfTextReader | null = null;

const getPdfReader = (): PdfTextReader => {
  if (!pdfReader) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
    pdfReader = createPdfTextReader(pdfjs.getDocument as unknown as PdfGetDocument);
  }
  return pdfReader;
};

/** Extraction dependencies for use on the browser main thread. */
export const browserExtraction: ExtractionDependencies = {
  inflateRaw: data => decompress(data, 'deflate-raw'),
  gunzip: data => decompress(data, 'gzip'),
  readPdfText: (bytes, maxBytes) => getPdfReader()(bytes, maxBytes),
};
