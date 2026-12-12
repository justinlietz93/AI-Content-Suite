/**
 * Prompt Library workspace (the former Perfect Prompts app, as a suite tool).
 *
 * Purpose: compose the source bar and the Search / Batch / Library / Status views, load the
 * bundled corpus the first time the tool opens, and route "remove" confirmations and
 * hand-offs to other tools.
 *
 * External dependencies: the shared Prompt Library store (Web Worker index).
 * Fallback semantics: errors surface in the source bar; removal asks for confirmation and
 * reports failures with `window.alert` so they are never silent.
 * Timeout strategy: inherited from the store.
 */
import React, { useEffect, useState } from 'react';
import { usePromptLibrary } from '../../../hooks/usePromptLibrary';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import { Tabs } from '../../ui/Tabs';
import { LibraryBatchView } from './LibraryBatchView';
import { LibraryBrowserView } from './LibraryBrowserView';
import { LibrarySearchView } from './LibrarySearchView';
import { LibrarySourceBar } from './LibrarySourceBar';
import { LibraryStatusView } from './LibraryStatusView';
import type { LibraryHandoff } from './libraryUi';

const VIEWS = [
  { id: 'search', label: 'Search' },
  { id: 'batch', label: 'Batch' },
  { id: 'library', label: 'Library' },
  { id: 'status', label: 'Index Status' },
] as const;

type ViewId = (typeof VIEWS)[number]['id'];

export interface PromptLibraryWorkspaceProps {
  onHandoff: LibraryHandoff;
  /** Injected in tests; the app uses the shared store. */
  store?: PromptLibraryStore;
}

export const PromptLibraryWorkspace: React.FC<PromptLibraryWorkspaceProps> = ({ onHandoff, store: injected }) => {
  const { state, store } = usePromptLibrary(injected);
  const [view, setView] = useState<ViewId>('search');

  useEffect(() => {
    void store.ensureLoaded();
  }, [store]);

  const ready = state.status !== null;
  const remove = async (path: string, isDirectory: boolean) => {
    const what = isDirectory ? `the folder "${path}" and everything in it` : `"${path}"`;
    if (!window.confirm(`Remove ${what} from the library folder on disk?`)) return;
    try {
      await store.removeArtifact(path, isDirectory);
    } catch (error) {
      window.alert(`Could not remove ${path}: ${(error as Error).message}`);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 animate-fade-in-scale">
      <LibrarySourceBar state={state} store={store} />
      <Tabs tabs={VIEWS} activeTabId={view} onTabChange={id => setView(id as ViewId)} />
      {view === 'search' && (
        <LibrarySearchView
          store={store}
          ready={ready}
          writable={state.writable}
          sourceLabel={state.source.label}
          onHandoff={onHandoff}
          onRemove={remove}
        />
      )}
      {view === 'batch' && <LibraryBatchView store={store} ready={ready} sourceLabel={state.source.label} onHandoff={onHandoff} />}
      {view === 'library' && (
        <LibraryBrowserView store={store} nodes={state.nodes} writable={state.writable} onHandoff={onHandoff} onRemove={remove} />
      )}
      {view === 'status' && <LibraryStatusView status={state.status} />}
    </div>
  );
};
