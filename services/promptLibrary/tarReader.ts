/**
 * Minimal (ustar) TAR reader.
 *
 * Purpose: list regular-file members of an uncompressed TAR stream so gzip-compressed
 * archives (some `.skill` bundles are `.tar.gz` rather than ZIP) can be indexed.
 *
 * External dependencies: none; gunzipping is done by the caller.
 * Fallback semantics: stops at the first all-zero block or truncated header; non-regular
 * entries (directories, links, PAX headers) are skipped.
 * Timeout strategy: not applicable; linear in archive size.
 */

export interface TarMember {
  name: string;
  data: Uint8Array;
}

const BLOCK = 512;
const decoder = new TextDecoder('utf-8');

const readString = (bytes: Uint8Array, start: number, length: number): string => {
  const slice = bytes.subarray(start, start + length);
  const end = slice.indexOf(0);
  return decoder.decode(end >= 0 ? slice.subarray(0, end) : slice);
};

/** True when the bytes start with the gzip magic number. */
export const isGzip = (bytes: Uint8Array): boolean => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

/**
 * Lists regular files in a TAR archive.
 *
 * @param bytes - Uncompressed TAR bytes.
 * @returns Regular-file members with their contents (views into `bytes`).
 */
export const listTarMembers = (bytes: Uint8Array): TarMember[] => {
  const members: TarMember[] = [];
  let offset = 0;
  while (offset + BLOCK <= bytes.length) {
    const header = bytes.subarray(offset, offset + BLOCK);
    if (header.every(byte => byte === 0)) break;
    const size = Number.parseInt(readString(header, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 0x30);
    const prefix = readString(header, 345, 155);
    const name = prefix ? `${prefix}/${readString(header, 0, 100)}` : readString(header, 0, 100);
    const dataStart = offset + BLOCK;
    if (!Number.isFinite(size) || dataStart + size > bytes.length) break;
    if (type === '0' || type === '\0') members.push({ name, data: bytes.subarray(dataStart, dataStart + size) });
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;
  }
  return members;
};
