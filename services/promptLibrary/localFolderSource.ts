/**
 * Local-folder library sources and artifact store.
 *
 * Purpose: let the Prompt Library index a library folder on the user's disk (e.g. an
 * existing Perfect Prompts checkout) and, where the browser allows, add and remove
 * artifacts in it — the filesystem stays the library, the index is a projection.
 *
 * External dependencies: the File System Access API (`showDirectoryPicker`, Chromium-based
 * browsers) for read-write folders; `<input webkitdirectory>` File lists (all browsers) for
 * read-only folders.
 * Fallback semantics: without `showDirectoryPicker` the UI offers the read-only folder
 * upload; write operations on a read-only source throw `ReadOnlyLibraryError`. Path safety
 * violations throw `ArtifactPathError` before any write.
 * Timeout strategy: none; operations are local disk I/O initiated by the user.
 */
import {
  validateAddDestination,
  validateArtifactName,
  validateRemoveTarget,
} from './artifactPaths.ts';
import type { LibraryDirectory, LibraryFileEntry } from './corpusBuilder.ts';

/** Minimal File System Access API surface used here (not yet in TypeScript's DOM lib). */
export interface DirectoryHandleLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirectoryHandleLike | FileHandleLike>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob | string): Promise<void>; close(): Promise<void> }>;
}

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<DirectoryHandleLike>;
};

export class ReadOnlyLibraryError extends Error {
  constructor() {
    super('This library source is read-only. Open a folder with read-write access to add or remove artifacts.');
    this.name = 'ReadOnlyLibraryError';
  }
}

export class ArtifactExistsError extends Error {
  constructor(path: string) {
    super(`An artifact already exists at ${path}. Enable "Replace existing" to overwrite it.`);
    this.name = 'ArtifactExistsError';
  }
}

/** True when the browser can open folders read-write. */
export const supportsDirectoryPicker = (): boolean =>
  typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';

/**
 * Prompts the user for a library folder with read-write access.
 *
 * @returns The chosen directory handle.
 * @throws DOMException `AbortError` when the user cancels; `ReadOnlyLibraryError` when unsupported.
 */
export const pickLibraryDirectory = async (): Promise<DirectoryHandleLike> => {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) throw new ReadOnlyLibraryError();
  return picker({ mode: 'readwrite', id: 'prompt-library' });
};

const fileEntry = (file: File, name = file.name): LibraryFileEntry => ({
  kind: 'file',
  name,
  size: file.size,
  mtimeMs: file.lastModified,
  read: async () => new Uint8Array(await file.arrayBuffer()),
});

/**
 * Adapts a File System Access directory handle for the corpus builder.
 *
 * @param handle - Directory handle (the library root or a subfolder).
 * @returns Corpus-builder directory adapter.
 */
export const directoryHandleAdapter = (handle: DirectoryHandleLike): LibraryDirectory => ({
  kind: 'directory',
  name: handle.name,
  async entries() {
    const entries: Array<LibraryDirectory | LibraryFileEntry> = [];
    for await (const child of handle.values()) {
      if (child.kind === 'directory') entries.push(directoryHandleAdapter(child));
      else entries.push(fileEntry(await child.getFile(), child.name));
    }
    return entries;
  },
});

interface VirtualDirectory {
  directories: Map<string, VirtualDirectory>;
  files: File[];
}

/**
 * Adapts a folder-upload `File[]` (each with `webkitRelativePath`) for the corpus builder.
 * The first path segment is the picked folder itself and is treated as the library root.
 *
 * @param files - Files from an `<input type="file" webkitdirectory>`.
 * @returns Root adapter and the picked folder's name.
 */
export const fileListAdapter = (files: File[]): { root: LibraryDirectory; label: string } => {
  const tree: VirtualDirectory = { directories: new Map(), files: [] };
  let label = 'Uploaded folder';
  for (const file of files) {
    const segments = (file.webkitRelativePath || file.name).split('/').filter(Boolean);
    if (segments.length > 1) label = segments[0];
    const inner = segments.length > 1 ? segments.slice(1) : segments;
    let node = tree;
    for (const segment of inner.slice(0, -1)) {
      let next = node.directories.get(segment);
      if (!next) {
        next = { directories: new Map(), files: [] };
        node.directories.set(segment, next);
      }
      node = next;
    }
    node.files.push(file);
  }
  const adapt = (node: VirtualDirectory, name: string): LibraryDirectory => ({
    kind: 'directory',
    name,
    entries: async () => [
      ...Array.from(node.directories, ([childName, child]) => adapt(child, childName)),
      ...node.files.map(file => fileEntry(file)),
    ],
  });
  return { root: adapt(tree, label), label };
};

const resolveDirectory = async (root: DirectoryHandleLike, segments: string[], create: boolean) => {
  let current = root;
  for (const segment of segments) current = await current.getDirectoryHandle(segment, { create });
  return current;
};

const exists = async (directory: DirectoryHandleLike, name: string): Promise<boolean> => {
  for await (const child of directory.values()) if (child.name === name) return true;
  return false;
};

/**
 * Writes one file into the library.
 *
 * @param root - Writable library root, or `null` for read-only sources.
 * @param destinationDirectory - Library-relative folder (must be under a library root folder).
 * @param name - File name.
 * @param content - File contents.
 * @param replace - Overwrite an existing file with the same name.
 * @returns The library-relative path written.
 * @throws ReadOnlyLibraryError, ArtifactPathError or ArtifactExistsError; DOMExceptions
 *   from the File System Access API (e.g. permission denied) propagate unchanged.
 * @remarks Side effects: creates missing folders and writes to the user's disk.
 */
export const writeArtifact = async (
  root: DirectoryHandleLike | null,
  destinationDirectory: string,
  name: string,
  content: Blob | string,
  replace: boolean,
): Promise<string> => {
  if (!root) throw new ReadOnlyLibraryError();
  const segments = validateAddDestination(destinationDirectory);
  const fileName = validateArtifactName(name);
  const path = [...segments, fileName].join('/');
  const directory = await resolveDirectory(root, segments, true);
  if (!replace && (await exists(directory, fileName))) throw new ArtifactExistsError(path);
  const handle = await directory.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  return path;
};

/**
 * Removes a file or folder from the library.
 *
 * @param root - Writable library root, or `null` for read-only sources.
 * @param relativePath - Library-relative path of the artifact.
 * @param recursive - Required to remove a non-empty folder.
 * @throws ReadOnlyLibraryError or ArtifactPathError; DOMExceptions (`NotFoundError`,
 *   `InvalidModificationError` for non-empty folders without `recursive`) propagate.
 * @remarks Side effects: deletes from the user's disk.
 */
export const removeArtifact = async (
  root: DirectoryHandleLike | null,
  relativePath: string,
  recursive: boolean,
): Promise<void> => {
  if (!root) throw new ReadOnlyLibraryError();
  const segments = validateRemoveTarget(relativePath);
  const parent = await resolveDirectory(root, segments.slice(0, -1), false);
  await parent.removeEntry(segments[segments.length - 1], { recursive });
};
