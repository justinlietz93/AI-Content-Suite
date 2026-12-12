/**
 * Build-time Prompt Library index generator.
 *
 * Purpose: walk `library/` (the Prompt Library corpus, formerly the Perfect Prompts
 * repository), classify every node, extract searchable text and write
 * `public/prompt-library/catalog.json` (metadata) and `corpus.json` (bodies). The app loads
 * these to build its in-browser search index. Runs automatically before `dev` and `build`
 * and on demand via `npm run library:index` (add `--rebuild` to ignore the previous output).
 *
 * External dependencies: Node 22+ (native TypeScript type stripping), `node:fs`, `node:zlib`
 * and `pdfjs-dist` (legacy Node build) for PDF text layers. No network access.
 * Fallback semantics: incremental by default — files whose size and mtime match the previous
 * catalog reuse their extracted text (same rule as Perfect Prompts `sync`). Per-file
 * extraction failures are logged once with path and failure class, counted, and the file is
 * still indexed by path/name. A missing `library/` produces an empty catalog with a warning.
 * Timeout strategy: local disk only; PDF reading is bounded by the extractor's byte budget.
 */
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzip, inflateRaw } from 'node:zlib';
import { buildLibraryCorpus, type LibraryDirectory, type LibraryFileEntry, type PreviousExtraction } from '../services/promptLibrary/corpusBuilder.ts';
import { createPdfTextReader, type PdfGetDocument } from '../services/promptLibrary/pdfText.ts';
import {
  CATALOG_SCHEMA,
  CORPUS_SCHEMA,
  type LibraryCatalogFile,
  type LibraryCorpusFile,
} from '../services/promptLibrary/types.ts';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const libraryRoot = path.join(projectRoot, 'library');
const outputDirectory = path.join(projectRoot, 'public', 'prompt-library');
const catalogPath = path.join(outputDirectory, 'catalog.json');
const corpusPath = path.join(outputDirectory, 'corpus.json');
const inflateRawAsync = promisify(inflateRaw);
const gunzipAsync = promisify(gunzip);

const log = (level: 'info' | 'warn' | 'error', message: string, context: Record<string, unknown> = {}) => {
  const line = `[prompt-library] ${message}${Object.keys(context).length ? ` ${JSON.stringify(context)}` : ''}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

/** Wraps a real directory as a corpus-builder adapter; symlinks are skipped like the Python app's walker. */
const nodeDirectory = (absolute: string, name: string): LibraryDirectory => ({
  kind: 'directory',
  name,
  async entries() {
    const dirents = await readdir(absolute, { withFileTypes: true });
    const entries: Array<LibraryDirectory | LibraryFileEntry> = [];
    for (const dirent of dirents) {
      const child = path.join(absolute, dirent.name);
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        entries.push(nodeDirectory(child, dirent.name));
      } else if (dirent.isFile()) {
        const info = await stat(child);
        entries.push({
          kind: 'file',
          name: dirent.name,
          size: info.size,
          mtimeMs: Math.trunc(info.mtimeMs),
          read: async () => new Uint8Array(await readFile(child)),
        });
      }
    }
    return entries;
  },
});

const readPrevious = async (): Promise<Map<string, PreviousExtraction> | undefined> => {
  if (process.argv.includes('--rebuild')) return undefined;
  try {
    const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as LibraryCatalogFile;
    const corpus = JSON.parse(await readFile(corpusPath, 'utf8')) as LibraryCorpusFile;
    if (catalog.schema !== CATALOG_SCHEMA || corpus.schema !== CORPUS_SCHEMA) return undefined;
    return new Map(catalog.nodes.map(node => [node.path, {
      size: node.size,
      mtimeMs: node.mtimeMs,
      body: corpus.bodies[node.path] ?? '',
      contentIndexed: node.contentIndexed,
    }]));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      log('warn', 'Previous index unreadable; rebuilding from scratch', {
        operation: 'read_previous', failure_class: (error as Error).name, fallback_used: 'full_rebuild',
      });
    }
    return undefined;
  }
};

const main = async () => {
  const started = performance.now();
  await mkdir(outputDirectory, { recursive: true });
  const builtAt = new Date().toISOString();
  let libraryExists = true;
  try {
    libraryExists = (await stat(libraryRoot)).isDirectory();
  } catch {
    libraryExists = false;
  }
  if (!libraryExists) {
    log('warn', 'library/ not found; writing an empty Prompt Library index', { operation: 'build', fallback_used: 'empty_index' });
  }

  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as { getDocument: PdfGetDocument };
  const { documents, report } = libraryExists
    ? await buildLibraryCorpus(nodeDirectory(libraryRoot, 'library'), {
      previous: await readPrevious(),
      extraction: {
        inflateRaw: async data => new Uint8Array(await inflateRawAsync(data)),
        gunzip: async data => new Uint8Array(await gunzipAsync(data)),
        readPdfText: createPdfTextReader(pdfjs.getDocument),
      },
      onError: (relative, error) => log('warn', 'Extraction failed; indexing by path only', {
        path: relative, operation: 'extract', stage: 'extract', failure_class: (error as Error)?.name ?? 'Error',
        message: (error as Error)?.message, fallback_used: 'path_only',
      }),
    })
    : { documents: [], report: { nodes: 0, indexedFiles: 0, skippedFiles: 0, errors: 0, added: 0, updated: 0, removed: 0 } };

  const catalog: LibraryCatalogFile = {
    schema: CATALOG_SCHEMA,
    builtAt,
    report,
    nodes: documents.map(({ body: _body, ...node }) => node),
  };
  const corpus: LibraryCorpusFile = {
    schema: CORPUS_SCHEMA,
    builtAt,
    bodies: Object.fromEntries(documents.filter(doc => doc.body).map(doc => [doc.path, doc.body])),
  };
  await writeFile(catalogPath, JSON.stringify(catalog));
  await writeFile(corpusPath, JSON.stringify(corpus));
  log('info', 'Index written', { ...report, ms: Math.round(performance.now() - started) });
};

main().catch(error => {
  log('error', 'Prompt Library index build failed', {
    operation: 'build', failure_class: (error as Error)?.name, message: (error as Error)?.message, fallback_used: 'none',
  });
  process.exitCode = 1;
});
