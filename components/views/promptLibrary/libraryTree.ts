/**
 * Library tree model.
 *
 * Purpose: turn the flat node list from the index into a folder tree for the Library
 * browser, preserving the walk order (folders first, case-insensitive names).
 *
 * External dependencies: none.
 * Fallback semantics: files whose parent folder is missing from the list are attached to
 * the nearest existing ancestor (the root at worst), so nothing disappears from view.
 * Timeout strategy: not applicable; O(nodes).
 */
import type { LibraryNode } from '../../../services/promptLibrary/types';

export interface LibraryTreeNode {
  node: LibraryNode;
  children: LibraryTreeNode[];
}

/**
 * Builds the tree.
 *
 * @param nodes - Index nodes in walk order.
 * @returns Top-level tree nodes.
 */
export const buildLibraryTree = (nodes: readonly LibraryNode[]): LibraryTreeNode[] => {
  const roots: LibraryTreeNode[] = [];
  const byPath = new Map<string, LibraryTreeNode>();
  for (const node of nodes) {
    const entry: LibraryTreeNode = { node, children: [] };
    byPath.set(node.path, entry);
    let parentPath = node.path.includes('/') ? node.path.slice(0, node.path.lastIndexOf('/')) : '';
    let parent = parentPath ? byPath.get(parentPath) : undefined;
    while (!parent && parentPath.includes('/')) {
      parentPath = parentPath.slice(0, parentPath.lastIndexOf('/'));
      parent = byPath.get(parentPath);
    }
    (parent ? parent.children : roots).push(entry);
  }
  return roots;
};

/**
 * Folder that new artifacts go into for a given selection.
 *
 * @param node - Selected node, if any.
 * @returns The selected folder, the selected file's folder, or `''` when nothing is selected.
 */
export const destinationFor = (node: LibraryNode | null): string => {
  if (!node) return '';
  if (node.kind === 'directory') return node.path;
  return node.path.includes('/') ? node.path.slice(0, node.path.lastIndexOf('/')) : '';
};
