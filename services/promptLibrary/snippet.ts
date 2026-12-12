/**
 * Result snippets for Prompt Library hits.
 *
 * Purpose: pick the window of a document body that contains the most distinct matched query
 * tokens and render it as HTML-escaped text with `<mark>` around matches. This mirrors
 * SQLite FTS5 `snippet(search, body, '<mark>', '</mark>', ' … ', 36)` as used by Perfect
 * Prompts, but the output is always safe to inject because all source text is escaped.
 *
 * External dependencies: none.
 * Fallback semantics: when the body has no match (e.g. only the path matched) the escaped
 * path is returned. Bodies are scanned only up to `MAX_SNIPPET_SCAN_CHARS`.
 * Timeout strategy: not applicable; bounded by the scan limit.
 */
import { tokenizeWithPositions } from './textTokenizer.ts';

export const SNIPPET_TOKENS = 36;
export const MAX_SNIPPET_SCAN_CHARS = 200_000;
const ELLIPSIS = ' … ';

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

/**
 * Escapes text for safe inclusion in HTML.
 *
 * @param text - Untrusted text.
 * @returns Escaped text.
 */
export const escapeSnippetHtml = (text: string): string => text.replace(/[&<>"']/g, char => HTML_ESCAPES[char]);

/** Predicate telling whether an index token counts as a match for the current query. */
export type TokenMatcher = (token: string) => boolean;

/**
 * Builds a highlighted snippet.
 *
 * @param body - Document body.
 * @param fallback - Text to return (escaped) when the body has no matching token.
 * @param isMatch - Returns true for tokens matched by the query (exact or prefix).
 * @param windowSize - Number of tokens in the snippet window.
 * @returns HTML string containing only escaped text and `<mark>` elements.
 */
export const buildSnippet = (
  body: string,
  fallback: string,
  isMatch: TokenMatcher,
  windowSize: number = SNIPPET_TOKENS,
): string => {
  const scanned = body.length > MAX_SNIPPET_SCAN_CHARS ? body.slice(0, MAX_SNIPPET_SCAN_CHARS) : body;
  const tokens = tokenizeWithPositions(scanned);
  const matched = tokens.map(entry => isMatch(entry.token));
  if (!matched.some(Boolean)) return escapeSnippetHtml(fallback);

  // Slide a window and keep the one with the most distinct matched tokens (ties: earliest).
  let bestStart = 0;
  let bestScore = -1;
  for (let start = 0; start < tokens.length; start += 1) {
    if (!matched[start]) continue;
    const distinct = new Set<string>();
    const begin = Math.max(0, Math.min(start - 4, tokens.length - windowSize));
    const end = Math.min(tokens.length, begin + windowSize);
    for (let index = begin; index < end; index += 1) {
      if (matched[index]) distinct.add(tokens[index].token);
    }
    if (distinct.size > bestScore) {
      bestScore = distinct.size;
      bestStart = begin;
    }
  }

  const windowEnd = Math.min(tokens.length, bestStart + windowSize);
  const textStart = bestStart === 0 ? 0 : tokens[bestStart].start;
  const textEnd = windowEnd >= tokens.length ? scanned.length : tokens[windowEnd - 1].end;
  let html = bestStart === 0 ? '' : ELLIPSIS;
  let cursor = textStart;
  for (let index = bestStart; index < windowEnd; index += 1) {
    const { start, end } = tokens[index];
    if (!matched[index]) continue;
    html += escapeSnippetHtml(scanned.slice(cursor, start));
    html += `<mark>${escapeSnippetHtml(scanned.slice(start, end))}</mark>`;
    cursor = end;
  }
  html += escapeSnippetHtml(scanned.slice(cursor, textEnd));
  if (textEnd < body.length) html += ELLIPSIS;
  return html.replace(/\s+/g, ' ').trim();
};
