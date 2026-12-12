/**
 * Prompt Library store.
 *
 * Purpose: application service that owns the library engine, the active source (bundled
 * corpus or a local folder), load/sync lifecycle and artifact add/remove. It lives outside
 * React so the index survives switching tools; `hooks/usePromptLibrary.ts` subscribes to it.
 *
 * External dependencies: `LibraryEngineApi` (worker or in-process), `fetch` for the bundled
 * index, the File System Access API for writable folders.
 * Fallback semantics: load failures set `phase: 'error'` with the message and log provider,
 * operation, stage, failure_class and fallback_used once; the previous index stays usable.
 * A cancelled folder picker is not an error. Writes on read-only sources throw.
 * Timeout strategy: bundled fetches use `LIBRARY_FETCH_TIMEOUT_MS`; local walks are
 * user-initiated disk reads without a timeout.
 */
import {
  BUNDLED_SOURCE_LABEL,
  LIBRARY_FETCH_TIMEOUT_MS,
  libraryCatalogUrl,
  libraryCorpusUrl,
} from '../../config/promptLibraryConfig';
import { browserExtraction } from './browserExtraction.ts';
import { buildLibraryCorpus, type LibraryDirectory, type PreviousExtraction } from './corpusBuilder.ts';
import type { LibraryEngineApi, LibraryLoadResult, SearchResponse } from './libraryEngineCore.ts';
import {
  directoryHandleAdapter,
  fileListAdapter,
  pickLibraryDirectory,
  removeArtifact,
  writeArtifact,
  type DirectoryHandleLike,
} from './localFolderSource.ts';
import type { BatchQueryResult, IndexStatus, LibraryNode, SearchRequest } from './types.ts';

export type LibrarySource =
  | { kind: 'bundled'; label: string }
  | { kind: 'folder'; label: string; handle: DirectoryHandleLike | null; files: File[] | null };

export interface PromptLibraryState {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  progress: string;
  error: string | null;
  source: LibrarySource;
  status: IndexStatus | null;
  nodes: LibraryNode[];
  /** True when the active source accepts add/remove. */
  writable: boolean;
}

export interface AddArtifactInput {
  directory: string;
  name: string;
  content: Blob | string;
  replace: boolean;
}

type Listener = () => void;

const logFailure = (operation: string, error: unknown, fallback: string) => {
  console.error('[prompt-library] Operation failed', {
    provider: 'prompt-library',
    operation,
    stage: 'start',
    failure_class: (error as Error)?.name ?? 'Error',
    message: (error as Error)?.message,
    fallback_used: fallback,
  });
};

const isAbort = (error: unknown) => (error as Error)?.name === 'AbortError';

export class PromptLibraryStore {
  private state: PromptLibraryState = {
    phase: 'idle',
    progress: '',
    error: null,
    source: { kind: 'bundled', label: BUNDLED_SOURCE_LABEL },
    status: null,
    nodes: [],
    writable: false,
  };
  private readonly listeners = new Set<Listener>();
  private previous: Map<string, PreviousExtraction> | undefined;
  private loadToken = 0;

  private readonly engine: LibraryEngineApi;

  /** @param engine - Engine that holds the index (worker-backed in the app). */
  constructor(engine: LibraryEngineApi) {
    this.engine = engine;
  }

  /** Current immutable snapshot. */
  getState = (): PromptLibraryState => this.state;

  /** Subscribes to state changes; returns the unsubscribe function. */
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<PromptLibraryState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Loads the bundled corpus once; later calls are no-ops while it is loaded or loading. */
  ensureLoaded = async (): Promise<void> => {
    if (this.state.phase === 'idle') await this.loadBundled();
  };

  /** Loads (or reloads) the build-time bundled corpus. */
  loadBundled = async (): Promise<void> => {
    const source: LibrarySource = { kind: 'bundled', label: BUNDLED_SOURCE_LABEL };
    await this.runLoad(source, false, 'load_bundled', 'Loading bundled library…', () => this.engine.loadBundled({
      catalogUrl: libraryCatalogUrl(),
      corpusUrl: libraryCorpusUrl(),
      sourceLabel: BUNDLED_SOURCE_LABEL,
      timeoutMs: LIBRARY_FETCH_TIMEOUT_MS,
    }));
  };

  /** Opens a folder read-write via the File System Access API and indexes it. */
  openFolder = async (): Promise<void> => {
    let handle: DirectoryHandleLike;
    try {
      handle = await pickLibraryDirectory();
    } catch (error) {
      if (isAbort(error)) return;
      logFailure('pick_folder', error, 'none');
      this.set({ error: (error as Error).message });
      return;
    }
    this.previous = undefined;
    await this.indexFolder({ kind: 'folder', label: handle.name, handle, files: null }, directoryHandleAdapter(handle));
  };

  /** Indexes a folder chosen through a read-only folder upload. */
  openFolderFiles = async (files: File[]): Promise<void> => {
    if (!files.length) return;
    const { root, label } = fileListAdapter(files);
    this.previous = undefined;
    await this.indexFolder({ kind: 'folder', label, handle: null, files }, root);
  };

  /** Re-reads the active source; folders reuse text for unchanged files (incremental sync). */
  sync = async (): Promise<void> => {
    const { source } = this.state;
    if (source.kind === 'bundled') return this.loadBundled();
    if (source.handle) return this.indexFolder(source, directoryHandleAdapter(source.handle));
    if (source.files) return this.indexFolder(source, fileListAdapter(source.files).root);
  };

  /** Ranked search against the active index. */
  search = (request: SearchRequest): Promise<SearchResponse> => this.engine.search(request);

  /** Runs a batch of queries against the active index. */
  batch = (text: string, limit: number, filters: Omit<SearchRequest, 'query' | 'limit'>): Promise<BatchQueryResult[]> =>
    this.engine.batch(text, limit, filters);

  /** Returns the extracted text of one artifact, or `null` when not indexed. */
  read = (path: string): Promise<string | null> => this.engine.read(path);

  /** Adds a file to a writable folder source, then re-syncs. Returns the new path. */
  addArtifact = async (input: AddArtifactInput): Promise<string> => {
    const path = await writeArtifact(this.writableHandle(), input.directory, input.name, input.content, input.replace);
    await this.sync();
    return path;
  };

  /** Removes a file or folder from a writable folder source, then re-syncs. */
  removeArtifact = async (path: string, recursive: boolean): Promise<void> => {
    await removeArtifact(this.writableHandle(), path, recursive);
    await this.sync();
  };

  private writableHandle(): DirectoryHandleLike | null {
    const { source } = this.state;
    return source.kind === 'folder' ? source.handle : null;
  }

  private async indexFolder(source: LibrarySource, root: LibraryDirectory): Promise<void> {
    await this.runLoad(source, source.kind === 'folder' && !!source.handle, 'index_folder', `Reading ${source.label}…`, async () => {
      const { documents, report } = await buildLibraryCorpus(root, {
        extraction: browserExtraction,
        previous: this.previous,
        onProgress: (count, path) => {
          if (count % 100 === 0) this.set({ progress: `Read ${count} items… ${path}` });
        },
        onError: (path, error) => console.warn('[prompt-library] Extraction failed; indexing by path only', {
          provider: 'prompt-library', operation: 'extract', stage: 'mid_stream', path,
          failure_class: (error as Error)?.name ?? 'Error', fallback_used: 'path_only',
        }),
      });
      this.previous = new Map(documents.map(doc => [doc.path, {
        size: doc.size, mtimeMs: doc.mtimeMs, body: doc.body, contentIndexed: doc.contentIndexed,
      }]));
      this.set({ progress: `Indexing ${documents.length} items…` });
      return this.engine.loadDocuments({ documents, sourceLabel: source.label, errorCount: report.errors });
    });
  }

  private async runLoad(
    source: LibrarySource,
    writable: boolean,
    operation: string,
    progress: string,
    load: () => Promise<LibraryLoadResult>,
  ): Promise<void> {
    const token = ++this.loadToken;
    this.set({ phase: 'loading', progress, error: null });
    try {
      const result = await load();
      if (token !== this.loadToken) return;
      this.set({ phase: 'ready', progress: '', source, writable, status: result.status, nodes: result.nodes });
    } catch (error) {
      if (token !== this.loadToken) return;
      const keepsPrevious = this.state.status !== null;
      logFailure(operation, error, keepsPrevious ? 'previous_index' : 'none');
      this.set({ phase: keepsPrevious ? 'ready' : 'error', progress: '', error: (error as Error).message });
    }
  }
}
