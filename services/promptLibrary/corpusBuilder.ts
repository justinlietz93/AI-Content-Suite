/**
 * Library corpus builder (walk → classify → extract).
 *
 * Purpose: produce the list of indexable documents for a library root, filesystem-first:
 * the folder on disk is the library and this projection is disposable. Mirrors Perfect
 * Prompts `PromptBeaconIndex.rebuild/sync`: directories are walked depth-first with
 * directories before files (case-insensitive name order), ignore rules applied, and files
 * whose size and mtime are unchanged since the previous build reuse their extracted text.
 *
 * External dependencies: a `LibraryDirectory` adapter (Node `fs`, the browser File System
 * Access API, or a flat `File[]` from a folder picker) plus `ExtractionDependencies`.
 * Fallback semantics: unreadable entries and extraction failures are counted in
 * `report.errors`, logged once each through the optional `onError` callback, and the node is
 * still indexed by path/name with `contentIndexed: false`.
 * Timeout strategy: none needed for local reads; callers may abort via `signal`, which
 * stops the walk between entries and throws an `AbortError` DOMException.
 */
import { classifyRelativePath, extensionOf } from './classification.ts';
import { IGNORE_FILE_NAME, IgnoreMatcher } from './ignoreRules.ts';
import { extractSearchableText, isExtractable, type ExtractionDependencies } from './textExtraction.ts';
import type { IndexReport, LibraryDocument } from './types.ts';

/** A file inside a library adapter. */
export interface LibraryFileEntry {
  kind: 'file';
  name: string;
  size: number;
  mtimeMs: number;
  read(): Promise<Uint8Array>;
}

/** A directory inside a library adapter. */
export interface LibraryDirectory {
  kind: 'directory';
  name: string;
  entries(): Promise<Array<LibraryFileEntry | LibraryDirectory>>;
}

/** Previously extracted state used to skip unchanged files. */
export interface PreviousExtraction {
  size: number;
  mtimeMs: number;
  body: string;
  contentIndexed: boolean;
}

export interface CorpusBuildOptions {
  extraction: ExtractionDependencies;
  previous?: ReadonlyMap<string, PreviousExtraction>;
  signal?: AbortSignal;
  onProgress?: (processed: number, path: string) => void;
  onError?: (path: string, error: unknown) => void;
}

export interface CorpusBuildResult {
  documents: LibraryDocument[];
  report: IndexReport;
}

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('Library indexing was cancelled.', 'AbortError');
};

const sortEntries = <T extends { kind: string; name: string }>(entries: T[]): T[] =>
  [...entries].sort((left, right) =>
    (left.kind === 'directory' ? 0 : 1) - (right.kind === 'directory' ? 0 : 1)
    || left.name.toLowerCase().localeCompare(right.name.toLowerCase()));

const readIgnoreFile = async (root: LibraryDirectory): Promise<string> => {
  const entry = (await root.entries()).find(item => item.kind === 'file' && item.name === IGNORE_FILE_NAME);
  return entry && entry.kind === 'file' ? new TextDecoder().decode(await entry.read()) : '';
};

/**
 * Walks a library root and returns its documents.
 *
 * @param root - Library root adapter.
 * @param options - Extraction dependencies, previous extractions, cancellation and callbacks.
 * @returns Documents in walk order plus an index report (added/updated/removed relative to
 *   `options.previous` when provided).
 * @throws DOMException `AbortError` when `options.signal` is aborted.
 */
export const buildLibraryCorpus = async (
  root: LibraryDirectory,
  options: CorpusBuildOptions,
): Promise<CorpusBuildResult> => {
  const matcher = new IgnoreMatcher(await readIgnoreFile(root));
  const previous = options.previous;
  const documents: LibraryDocument[] = [];
  const report: IndexReport = { nodes: 0, indexedFiles: 0, skippedFiles: 0, errors: 0, added: 0, updated: 0, removed: 0 };
  const seen = new Set<string>();

  const visit = async (directory: LibraryDirectory, prefix: string): Promise<void> => {
    let entries: Array<LibraryFileEntry | LibraryDirectory>;
    try {
      entries = sortEntries(await directory.entries());
    } catch (error) {
      report.errors += 1;
      options.onError?.(prefix || '.', error);
      return;
    }
    for (const entry of entries) {
      throwIfAborted(options.signal);
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (matcher.ignored(path, entry.kind === 'directory')) continue;
      seen.add(path);
      const classification = classifyRelativePath(path);
      if (entry.kind === 'directory') {
        documents.push({
          ...classification, path, name: entry.name, kind: 'directory', extension: '', size: 0, mtimeMs: 0,
          contentIndexed: false, body: '',
        });
        if (previous && !previous.has(path)) report.added += 1;
        await visit(entry, path);
        continue;
      }
      const extension = extensionOf(entry.name);
      const prior = previous?.get(path);
      let body = '';
      if (prior && prior.size === entry.size && prior.mtimeMs === entry.mtimeMs) {
        body = prior.body;
      } else {
        if (previous) {
          if (prior) report.updated += 1;
          else report.added += 1;
        }
        if (isExtractable(extension)) {
          try {
            body = await extractSearchableText(extension, await entry.read(), options.extraction);
          } catch (error) {
            report.errors += 1;
            options.onError?.(path, error);
          }
        }
      }
      const contentIndexed = body.length > 0;
      if (contentIndexed) report.indexedFiles += 1;
      else report.skippedFiles += 1;
      documents.push({
        ...classification, path, name: entry.name, kind: 'file', extension, size: entry.size, mtimeMs: entry.mtimeMs,
        contentIndexed, body,
      });
      options.onProgress?.(documents.length, path);
    }
  };

  await visit(root, '');
  report.nodes = documents.length;
  if (previous) {
    for (const path of previous.keys()) if (!seen.has(path)) report.removed += 1;
  } else {
    report.added = documents.length;
  }
  return { documents, report };
};
