/**
 * Prompt Library artifact preview.
 *
 * Purpose: show one artifact's metadata and extracted text with the actions the Perfect
 * Prompts desktop app offered (copy path, copy content, remove) plus suite integrations:
 * download, "Use in Prompt Enhancer" and "Send to Chat". Markdown renders through the
 * sanitizing renderer; everything else shows as preformatted text.
 *
 * External dependencies: the Prompt Library store (`read`), clipboard API, DOMPurify via
 * `renderMarkdownToSafeHtml`.
 * Fallback semantics: unreadable or non-text artifacts show a short notice; clipboard
 * failures are reported inline instead of being swallowed.
 * Timeout strategy: none; reads are in-memory lookups.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { PREVIEW_CHAR_LIMIT } from '../../../config/promptLibraryConfig';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import type { LibraryNode } from '../../../services/promptLibrary/types';
import { downloadBlob } from '../../../utils/downloadUtils';
import { renderMarkdownToSafeHtml } from '../../../utils/safeMarkdown';
import { LibraryButton, formatType, type LibraryHandoff } from './libraryUi';

interface ArtifactPreviewProps {
  store: PromptLibraryStore;
  node: Pick<LibraryNode, 'path' | 'name' | 'area' | 'artifactType' | 'runtime' | 'sourceScope' | 'kind' | 'extension' | 'contentIndexed'> | null;
  writable: boolean;
  onHandoff: LibraryHandoff;
  onRemove?: (path: string, isDirectory: boolean) => void;
}

const copy = async (text: string, setNotice: (value: string) => void, label: string) => {
  try {
    await navigator.clipboard.writeText(text);
    setNotice(`${label} copied.`);
  } catch (error) {
    console.warn('[prompt-library] Clipboard write failed', { operation: 'copy', failure_class: (error as Error)?.name });
    setNotice('Clipboard unavailable — select the text and copy it manually.');
  }
};

export const ArtifactPreview: React.FC<ArtifactPreviewProps> = ({ store, node, writable, onHandoff, onRemove }) => {
  const [content, setContent] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [rendered, setRendered] = useState(true);

  useEffect(() => {
    let active = true;
    setContent(null);
    setNotice('');
    if (node?.kind === 'file') {
      store.read(node.path).then(
        text => active && setContent(text ?? ''),
        error => active && setNotice(`Preview unavailable: ${(error as Error).message}`),
      );
    }
    return () => {
      active = false;
    };
  }, [store, node?.path, node?.kind]);

  const truncated = content !== null && content.length > PREVIEW_CHAR_LIMIT;
  const shown = content === null ? '' : truncated ? `${content.slice(0, PREVIEW_CHAR_LIMIT)}\n\n[… preview truncated …]` : content;
  const isMarkdown = node?.extension === '.md' || node?.extension === '.mmd';
  const html = useMemo(() => (isMarkdown && rendered && shown ? renderMarkdownToSafeHtml(shown) : ''), [isMarkdown, rendered, shown]);

  if (!node) {
    return <p className="p-4 text-sm text-text-secondary">Select a result to preview it.</p>;
  }

  const hasText = !!content;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div>
        <h3 className="break-all text-base font-semibold text-text-primary">{node.name}</h3>
        <p className="text-xs text-text-secondary">
          {node.area} · {formatType(node.artifactType)} · {node.runtime || 'generic'} · {node.sourceScope}
        </p>
        <p className="break-all text-[11px] text-text-secondary">{node.path}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <LibraryButton onClick={() => copy(node.path, setNotice, 'Path')}>Copy Path</LibraryButton>
        <LibraryButton disabled={!hasText} onClick={() => copy(content ?? '', setNotice, 'Content')}>Copy Content</LibraryButton>
        <LibraryButton disabled={!hasText} onClick={() => downloadBlob(content ?? '', 'text/plain;charset=utf-8', node.name)}>Download</LibraryButton>
        <LibraryButton variant="primary" disabled={!hasText} onClick={() => onHandoff('promptEnhancer', content ?? '')}>Use in Prompt Enhancer</LibraryButton>
        <LibraryButton variant="primary" disabled={!hasText} onClick={() => onHandoff('chat', content ?? '')}>Send to Chat</LibraryButton>
        {isMarkdown && hasText && (
          <LibraryButton onClick={() => setRendered(value => !value)}>{rendered ? 'Show Source' : 'Render Markdown'}</LibraryButton>
        )}
        {writable && onRemove && (
          <LibraryButton variant="danger" onClick={() => onRemove(node.path, node.kind === 'directory')}>Remove</LibraryButton>
        )}
      </div>
      {notice && <p className="text-xs text-text-secondary" role="status">{notice}</p>}
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border-color bg-secondary/30 p-3">
        {node.kind === 'directory' ? (
          <p className="text-sm text-text-secondary">Folder. Use the Library tab to browse its contents.</p>
        ) : content === null ? (
          <p className="text-sm text-text-secondary">Loading…</p>
        ) : !content ? (
          <p className="text-sm text-text-secondary">No searchable text was extracted from this file ({node.extension || 'no extension'}); it is indexed by path and name only.</p>
        ) : html ? (
          <div className="prose prose-invert max-w-none text-sm" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="whitespace-pre-wrap break-words font-mono text-xs text-text-primary">{shown}</pre>
        )}
      </div>
    </div>
  );
};
