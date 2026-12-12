/**
 * Prompt Library engine client.
 *
 * Purpose: give the UI a `LibraryEngineApi` that runs in a Web Worker when possible and
 * in-process otherwise, with identical behaviour (both wrap `createLibraryEngineCore`).
 *
 * External dependencies: the browser `Worker` API (module workers, bundled by Vite).
 * Fallback semantics: if `Worker` is unavailable or the worker fails to start, the client
 * logs the cause once (`provider: prompt-library`, `fallback_used: in_process`) and uses
 * the in-process core. Errors raised inside the worker are re-thrown on the main thread
 * with their original `name` and message.
 * Timeout strategy: none at the RPC layer; loads are bounded inside the core by fetch
 * timeouts, and searches are in-memory.
 */
import { createLibraryEngineCore, type LibraryEngineApi } from './libraryEngineCore.ts';
import type { EngineMethod, EngineReply, EngineRequest } from './engineProtocol.ts';

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

const rebuildError = ({ name, message }: { name: string; message: string }): Error => {
  const error = new Error(message);
  error.name = name;
  return error;
};

const createWorkerEngine = (worker: Worker, onFatal: (error: Error) => void): LibraryEngineApi => {
  let nextId = 1;
  const pending = new Map<number, Pending>();
  worker.onmessage = (event: MessageEvent<EngineReply>) => {
    const reply = event.data;
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    if (reply.error) entry.reject(rebuildError(reply.error));
    else entry.resolve(reply.result);
  };
  worker.onerror = event => {
    const error = new Error(event.message || 'Prompt Library worker crashed.');
    error.name = 'WorkerError';
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    onFatal(error);
  };
  const call = <M extends EngineMethod>(method: M, ...args: Parameters<LibraryEngineApi[M]>) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, method, args } satisfies EngineRequest<M>);
    }) as ReturnType<LibraryEngineApi[M]>;
  return {
    loadBundled: request => call('loadBundled', request),
    loadDocuments: request => call('loadDocuments', request),
    search: request => call('search', request),
    batch: (text, limit, filters) => call('batch', text, limit, filters),
    read: path => call('read', path),
  };
};

const logFallback = (error: unknown) => {
  console.warn('[prompt-library] Worker unavailable; indexing on the main thread.', {
    provider: 'prompt-library',
    operation: 'start_worker',
    stage: 'start',
    failure_class: (error as Error)?.name ?? 'Error',
    fallback_used: 'in_process',
  });
};

/**
 * Creates the engine.
 *
 * @param preferWorker - Set false to force the in-process engine (used by tests).
 * @returns The engine API.
 */
export const createLibraryEngine = (preferWorker = true): LibraryEngineApi => {
  if (!preferWorker || typeof Worker === 'undefined') return createLibraryEngineCore();
  try {
    let active: LibraryEngineApi;
    const worker = new Worker(new URL('./promptLibrary.worker.ts', import.meta.url), { type: 'module' });
    // A crashed worker loses its index; later calls run in-process and the UI reloads the source.
    active = createWorkerEngine(worker, error => {
      logFallback(error);
      worker.terminate();
      active = createLibraryEngineCore();
    });
    return {
      loadBundled: request => active.loadBundled(request),
      loadDocuments: request => active.loadDocuments(request),
      search: request => active.search(request),
      batch: (text, limit, filters) => active.batch(text, limit, filters),
      read: path => active.read(path),
    };
  } catch (error) {
    logFallback(error);
    return createLibraryEngineCore();
  }
};
