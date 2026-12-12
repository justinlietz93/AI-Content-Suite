/**
 * Message protocol between the Prompt Library client and its worker.
 *
 * Purpose: type the `{ id, method, args }` request and `{ id, result | error }` reply
 * envelopes so both sides agree on the RPC shape.
 *
 * External dependencies: none.
 * Fallback semantics: not applicable.
 * Timeout strategy: not applicable.
 */
import type { LibraryEngineApi } from './libraryEngineCore.ts';

export type EngineMethod = keyof LibraryEngineApi;

export interface EngineRequest<M extends EngineMethod = EngineMethod> {
  id: number;
  method: M;
  args: Parameters<LibraryEngineApi[M]>;
}

export type EngineReply =
  | { id: number; result: unknown; error?: undefined }
  | { id: number; error: { name: string; message: string }; result?: undefined };
