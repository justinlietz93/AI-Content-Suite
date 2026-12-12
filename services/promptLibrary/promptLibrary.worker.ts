/**
 * Prompt Library Web Worker.
 *
 * Purpose: build and query the library index off the main thread (building over the full
 * corpus takes a few seconds of CPU). Messages are `{ id, method, args }` calls against the
 * shared `LibraryEngineApi`; replies are `{ id, result }` or `{ id, error }`.
 *
 * External dependencies: `fetch` inside the worker for the bundled catalog/corpus.
 * Fallback semantics: every failure is returned to the caller with its error name and
 * message (never swallowed); the client decides how to surface it.
 * Timeout strategy: inherited from the engine core (`AbortSignal.timeout` per fetch).
 */
import { createLibraryEngineCore, type LibraryEngineApi } from './libraryEngineCore.ts';
import type { EngineReply, EngineRequest } from './engineProtocol.ts';

const core = createLibraryEngineCore();
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<EngineRequest>) => void) | null;
  postMessage(message: EngineReply): void;
};

scope.onmessage = async (event: MessageEvent<EngineRequest>) => {
  const { id, method, args } = event.data;
  try {
    const handler = core[method] as (...values: unknown[]) => Promise<unknown>;
    const result = await handler(...(args as unknown[]));
    scope.postMessage({ id, result } as EngineReply);
  } catch (error) {
    const failure = error as Error;
    scope.postMessage({ id, error: { name: failure?.name ?? 'Error', message: failure?.message ?? String(error) } });
  }
};

export type { LibraryEngineApi };
