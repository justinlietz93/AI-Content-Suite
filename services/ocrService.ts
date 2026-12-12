/**
 * PDF text extraction: native text layer first, OCR only for pages that need it.
 *
 * Purpose: turn an uploaded PDF into plain text for the summarizer and other tools. Digital PDFs
 * already carry a text layer that pdf.js reads in milliseconds; only scanned/image-only pages are
 * rendered to a canvas and passed to Tesseract OCR. Previously every page of every PDF was OCR'd,
 * which was slow and less accurate than the embedded text.
 *
 * External dependencies: `pdfjs-dist` (worker loaded from jsDelivr, version-pinned to the npm
 * package), `tesseract.js` (WASM workers, created lazily only when a page needs OCR).
 * Fallback semantics: a page whose text layer has fewer than `MIN_TEXT_LAYER_CHARS` meaningful
 * characters is OCR'd. A page that fails both paths is recorded inline as an error marker instead
 * of failing the whole document.
 * Timeout strategy: none fixed; cancellation via `AbortSignal` stops scheduling new pages and the
 * `finally` block always terminates OCR workers.
 */
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

export interface OcrProgress {
  status: string;
  progress: number; // A value from 0 to 1 representing the overall progress
  page: number;
  totalPages: number;
}

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs`;

/** Pages with less embedded text than this (non-whitespace chars) are treated as scanned. */
export const MIN_TEXT_LAYER_CHARS = 40;

const OCR_RENDER_SCALE = 2.0;

type PageResult = { text: string; pageNum: number; method: 'text' | 'ocr' | 'error' };

const readFileBytes = (file: File): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });

/**
 * Joins pdf.js text items into lines, honouring the end-of-line flags pdf.js reports.
 *
 * @param items - `getTextContent().items` from pdf.js.
 * @returns Page text.
 */
export const textItemsToString = (items: Array<{ str?: string; hasEOL?: boolean }>): string =>
  items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim();

/**
 * Extracts text from a PDF, using the embedded text layer where present and OCR elsewhere.
 *
 * @param file - The PDF file to process.
 * @param onProgress - Progress callback (may throw `AbortError` to cancel).
 * @param signal - Optional abort signal; cancellation stops scheduling pages and releases workers.
 * @returns The document text, pages separated by `--- Page Break ---`.
 * @throws AbortError when cancelled; Error for invalid/corrupt PDFs.
 * @remarks Side effects: spawns Tesseract web workers only if some page lacks a text layer.
 */
export const ocrPdf = async (
  file: File,
  onProgress: (update: OcrProgress) => void,
  signal?: AbortSignal,
): Promise<string> => {
  const throwIfAborted = () => {
    if (signal?.aborted) throw new DOMException('Aborted by user', 'AbortError');
  };
  throwIfAborted();
  onProgress({ status: 'Loading PDF...', progress: 0, page: 0, totalPages: 0 });

  const loadingTask = pdfjsLib.getDocument({ data: await readFileBytes(file) });
  let pdf: Awaited<typeof loadingTask.promise>;
  try {
    pdf = await loadingTask.promise;
  } catch (error: any) {
    console.error('Error loading PDF document:', error);
    if (error?.name === 'InvalidPDFException' || error?.message?.includes('Invalid PDF structure')) {
      throw new Error(`The file "${file.name}" appears to be corrupted or is not a valid PDF. Please try a different file.`);
    }
    throw error;
  }

  const totalPages = pdf.numPages;
  const concurrency = navigator.hardwareConcurrency ? Math.max(1, Math.min(navigator.hardwareConcurrency, 4)) : 2;
  let scheduler: Tesseract.Scheduler | null = null;
  let schedulerReady: Promise<Tesseract.Scheduler> | null = null;
  let completedPages = 0;
  let ocrPages = 0;

  // Created on first scanned page only; shared by all lanes.
  const getScheduler = (): Promise<Tesseract.Scheduler> => {
    if (!schedulerReady) {
      schedulerReady = (async () => {
        onProgress({ status: `Starting OCR engine (${concurrency} workers) for scanned pages...`, progress: 0.05, page: completedPages, totalPages });
        const created = Tesseract.createScheduler();
        scheduler = created;
        const workers = await Promise.all(Array.from({ length: concurrency }, () => Tesseract.createWorker('eng')));
        workers.forEach(worker => created.addWorker(worker));
        return created;
      })();
    }
    return schedulerReady;
  };

  const reportPage = (status: string) => {
    completedPages++;
    onProgress({
      status,
      progress: 0.05 + (completedPages / totalPages) * 0.9,
      page: completedPages,
      totalPages,
    });
  };

  const processPage = async (pageNum: number): Promise<PageResult> => {
    throwIfAborted();
    try {
      const page = await pdf.getPage(pageNum);
      const layerText = textItemsToString((await page.getTextContent()).items as Array<{ str?: string; hasEOL?: boolean }>);
      if (layerText.replace(/\s/g, '').length >= MIN_TEXT_LAYER_CHARS) {
        page.cleanup();
        reportPage(`Read text layer: page ${completedPages + 1} of ${totalPages}`);
        return { text: layerText, pageNum, method: 'text' };
      }

      const viewport = page.getViewport({ scale: OCR_RENDER_SCALE });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) {
        throw new Error(`Could not get 2D context for page ${pageNum}`);
      }
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      throwIfAborted();
      const { data: { text } } = await (await getScheduler()).addJob('recognize', canvas);
      page.cleanup();
      ocrPages++;
      reportPage(`OCR: page ${completedPages + 1} of ${totalPages}`);
      return { text, pageNum, method: 'ocr' };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      console.error(`Failed to process page ${pageNum}:`, error);
      reportPage(`Skipping page ${completedPages + 1} of ${totalPages} due to error.`);
      return { text: `\n\n[Error processing page ${pageNum}: text extraction failed for this page.]\n\n`, pageNum, method: 'error' };
    }
  };

  try {
    // Bounded pool: `concurrency` lanes pull the next page number until none remain, so at most
    // `concurrency` canvases exist at once.
    const results: PageResult[] = [];
    let nextPage = 1;
    await Promise.all(Array.from({ length: Math.min(concurrency, totalPages) }, async () => {
      while (nextPage <= totalPages) {
        const pageNum = nextPage++;
        results.push(await processPage(pageNum));
      }
    }));
    throwIfAborted();

    const fullText = results
      .sort((a, b) => a.pageNum - b.pageNum)
      .map(result => result.text)
      .join('\n\n--- Page Break ---\n\n');
    onProgress({
      status: ocrPages > 0 ? `Done (${ocrPages} of ${totalPages} pages needed OCR).` : 'Done (text layer).',
      progress: 1,
      page: totalPages,
      totalPages,
    });
    return fullText;
  } finally {
    const activeScheduler = scheduler as Tesseract.Scheduler | null;
    if (activeScheduler) {
      await activeScheduler.terminate().catch((error: unknown) => {
        console.warn('Failed to terminate OCR workers cleanly.', error);
      });
    }
    await loadingTask.destroy().catch((error: unknown) => console.warn('Failed to release PDF document.', error));
  }
};
