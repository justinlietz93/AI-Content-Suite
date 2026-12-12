import { describe, expect, it, vi } from 'vitest';
import { ArtifactPathError, validateAddDestination, validateRemoveTarget } from '../../services/promptLibrary/artifactPaths';
import { createLibraryEngineCore } from '../../services/promptLibrary/libraryEngineCore';
import {
  ArtifactExistsError,
  ReadOnlyLibraryError,
  fileListAdapter,
  removeArtifact,
  writeArtifact,
  type DirectoryHandleLike,
  type FileHandleLike,
} from '../../services/promptLibrary/localFolderSource';
import { PromptLibraryStore } from '../../services/promptLibrary/promptLibraryStore';
import { CATALOG_SCHEMA, CORPUS_SCHEMA } from '../../services/promptLibrary/types';
import { doc } from './fixtures';

/** In-memory File System Access directory handle. */
const memoryHandle = (name: string, files = new Map<string, string>(), dirs = new Map<string, DirectoryHandleLike>()): DirectoryHandleLike => {
  const handle: DirectoryHandleLike = {
    kind: 'directory',
    name,
    async *values() {
      for (const dir of dirs.values()) yield dir;
      for (const fileName of files.keys()) yield fileHandle(fileName);
    },
    async getDirectoryHandle(child, options) {
      if (!dirs.has(child)) {
        if (!options?.create) throw new DOMException('missing', 'NotFoundError');
        dirs.set(child, memoryHandle(child));
      }
      return dirs.get(child)!;
    },
    async getFileHandle(child) {
      if (!files.has(child)) files.set(child, '');
      return fileHandle(child);
    },
    async removeEntry(child, options) {
      const dir = dirs.get(child);
      if (dir && !options?.recursive) throw new DOMException('not empty', 'InvalidModificationError');
      if (!dirs.delete(child) && !files.delete(child)) throw new DOMException('missing', 'NotFoundError');
    },
  };
  const fileHandle = (fileName: string): FileHandleLike => ({
    kind: 'file',
    name: fileName,
    getFile: async () => new File([files.get(fileName) ?? ''], fileName),
    createWritable: async () => {
      let buffer = '';
      return {
        write: async (data: Blob | string) => {
          buffer += typeof data === 'string' ? data : await data.text();
        },
        close: async () => {
          files.set(fileName, buffer);
        },
      };
    },
  });
  return handle;
};

describe('artifact path safety', () => {
  it('only writes inside library folders and never touches protected or escaping paths', () => {
    console.info('Proves add/remove validation blocks traversal, protected roots and the root itself.');
    expect(validateAddDestination('/Prompts/Templates/')).toEqual(['Prompts', 'Templates']);
    expect(() => validateAddDestination('Prompts/../Application')).toThrow(ArtifactPathError);
    expect(() => validateAddDestination('Application/x')).toThrow(ArtifactPathError);
    expect(() => validateAddDestination('NotALibraryRoot')).toThrow(ArtifactPathError);
    expect(() => validateAddDestination('C:/Windows')).toThrow(ArtifactPathError);
    expect(() => validateRemoveTarget('')).toThrow(ArtifactPathError);
    expect(() => validateRemoveTarget('README.md')).toThrow(ArtifactPathError);
  });
});

describe('local folder store', () => {
  it('writes, refuses silent overwrite, replaces on request and removes', async () => {
    console.info('Proves folder writes create folders, protect existing files unless replace is set, and delete safely.');
    const root = memoryHandle('library');
    expect(await writeArtifact(root, 'Prompts/New', 'a.md', 'v1', false)).toBe('Prompts/New/a.md');
    await expect(writeArtifact(root, 'Prompts/New', 'a.md', 'v2', false)).rejects.toBeInstanceOf(ArtifactExistsError);
    await writeArtifact(root, 'Prompts/New', 'a.md', 'v2', true);
    const prompts = await root.getDirectoryHandle('Prompts');
    const folder = await prompts.getDirectoryHandle('New');
    expect(await (await (await folder.getFileHandle('a.md')).getFile()).text()).toBe('v2');
    await expect(removeArtifact(root, 'Prompts/New', false)).rejects.toMatchObject({ name: 'InvalidModificationError' });
    await removeArtifact(root, 'Prompts/New', true);
    await expect(prompts.getDirectoryHandle('New')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(writeArtifact(null, 'Prompts', 'a.md', 'x', false)).rejects.toBeInstanceOf(ReadOnlyLibraryError);
  });

  it('treats the first segment of uploaded paths as the library root', async () => {
    console.info('Proves folder uploads map webkitRelativePath onto library-relative paths.');
    const file = new File(['hello'], 'a.md');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Perfect_Prompts/Prompts/a.md' });
    const { root, label } = fileListAdapter([file]);
    expect(label).toBe('Perfect_Prompts');
    const [prompts] = await root.entries();
    expect(prompts).toMatchObject({ kind: 'directory', name: 'Prompts' });
  });
});

describe('PromptLibraryStore', () => {
  const okJson = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

  it('loads the bundled index, searches it, and keeps it when a reload fails', async () => {
    console.info('Proves the bundled catalog+corpus load into a searchable index and a failed reload is reported without losing it.');
    const docs = [doc('Prompts/a.md', 'alpha prompt')];
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => (String(url).endsWith('catalog.json')
      ? okJson({ schema: CATALOG_SCHEMA, builtAt: '2026-01-01T00:00:00Z', report: { errors: 0 }, nodes: docs.map(({ body: _b, ...node }) => node) })
      : okJson({ schema: CORPUS_SCHEMA, builtAt: '2026-01-01T00:00:00Z', bodies: { 'Prompts/a.md': 'alpha prompt' } })));
    const store = new PromptLibraryStore(createLibraryEngineCore(fetchMock as typeof fetch));
    await store.ensureLoaded();
    expect(store.getState()).toMatchObject({ phase: 'ready', writable: false, error: null });
    expect(store.getState().status?.nodeCount).toBe(1);
    expect((await store.search({ query: 'alpha' })).hits.map(hit => hit.path)).toEqual(['Prompts/a.md']);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockImplementation(async () => ({ ok: false, status: 404 }) as Response);
    await store.loadBundled();
    expect(store.getState().phase).toBe('ready');
    expect(store.getState().error).toMatch(/HTTP 404/);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][1]).toMatchObject({ operation: 'load_bundled', fallback_used: 'previous_index' });
    expect((await store.search({ query: 'alpha' })).hits).toHaveLength(1);
    errorSpy.mockRestore();
  });

  it('indexes an uploaded folder read-only', async () => {
    console.info('Proves an uploaded folder becomes the active, read-only source.');
    const store = new PromptLibraryStore(createLibraryEngineCore());
    const file = new File(['beta skill'], 'SKILL.md');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'Lib/Skills/beta/SKILL.md' });
    await store.openFolderFiles([file]);
    expect(store.getState()).toMatchObject({ phase: 'ready', writable: false, source: { kind: 'folder', label: 'Lib' } });
    expect((await store.search({ query: 'beta' })).hits.map(hit => hit.path)).toContain('Skills/beta/SKILL.md');
    await expect(store.addArtifact({ directory: 'Skills', name: 'x.md', content: 'x', replace: false }))
      .rejects.toBeInstanceOf(ReadOnlyLibraryError);
  });
});
