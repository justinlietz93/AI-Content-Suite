/**
 * Promise-based wrapper around the global Mermaid renderer (loaded from a CDN in index.html).
 *
 * Purpose: Mermaid 10 replaced the `render(id, code, callback)` API with
 * `render(id, code) => Promise<{ svg }>`. Calling the old signature silently never invokes the
 * callback, so diagrams never appeared. This helper uses the current API and also cleans up the
 * temporary element Mermaid leaves in `document.body` when a render fails.
 *
 * External dependencies: global `mermaid` (CDN script).
 * Fallback semantics: rejects when Mermaid is unavailable or the diagram is invalid; callers show
 * an inline error.
 * Timeout strategy: none; rendering is local and bounded by diagram size (`maxTextSize`).
 */
declare const mermaid: any;

/**
 * Renders Mermaid source to an SVG string.
 *
 * @param id - Unique DOM id for the render (must be a valid CSS identifier).
 * @param code - Mermaid diagram source.
 * @returns The rendered SVG markup.
 * @throws Error when Mermaid is not loaded or the diagram cannot be parsed/rendered.
 * @remarks Side effects: Mermaid temporarily inserts and removes DOM nodes.
 */
export const renderMermaidSvg = async (id: string, code: string): Promise<string> => {
  if (typeof mermaid === 'undefined' || typeof mermaid.render !== 'function') {
    throw new Error('Mermaid library is not loaded.');
  }
  try {
    const result = await mermaid.render(id, code);
    return typeof result === 'string' ? result : result.svg;
  } catch (error) {
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
    throw error;
  }
};
