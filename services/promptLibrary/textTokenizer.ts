/**
 * Index tokenizer equivalent to SQLite FTS5 `porter unicode61`.
 *
 * Purpose: split text into searchable tokens. Letters and digits form tokens; every other
 * character (including `_`, `-`, `/`, `.`) separates them. Tokens are lower-cased, diacritics
 * are removed, and each token is Porter-stemmed.
 *
 * External dependencies: none (uses `String.prototype.normalize`).
 * Fallback semantics: tokens longer than `MAX_TOKEN_LENGTH` are skipped, which keeps base64
 * blobs and minified code from bloating the vocabulary.
 * Timeout strategy: not applicable; linear in input length.
 */
import { porterStem } from './porterStemmer.ts';

const TOKEN_PATTERN = /[\p{L}\p{N}]+/gu;
const DIACRITICS = /\p{M}+/gu;
export const MAX_TOKEN_LENGTH = 64;

/**
 * Lower-cases a token and removes combining diacritical marks.
 *
 * @param token - Raw token.
 * @returns The folded token.
 */
export const foldToken = (token: string): string =>
  /[^\u0000-\u007f]/.test(token) ? token.toLowerCase().normalize('NFD').replace(DIACRITICS, '') : token.toLowerCase();

/**
 * Tokenizes text into stemmed index tokens.
 *
 * @param text - Any text.
 * @returns Stemmed tokens in order of appearance (duplicates kept for term frequency).
 */
export const tokenize = (text: string): string[] => {
  const tokens: string[] = [];
  if (!text) return tokens;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    if (match[0].length > MAX_TOKEN_LENGTH) continue;
    tokens.push(porterStem(foldToken(match[0])));
  }
  return tokens;
};

/** A token with its character span in the source text (used for snippets). */
export interface PositionedToken {
  token: string;
  start: number;
  end: number;
}

/**
 * Tokenizes text and keeps each token's character offsets.
 *
 * @param text - Source text.
 * @returns Stemmed tokens with `[start, end)` offsets into `text`.
 */
export const tokenizeWithPositions = (text: string): PositionedToken[] => {
  const tokens: PositionedToken[] = [];
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    if (match[0].length > MAX_TOKEN_LENGTH) continue;
    const start = match.index ?? 0;
    tokens.push({ token: porterStem(foldToken(match[0])), start, end: start + match[0].length });
  }
  return tokens;
};
