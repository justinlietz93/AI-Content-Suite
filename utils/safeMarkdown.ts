/**
 * Markdown-to-HTML rendering with XSS sanitization.
 *
 * Purpose: every AI response is untrusted (it can be steered by prompt injection hidden in
 * uploaded documents or retrieved vector-store context). Rendering it with `marked.parse` straight
 * into `innerHTML` allowed arbitrary script execution, e.g. `<img src=x onerror=...>`, which could
 * read the API keys stored in localStorage. This module is the single choke point: parse with
 * `marked`, then sanitize with DOMPurify before the HTML reaches the DOM.
 *
 * External dependencies: global `marked` (CDN script in index.html), `dompurify` (npm).
 * Fallback semantics: when `marked` is unavailable, the markdown is HTML-escaped and wrapped in a
 * pre-wrapped paragraph so it is still readable and still safe.
 * Timeout strategy: not applicable (synchronous, local).
 */
import DOMPurify from 'dompurify';

declare const marked: { parse: (markdown: string) => string } | undefined;

/**
 * Escapes the five HTML-significant characters.
 *
 * @param value - Raw text.
 * @returns Text safe to interpolate into HTML element content or attribute values.
 */
export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Removes scripts, event-handler attributes, `javascript:` URLs, and other active content.
 *
 * @param html - Untrusted HTML.
 * @returns Sanitized HTML.
 */
export const sanitizeHtml = (html: string): string => DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });

/**
 * Renders untrusted markdown to sanitized HTML.
 *
 * @param markdown - Markdown produced by a model or user.
 * @returns HTML safe to assign to `innerHTML`.
 * @throws Never; parser failures fall back to escaped plain text and are logged.
 */
export const renderMarkdownToSafeHtml = (markdown: string): string => {
  const source = markdown ?? '';
  if (typeof marked === 'undefined' || !marked) {
    return `<p class="whitespace-pre-wrap">${escapeHtml(source)}</p>`;
  }
  try {
    return sanitizeHtml(String(marked.parse(source)));
  } catch (error) {
    console.error('Markdown rendering failed; showing escaped text instead.', error);
    return `<p class="whitespace-pre-wrap">${escapeHtml(source)}</p>`;
  }
};
