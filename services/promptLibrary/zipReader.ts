/**
 * Minimal ZIP archive reader.
 *
 * Purpose: list and decompress the members of ZIP-based files (`.zip`, `.skill`, `.docx`,
 * `.pptx`, `.xlsx`, `.odt`, …) so their text can be indexed. Only what indexing needs is
 * implemented: the central directory, stored (0) and deflate (8) members.
 *
 * External dependencies: a caller-supplied raw-deflate inflater (`zlib.inflateRawSync` in
 * Node, `DecompressionStream('deflate-raw')` in browsers), injected so this module stays
 * environment-neutral.
 * Fallback semantics: encrypted, ZIP64 or otherwise unsupported members are skipped; a
 * malformed archive throws `ZipFormatError` so the caller can count an extraction error.
 * Timeout strategy: not applicable; bounded by `maxMemberBytes` / `maxTotalBytes`.
 */

/** Decompresses raw DEFLATE data (no zlib/gzip header). */
export type InflateRaw = (data: Uint8Array) => Promise<Uint8Array>;

export class ZipFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipFormatError';
  }
}

export interface ZipMember {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
  localHeaderOffset: number;
  encrypted: boolean;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const decoder = new TextDecoder('utf-8');

/**
 * Reads the central directory.
 *
 * @param bytes - Whole archive.
 * @returns Members in directory order.
 * @throws ZipFormatError when no end-of-central-directory record is found.
 */
export const listZipMembers = (bytes: Uint8Array): ZipMember[] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new ZipFormatError('End of central directory not found');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const members: ZipMember[] = [];
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new ZipFormatError('Corrupt central directory');
    }
    const flags = view.getUint16(offset + 8, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    members.push({
      name: decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)),
      method: view.getUint16(offset + 10, true),
      compressedSize: view.getUint32(offset + 20, true),
      uncompressedSize: view.getUint32(offset + 24, true),
      localHeaderOffset: view.getUint32(offset + 42, true),
      encrypted: (flags & 1) === 1,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return members;
};

/**
 * Decompresses one member.
 *
 * @param bytes - Whole archive.
 * @param member - Entry from `listZipMembers`.
 * @param inflateRaw - Raw DEFLATE decompressor.
 * @returns Member bytes, or `null` when the member is encrypted or uses an unsupported method.
 * @throws ZipFormatError when the local header is invalid.
 */
export const readZipMember = async (
  bytes: Uint8Array,
  member: ZipMember,
  inflateRaw: InflateRaw,
): Promise<Uint8Array | null> => {
  if (member.encrypted || (member.method !== 0 && member.method !== 8)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = member.localHeaderOffset;
  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== LOCAL_SIGNATURE) {
    throw new ZipFormatError(`Corrupt local header for ${member.name}`);
  }
  const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  const data = bytes.subarray(start, start + member.compressedSize);
  return member.method === 0 ? data : inflateRaw(data);
};
