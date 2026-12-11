import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

export interface OcrProgress {
  status: string;
  progress: number; // A value from 0 to 1 representing the overall progress
  page: number;
  totalPages: number;
}

// Set the worker source for pdf.js from the jsDelivr CDN for better reliability.
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs`;

/**
 * Extracts text from a PDF file using a parallelized OCR process.
 * @param file The PDF file to process.
 * @param onProgress A callback function to report progress.
 * @param signal Optional abort signal; cancellation stops scheduling new pages and releases workers.
 * @returns A promise that resolves with the extracted text as a string.
 * @throws AbortError when cancelled; Error for invalid/corrupt PDFs. Individual page failures are
 *   recorded inline in the output instead of failing the whole document.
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
    onProgress({ status: 'Initializing OCR engine...', progress: 0, page: 0, totalPages: 0 });

    // Determine a reasonable level of parallelism, capping at 4 to avoid overwhelming the system.
    const concurrency = navigator.hardwareConcurrency ? Math.max(1, Math.min(navigator.hardwareConcurrency, 4)) : 2;
    
    // 1. Setup Tesseract scheduler and workers for parallel processing. The scheduler is always
    // terminated in `finally` so workers are not leaked on errors or cancellation.
    const scheduler = Tesseract.createScheduler();
    try {
        const workerPromises = Array.from({ length: concurrency }, () => Tesseract.createWorker('eng'));
        // Await for all workers to be fully initialized.
        const workers = await Promise.all(workerPromises);
        // Add the initialized workers to the scheduler.
        for (const worker of workers) {
            scheduler.addWorker(worker);
        }
    
        onProgress({ status: `Loading PDF with ${concurrency} parallel workers...`, progress: 0.02, page: 0, totalPages: 0 });

        // 2. Load PDF document from the file
        const fileReader = new FileReader();
        const typedArray = await new Promise<Uint8Array>((resolve, reject) => {
            fileReader.onload = () => resolve(new Uint8Array(fileReader.result as ArrayBuffer));
            fileReader.onerror = reject;
            fileReader.readAsArrayBuffer(file);
        });

        let pdf;
        try {
            pdf = await pdfjsLib.getDocument(typedArray).promise;
        } catch (error: any) {
            console.error("Error loading PDF document:", error);
            // Check for specific PDF parsing errors and provide a user-friendly message.
            if (error.name === 'InvalidPDFException' || (error.message && error.message.includes('Invalid PDF structure'))) {
                throw new Error(`The file "${file.name}" appears to be corrupted or is not a valid PDF. Please try a different file.`);
            }
            // Re-throw other types of errors
            throw error;
        }
    
        const totalPages = pdf.numPages;
        let completedPages = 0;

        onProgress({ status: `Loaded PDF with ${totalPages} pages.`, progress: 0.05, page: 0, totalPages });

        // 3. Recognize pages with a bounded pool. Starting every page at once rendered all
        // canvases simultaneously (2x scale), which exhausts memory on long PDFs.
        const processPage = async (pageNum: number): Promise<{ text: string; pageNum: number }> => {
            throwIfAborted();
            try {
                // Render the PDF page to an in-memory canvas
                const page = await pdf.getPage(pageNum);
                // Using a moderate scale is a good balance of accuracy and performance.
                const viewport = page.getViewport({ scale: 2.0 });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const context = canvas.getContext('2d', { willReadFrequently: true });
            
                if (!context) {
                    throw new Error(`Could not get 2D context for page ${pageNum}`);
                }
            
                await page.render({ canvasContext: context, viewport: viewport }).promise;

                // Add the recognition job to the scheduler, which will assign it to an available worker.
                const { data: { text } } = await scheduler.addJob('recognize', canvas);
            
                // Atomically update progress
                completedPages++;
                onProgress({
                    status: `Recognizing... Page ${completedPages} of ${totalPages}`,
                    // OCR is ~90% of the work after loading
                    progress: 0.05 + (completedPages / totalPages) * 0.90,
                    page: completedPages,
                    totalPages
                });
            
                return { text, pageNum };
            } catch (error) {
                if (error instanceof DOMException && error.name === 'AbortError') {
                    throw error;
                }
                console.error(`Failed to process page ${pageNum}:`, error);
                completedPages++;
                onProgress({
                    status: `Skipping page ${completedPages} of ${totalPages} due to error.`,
                    progress: 0.05 + (completedPages / totalPages) * 0.90,
                    page: completedPages,
                    totalPages
                });
                return { text: `\n\n[Error processing page ${pageNum}: OCR failed for this page.]\n\n`, pageNum };
            }
        };

        // 4. Run the pool: `concurrency` lanes each pull the next page number until none remain.
        const pageResults: Array<{ text: string; pageNum: number }> = [];
        let nextPage = 1;
        const lanes = Array.from({ length: Math.min(concurrency, totalPages) }, async () => {
            while (nextPage <= totalPages) {
                const pageNum = nextPage++;
                pageResults.push(await processPage(pageNum));
            }
        });
        await Promise.all(lanes);

        throwIfAborted();
        onProgress({ status: 'Finalizing and cleaning up...', progress: 0.98, page: totalPages, totalPages });

        // 6. Assemble the final text, ensuring pages are in the correct order
        const sortedResults = pageResults.sort((a, b) => a.pageNum - b.pageNum);
        const fullText = sortedResults
            .map(result => result.text)
            .join('\n\n--- Page Break ---\n\n');
        
        onProgress({ status: 'OCR Complete.', progress: 1, page: totalPages, totalPages });

        return fullText;
    } finally {
        // 5. Always release Tesseract workers (success, failure, or cancellation).
        await scheduler.terminate().catch((error: unknown) => {
            console.warn('Failed to terminate OCR workers cleanly.', error);
        });
    }
};