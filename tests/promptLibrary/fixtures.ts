/**
 * Test fixtures for the Prompt Library: tiny documents and an in-memory directory adapter.
 */
import { classifyRelativePath, extensionOf } from '../../services/promptLibrary/classification';
import type { LibraryDirectory, LibraryFileEntry } from '../../services/promptLibrary/corpusBuilder';
import type { LibraryDocument } from '../../services/promptLibrary/types';

/** Builds a file document with classification derived from its path. */
export const doc = (path: string, body: string): LibraryDocument => ({
  ...classifyRelativePath(path),
  path,
  name: path.split('/').pop()!,
  kind: 'file',
  extension: extensionOf(path),
  size: body.length,
  mtimeMs: 1,
  contentIndexed: body.length > 0,
  body,
});

export type Tree = { [name: string]: Tree | string | Uint8Array };

/** In-memory directory adapter; strings and byte arrays are files, objects are folders. */
export const memoryDirectory = (name: string, tree: Tree, mtimes: Record<string, number> = {}, prefix = ''): LibraryDirectory => ({
  kind: 'directory',
  name,
  entries: async () => Object.entries(tree).map(([child, value]): LibraryDirectory | LibraryFileEntry => {
    const path = prefix ? `${prefix}/${child}` : child;
    if (typeof value === 'string' || value instanceof Uint8Array) {
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
      return { kind: 'file', name: child, size: bytes.length, mtimeMs: mtimes[path] ?? 1, read: async () => bytes };
    }
    return memoryDirectory(child, value, mtimes, path);
  }),
});
