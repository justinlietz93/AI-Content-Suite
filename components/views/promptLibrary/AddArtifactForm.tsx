/**
 * Add-artifact form for writable library folders.
 *
 * Purpose: create a new prompt/skill/standard file in the open library folder, either by
 * typing its content or by picking files to copy in (the desktop app's "Add File(s)…").
 *
 * External dependencies: the Prompt Library store (`addArtifact`, File System Access API).
 * Fallback semantics: validation and filesystem errors are shown inline; existing files are
 * only overwritten when "Replace existing" is checked.
 * Timeout strategy: none; local writes initiated by the user.
 */
import React, { useEffect, useState } from 'react';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import { FieldLabel, INPUT_CLASS, LibraryButton } from './libraryUi';

interface AddArtifactFormProps {
  store: PromptLibraryStore;
  defaultDirectory: string;
  onAdded: (path: string) => void;
}

export const AddArtifactForm: React.FC<AddArtifactFormProps> = ({ store, defaultDirectory, onAdded }) => {
  const [directory, setDirectory] = useState(defaultDirectory);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [replace, setReplace] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => setDirectory(defaultDirectory), [defaultDirectory]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const written: string[] = [];
      if (files.length) {
        for (const file of files) written.push(await store.addArtifact({ directory, name: file.name, content: file, replace }));
      } else {
        written.push(await store.addArtifact({ directory, name, content, replace }));
      }
      setMessage(`Added ${written.join(', ')}`);
      setName('');
      setContent('');
      setFiles([]);
      onAdded(written[written.length - 1]);
    } catch (error) {
      setMessage(`Could not add: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = !!directory.trim() && (files.length > 0 || (!!name.trim() && !!content));
  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border border-border-color bg-secondary/30 p-3" aria-label="Add artifact">
      <div className="grid gap-2 md:grid-cols-2">
        <div>
          <FieldLabel htmlFor="library-add-directory">Folder</FieldLabel>
          <input id="library-add-directory" className={INPUT_CLASS} value={directory} onChange={event => setDirectory(event.target.value)} placeholder="Prompts/Templates" />
        </div>
        <div>
          <FieldLabel htmlFor="library-add-name">File name</FieldLabel>
          <input id="library-add-name" className={INPUT_CLASS} value={name} disabled={files.length > 0} onChange={event => setName(event.target.value)} placeholder="my-prompt.md" />
        </div>
      </div>
      <div>
        <FieldLabel htmlFor="library-add-content">Content</FieldLabel>
        <textarea id="library-add-content" rows={4} className={INPUT_CLASS} value={content} disabled={files.length > 0} onChange={event => setContent(event.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
        <label className="flex items-center gap-2">
          Or copy files in:
          <input type="file" multiple aria-label="Files to add" onChange={event => setFiles(Array.from(event.target.files ?? []))} />
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} /> Replace existing
        </label>
        <LibraryButton type="submit" variant="primary" disabled={!canSubmit || busy}>{busy ? 'Adding…' : 'Add to Library'}</LibraryButton>
      </div>
      {message && <p className="text-xs text-text-secondary" role="status">{message}</p>}
    </form>
  );
};
