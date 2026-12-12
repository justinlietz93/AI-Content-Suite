/**
 * Prompt Library browser view.
 *
 * Purpose: the Perfect Prompts "Library" page — browse the folder tree, preview artifacts,
 * and (for writable folders) add or remove artifacts, after which the index re-syncs.
 *
 * External dependencies: the Prompt Library store.
 * Fallback semantics: read-only sources hide add/remove and explain how to enable them.
 * Timeout strategy: none.
 */
import React, { useMemo, useState } from 'react';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import type { LibraryNode } from '../../../services/promptLibrary/types';
import { AddArtifactForm } from './AddArtifactForm';
import { ArtifactPreview } from './ArtifactPreview';
import { buildLibraryTree, destinationFor, type LibraryTreeNode } from './libraryTree';
import { LibraryButton, type LibraryHandoff } from './libraryUi';

interface LibraryBrowserViewProps {
  store: PromptLibraryStore;
  nodes: LibraryNode[];
  writable: boolean;
  onHandoff: LibraryHandoff;
  onRemove: (path: string, isDirectory: boolean) => void;
}

const TreeBranch: React.FC<{
  entries: LibraryTreeNode[];
  depth: number;
  expanded: ReadonlySet<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelect: (node: LibraryNode) => void;
}> = ({ entries, depth, expanded, selectedPath, onToggle, onSelect }) => (
  <ul role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? 'Library folders' : undefined}>
    {entries.map(({ node, children }) => {
      const isOpen = expanded.has(node.path);
      return (
        <li key={node.path} role="treeitem" aria-expanded={node.kind === 'directory' ? isOpen : undefined} aria-selected={node.path === selectedPath}>
          <button
            type="button"
            onClick={() => {
              onSelect(node);
              if (node.kind === 'directory') onToggle(node.path);
            }}
            className={`flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-xs ${
              node.path === selectedPath ? 'bg-primary/20 text-text-primary' : 'text-text-secondary hover:bg-secondary/60'
            }`}
            style={{ paddingLeft: `${depth * 12 + 4}px` }}
          >
            <span aria-hidden="true" className="w-3 shrink-0">{node.kind === 'directory' ? (isOpen ? '▾' : '▸') : ''}</span>
            <span className="truncate">{node.name}</span>
          </button>
          {node.kind === 'directory' && isOpen && children.length > 0 && (
            <TreeBranch entries={children} depth={depth + 1} expanded={expanded} selectedPath={selectedPath} onToggle={onToggle} onSelect={onSelect} />
          )}
        </li>
      );
    })}
  </ul>
);

export const LibraryBrowserView: React.FC<LibraryBrowserViewProps> = ({ store, nodes, writable, onHandoff, onRemove }) => {
  const tree = useMemo(() => buildLibraryTree(nodes), [nodes]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<LibraryNode | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const toggle = (path: string) =>
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const selectedNode = selected ? nodes.find(node => node.path === selected.path) ?? null : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
        {writable ? (
          <LibraryButton variant="primary" onClick={() => setShowAdd(value => !value)}>{showAdd ? 'Close Add Form' : 'Add Artifact…'}</LibraryButton>
        ) : (
          <span>Read-only source. Open a library folder (read-write) to add or remove artifacts.</span>
        )}
        <LibraryButton onClick={() => setExpanded(new Set())}>Collapse All</LibraryButton>
      </div>
      {writable && showAdd && (
        <AddArtifactForm store={store} defaultDirectory={destinationFor(selectedNode)} onAdded={() => setShowAdd(false)} />
      )}
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-h-0 overflow-y-auto rounded-md border border-border-color p-2">
          <TreeBranch entries={tree} depth={0} expanded={expanded} selectedPath={selectedNode?.path ?? null} onToggle={toggle} onSelect={setSelected} />
        </div>
        <ArtifactPreview store={store} node={selectedNode} writable={writable} onHandoff={onHandoff} onRemove={onRemove} />
      </div>
    </div>
  );
};
