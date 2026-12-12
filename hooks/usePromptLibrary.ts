/**
 * React binding for the Prompt Library store.
 *
 * Purpose: expose the app-wide `PromptLibraryStore` (one per page, created lazily so the
 * worker only starts when the Prompt Library is first opened) and its state to components.
 *
 * External dependencies: React `useSyncExternalStore`; the store's engine (Web Worker).
 * Fallback semantics: see `PromptLibraryStore` (errors surface in `state.error`).
 * Timeout strategy: inherited from the store.
 */
import { useSyncExternalStore } from 'react';
import { createLibraryEngine } from '../services/promptLibrary/libraryEngineClient';
import { PromptLibraryStore, type PromptLibraryState } from '../services/promptLibrary/promptLibraryStore';

let sharedStore: PromptLibraryStore | null = null;

/**
 * Returns the page-wide store, creating it (and its worker) on first use.
 *
 * @returns The shared store.
 */
export const getPromptLibraryStore = (): PromptLibraryStore => {
  sharedStore ??= new PromptLibraryStore(createLibraryEngine());
  return sharedStore;
};

/**
 * Subscribes a component to the Prompt Library.
 *
 * @param store - Store to use (defaults to the shared store; tests pass their own).
 * @returns The current state and the store's actions.
 */
export const usePromptLibrary = (
  store: PromptLibraryStore = getPromptLibraryStore(),
): { state: PromptLibraryState; store: PromptLibraryStore } => {
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { state, store };
};
