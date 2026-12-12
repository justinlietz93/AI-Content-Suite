/**
 * Searchable-text extraction for library artifacts.
 *
 * Purpose: turn file bytes into indexable text with the same coverage Perfect Prompts had:
 * plain-text/code formats, Jupyter notebooks, PDF (text layer), Office Open XML
 * (`.docx/.pptx/.xlsx`), OpenDocument (`.odt/.ods/.odp`) and archives (`.zip/.skill`, ZIP or
 * gzip-compressed TAR: member names plus text members).
 *
 * External dependencies: injected `ExtractionDependencies` — a raw-deflate inflater and an
 * optional PDF text reader — so the module runs unchanged in Node (build script) and in the
 * browser (local-folder sources).
 * Fallback semantics: unknown/binary formats yield `''` (the node is still indexed by path
 * and name, with `contentIndexed: false`). When no PDF reader is supplied, PDFs yield `''`.
 * Errors propagate to the caller, which counts them as extraction errors.
 * Timeout strategy: input sizes are bounded (`MAX_TEXT_BYTES`, ZIP member/total caps); PDF
 * reading stops once `MAX_TEXT_BYTES` of text is collected.
 */
import { isGzip, listTarMembers } from './tarReader.ts';
import { listZipMembers, readZipMember, type InflateRaw } from './zipReader.ts';

export const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.c', '.cc', '.cfg', '.conf', '.cpp', '.cs', '.css', '.csv', '.go',
  '.h', '.hpp', '.html', '.ini', '.java', '.js', '.json', '.jsonl',
  '.jsx', '.lean', '.log', '.md', '.mmd', '.mjs', '.py', '.r', '.rs', '.rst',
  '.sh', '.sql', '.tex', '.toml', '.ts', '.tsv', '.tsx', '.txt',
  '.xml', '.xsd', '.yaml', '.yml',
]);
export const MAX_TEXT_BYTES = 10 * 1024 * 1024;
export const MAX_ZIP_MEMBER_BYTES = 2 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 8 * 1024 * 1024;
const BINARY_SNIFF_BYTES = 8192;

/** Extracts the text layer of a PDF, stopping once `maxBytes` of text is gathered. */
export type PdfTextReader = (bytes: Uint8Array, maxBytes: number) => Promise<string>;

export interface ExtractionDependencies {
  inflateRaw: InflateRaw;
  /** Decompresses gzip data; enables `.tar.gz`-style `.skill` bundles. */
  gunzip?: (data: Uint8Array) => Promise<Uint8Array>;
  readPdfText?: PdfTextReader;
}

const utf8 = new TextDecoder('utf-8');

/** Extensions whose content can be extracted (used to decide whether to read a file at all). */
export const isExtractable = (extension: string): boolean =>
  TEXT_EXTENSIONS.has(extension)
  || ['.ipynb', '.pdf', '.docx', '.pptx', '.xlsx', '.odt', '.ods', '.odp', '.zip', '.skill'].includes(extension);

const looksBinary = (bytes: Uint8Array): boolean => bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0);

/**
 * Decodes bounded UTF-8 text. Inputs over `MAX_TEXT_BYTES` keep the first 80% and last 20%
 * of the budget with a gap marker, matching Perfect Prompts' bounded reader.
 *
 * @param bytes - File bytes.
 * @returns Decoded text, or `''` when the content looks binary.
 */
export const decodeBoundedText = (bytes: Uint8Array): string => {
  let data = bytes;
  if (bytes.length > MAX_TEXT_BYTES) {
    const head = Math.floor((MAX_TEXT_BYTES * 4) / 5);
    const tail = MAX_TEXT_BYTES - head;
    const marker = new TextEncoder().encode('\n[... bounded index gap ...]\n');
    data = new Uint8Array(head + marker.length + tail);
    data.set(bytes.subarray(0, head), 0);
    data.set(marker, head);
    data.set(bytes.subarray(bytes.length - tail), head + marker.length);
  }
  return looksBinary(data) ? '' : utf8.decode(data);
};

const decodeEntities = (text: string): string =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/**
 * Returns the character data of an XML document (tags removed, whitespace collapsed).
 *
 * @param raw - XML bytes.
 * @returns Plain text.
 */
export const xmlText = (raw: Uint8Array): string =>
  decodeEntities(utf8.decode(raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();

/**
 * Concatenates the text of a notebook's cells and text outputs.
 *
 * @param text - `.ipynb` JSON.
 * @returns Notebook text.
 * @throws SyntaxError when the notebook is not valid JSON.
 */
export const notebookText = (text: string): string => {
  const data = JSON.parse(text) as { cells?: Array<{ source?: unknown; outputs?: Array<{ text?: unknown }> }> };
  const join = (value: unknown): string => (Array.isArray(value) ? value.join('') : String(value ?? ''));
  const pieces: string[] = [];
  for (const cell of data.cells ?? []) {
    pieces.push(join(cell.source));
    for (const output of cell.outputs ?? []) if (output.text) pieces.push(join(output.text));
  }
  return pieces.join('\n');
};

const openXmlTargets = (names: string[], extension: string): string[] => {
  if (extension === '.docx') {
    return names.filter(name => name === 'word/document.xml' || name.startsWith('word/header') || name.startsWith('word/footer'));
  }
  if (extension === '.pptx') return names.filter(name => name.startsWith('ppt/slides/slide') && name.endsWith('.xml'));
  return names.filter(name => name === 'xl/sharedStrings.xml' || (name.startsWith('xl/worksheets/sheet') && name.endsWith('.xml')));
};

const archiveXmlText = async (bytes: Uint8Array, targets: (names: string[]) => string[], deps: ExtractionDependencies) => {
  const members = listZipMembers(bytes);
  const wanted = new Set(targets(members.map(member => member.name)));
  const pieces: string[] = [];
  for (const member of members) {
    if (!wanted.has(member.name)) continue;
    const data = await readZipMember(bytes, member, deps.inflateRaw);
    if (data) pieces.push(xmlText(data));
  }
  return pieces.filter(Boolean).join('\n');
};

interface ArchiveMember {
  name: string;
  size: number;
  read(): Promise<Uint8Array | null>;
}

const archiveMembers = async (bytes: Uint8Array, deps: ExtractionDependencies): Promise<ArchiveMember[]> => {
  if (isGzip(bytes)) {
    if (!deps.gunzip) return [];
    return listTarMembers(await deps.gunzip(bytes)).map(member => ({
      name: member.name, size: member.data.length, read: async () => member.data,
    }));
  }
  return listZipMembers(bytes).map(member => ({
    name: member.name, size: member.uncompressedSize, read: () => readZipMember(bytes, member, deps.inflateRaw),
  }));
};

const archiveText = async (bytes: Uint8Array, deps: ExtractionDependencies): Promise<string> => {
  const pieces: string[] = [];
  let consumed = 0;
  for (const member of await archiveMembers(bytes, deps)) {
    pieces.push(member.name);
    const extension = member.name.slice(member.name.lastIndexOf('.')).toLowerCase();
    if (member.name.endsWith('/') || !(TEXT_EXTENSIONS.has(extension) || extension === '.ipynb')) continue;
    if (member.size > MAX_ZIP_MEMBER_BYTES || consumed >= MAX_ZIP_TOTAL_BYTES) continue;
    const data = await member.read();
    if (!data) continue;
    consumed += data.length;
    if (!looksBinary(data)) pieces.push(utf8.decode(data));
  }
  return pieces.join('\n');
};

/**
 * Extracts searchable text from a file.
 *
 * @param extension - Lower-cased extension including the dot.
 * @param bytes - File contents.
 * @param deps - Environment-specific decompression and PDF readers.
 * @returns Extracted text; `''` for unsupported or binary content.
 * @throws Error subclasses from ZIP/JSON/PDF parsing; callers count these as errors.
 */
export const extractSearchableText = async (
  extension: string,
  bytes: Uint8Array,
  deps: ExtractionDependencies,
): Promise<string> => {
  if (TEXT_EXTENSIONS.has(extension)) return decodeBoundedText(bytes);
  switch (extension) {
    case '.ipynb':
      return notebookText(decodeBoundedText(bytes));
    case '.pdf':
      return deps.readPdfText ? deps.readPdfText(bytes, MAX_TEXT_BYTES) : '';
    case '.docx':
    case '.pptx':
    case '.xlsx':
      return archiveXmlText(bytes, names => openXmlTargets(names, extension), deps);
    case '.odt':
    case '.ods':
    case '.odp':
      return archiveXmlText(bytes, names => names.filter(name => ['content.xml', 'styles.xml', 'meta.xml'].includes(name)), deps);
    case '.zip':
    case '.skill':
      return archiveText(bytes, deps);
    default:
      return '';
  }
};
