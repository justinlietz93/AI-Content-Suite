import { deflateRawSync, gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildLibraryCorpus } from '../../services/promptLibrary/corpusBuilder';
import { IgnoreMatcher } from '../../services/promptLibrary/ignoreRules';
import { extractSearchableText, type ExtractionDependencies } from '../../services/promptLibrary/textExtraction';
import { memoryDirectory } from './fixtures';

const deps: ExtractionDependencies = {
  inflateRaw: async data => new Uint8Array(inflateRawSync(data)),
  gunzip: async data => new Uint8Array(gunzipSync(data)),
};

/** Builds a ZIP archive with deflated members (enough of the format for the reader). */
const makeZip = (files: Record<string, string>): Uint8Array => {
  const encoder = new TextEncoder();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(encoder.encode(name));
    const raw = Buffer.from(encoder.encode(text));
    const data = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
};

/** Builds a one-file ustar archive. */
const makeTar = (name: string, text: string): Uint8Array => {
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(`${text.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('0', 156);
  const body = Buffer.alloc(Math.ceil(text.length / 512) * 512);
  body.write(text, 0);
  return new Uint8Array(Buffer.concat([header, body, Buffer.alloc(1024)]));
};

describe('text extraction', () => {
  it('reads Office XML, ZIP and gzip-TAR archives', async () => {
    console.info('Proves .docx text, .zip member names/text and tar.gz .skill bundles are indexable.');
    const docx = makeZip({ 'word/document.xml': '<w:document><w:t>Hello</w:t> <w:t>&amp; world</w:t></w:document>', 'docProps/app.xml': '<x>skip</x>' });
    expect(await extractSearchableText('.docx', docx, deps)).toBe('Hello & world');
    const zip = makeZip({ 'skill/SKILL.md': '# Skill body', 'skill/logo.png': 'PNG' });
    const zipText = await extractSearchableText('.skill', zip, deps);
    expect(zipText).toContain('skill/SKILL.md');
    expect(zipText).toContain('# Skill body');
    expect(zipText).not.toContain('PNG');
    const tgz = new Uint8Array(gzipSync(makeTar('bundle/README.md', 'tarred notes')));
    expect(await extractSearchableText('.skill', tgz, deps)).toContain('tarred notes');
  });

  it('treats NUL-containing text files as binary and unknown formats as unindexed', async () => {
    console.info('Proves binary data never pollutes the index.');
    expect(await extractSearchableText('.txt', new Uint8Array([65, 0, 66]), deps)).toBe('');
    expect(await extractSearchableText('.ttf', new Uint8Array([1, 2]), deps)).toBe('');
    expect(await extractSearchableText('.pdf', new Uint8Array([1]), deps)).toBe('');
  });
});

describe('ignore rules', () => {
  it('admits only library roots and honours .perfect-promptsignore rules with negation', () => {
    console.info('Proves repository infrastructure and ignored globs stay out of the corpus.');
    const matcher = new IgnoreMatcher('*.tmp\nPrompts/Drafts/\n!keep.tmp\n# comment');
    expect(matcher.ignored('README.md', false)).toBe(true);
    expect(matcher.ignored('Application', true)).toBe(true);
    expect(matcher.ignored('Prompts', true)).toBe(false);
    expect(matcher.ignored('Prompts/x.tmp', false)).toBe(true);
    expect(matcher.ignored('Prompts/keep.tmp', false)).toBe(false);
    expect(matcher.ignored('Prompts/Drafts', true)).toBe(true);
    expect(matcher.ignored('Skills/node_modules', true)).toBe(true);
  });
});

describe('corpus builder', () => {
  const tree = {
    'README.md': 'repo readme',
    Prompts: { 'b.md': 'bravo', 'A.md': 'alpha', Templates: { 't.md': 'template' } },
    Skills: { 'broken.docx': 'not a zip', 'icon.ttf': new Uint8Array([0, 1]) },
  };

  it('walks folders first in case-insensitive order and counts extraction errors', async () => {
    console.info('Proves walk order, root filtering and that a corrupt file is indexed by path with an error counted.');
    const errors: string[] = [];
    const { documents, report } = await buildLibraryCorpus(memoryDirectory('library', tree), {
      extraction: deps,
      onError: path => errors.push(path),
    });
    expect(documents.map(item => item.path)).toEqual([
      'Prompts', 'Prompts/Templates', 'Prompts/Templates/t.md', 'Prompts/A.md', 'Prompts/b.md',
      'Skills', 'Skills/broken.docx', 'Skills/icon.ttf',
    ]);
    expect(errors).toEqual(['Skills/broken.docx']);
    expect(report).toMatchObject({ nodes: 8, indexedFiles: 3, skippedFiles: 2, errors: 1, added: 8 });
  });

  it('reuses unchanged files and reports added/updated/removed on sync', async () => {
    console.info('Proves incremental sync only re-extracts changed files, like Perfect Prompts sync().');
    const first = await buildLibraryCorpus(memoryDirectory('library', tree), { extraction: deps });
    const previous = new Map(first.documents.map(item => [item.path, { ...item }]));
    previous.set('Prompts/A.md', { ...previous.get('Prompts/A.md')!, body: 'cached alpha' });
    const changed = { ...tree, Prompts: { 'A.md': 'alpha', 'c.md': 'charlie', Templates: { 't.md': 'template v2' } } };
    const second = await buildLibraryCorpus(memoryDirectory('library', changed, { 'Prompts/Templates/t.md': 2 }), {
      extraction: deps,
      previous,
    });
    expect(second.documents.find(item => item.path === 'Prompts/A.md')?.body).toBe('cached alpha');
    expect(second.documents.find(item => item.path === 'Prompts/Templates/t.md')?.body).toBe('template v2');
    expect(second.report).toMatchObject({ added: 1, updated: 1, removed: 1 });
  });

  it('stops when aborted', async () => {
    console.info('Proves indexing honours cancellation.');
    const controller = new AbortController();
    controller.abort();
    await expect(buildLibraryCorpus(memoryDirectory('library', tree), { extraction: deps, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
