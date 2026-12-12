/**
 * Prompt Library source bar.
 *
 * Purpose: choose what the library is — the bundled corpus shipped with the suite, a local
 * folder opened read-write (File System Access API), or a folder uploaded read-only — and
 * re-sync it. Shows load progress and errors.
 *
 * External dependencies: the Prompt Library store; `<input webkitdirectory>` for uploads.
 * Fallback semantics: browsers without `showDirectoryPicker` only see the read-only upload.
 * Timeout strategy: inherited from the store.
 */
import React, { useRef } from 'react';
import { supportsDirectoryPicker } from '../../../services/promptLibrary/localFolderSource';
import type { PromptLibraryState, PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import { LibraryButton } from './libraryUi';

interface LibrarySourceBarProps {
  state: PromptLibraryState;
  store: PromptLibraryStore;
}

export const LibrarySourceBar: React.FC<LibrarySourceBarProps> = ({ state, store }) => {
  const uploadRef = useRef<HTMLInputElement>(null);
  const loading = state.phase === 'loading';
  const sourceText = state.source.kind === 'bundled'
    ? 'Bundled library (read-only)'
    : `${state.source.label} (${state.writable ? 'read-write folder' : 'read-only upload'})`;

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-color bg-secondary/40 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between">
      <div className="text-text-secondary" role="status">
        <span className="font-semibold text-text-primary">{sourceText}</span>
        {state.status && !loading && <> · {state.status.nodeCount} items · {state.status.indexedFileCount} with text</>}
        {loading && <> · {state.progress || 'Loading…'}</>}
        {state.error && <span className="text-red-400"> · {state.error}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <LibraryButton disabled={loading} onClick={() => void store.loadBundled()}>Bundled Library</LibraryButton>
        {supportsDirectoryPicker() && (
          <LibraryButton disabled={loading} onClick={() => void store.openFolder()}>Open Folder…</LibraryButton>
        )}
        <LibraryButton disabled={loading} onClick={() => uploadRef.current?.click()}>Upload Folder…</LibraryButton>
        <LibraryButton disabled={loading || state.phase === 'idle'} onClick={() => void store.sync()}>Sync Index</LibraryButton>
        <input
          ref={uploadRef}
          type="file"
          className="hidden"
          aria-label="Upload a library folder"
          // Non-standard but universally supported folder-upload attributes.
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          multiple
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            void store.openFolderFiles(files);
          }}
        />
      </div>
    </div>
  );
};
