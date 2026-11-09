/**
 * The file tree of the Notes page, built from the vault listing.
 */
import { basename, dirname, isInside, isMarkdown, pathKey } from './paths';
import { nameKey } from './text';

export interface VaultEntry {
  path: string;
  size: number;
  mtime: number;
  dir: boolean;
}

export interface TreeNode {
  kind: 'folder' | 'note';
  name: string;
  path: string;
  mtime: number;
  /** Outside the app folder: shown, but read-only. */
  readOnly: boolean;
  children: TreeNode[];
}

export const TREE_SORTS = ['name', 'modified', 'created'] as const;
export type TreeSort = (typeof TREE_SORTS)[number];

export interface TreeOptions {
  /** Folder shown as the root ("" = the whole vault). */
  root: string;
  appFolder: string;
  sort: TreeSort;
  /** ISO creation times by path, for the `created` sort. */
  createdAt?: ReadonlyMap<string, string>;
}

function compareNames(a: string, b: string): number {
  return nameKey(a).localeCompare(nameKey(b), 'ru', { numeric: true });
}

/** Folders first, then notes; the notes sorted as asked. */
export function buildFileTree(entries: readonly VaultEntry[], options: TreeOptions): TreeNode[] {
  const rootKey = pathKey(options.root);
  const folders = new Map<string, TreeNode>();
  const rootNodes: TreeNode[] = [];

  const readOnly = (path: string): boolean =>
    options.appFolder !== '' && !isInside(path, options.appFolder);

  const folderNode = (path: string, mtime = 0): TreeNode => {
    const key = pathKey(path);
    let node = folders.get(key);
    if (!node) {
      node = {
        kind: 'folder',
        name: basename(path),
        path,
        mtime,
        readOnly: readOnly(path),
        children: [],
      };
      folders.set(key, node);
      attach(node, dirname(path));
    }
    return node;
  };

  const attach = (node: TreeNode, parentPath: string): void => {
    if (pathKey(parentPath) === rootKey || parentPath === '') {
      rootNodes.push(node);
      return;
    }
    folderNode(parentPath).children.push(node);
  };

  const inRoot = (path: string): boolean =>
    isInside(path, options.root) && pathKey(path) !== rootKey;

  for (const entry of entries) {
    if (!inRoot(entry.path)) continue;
    if (entry.dir) {
      const node = folderNode(entry.path, entry.mtime);
      node.mtime = entry.mtime;
    }
  }
  for (const entry of entries) {
    if (entry.dir || !isMarkdown(entry.path) || !inRoot(entry.path)) continue;
    const note: TreeNode = {
      kind: 'note',
      name: basename(entry.path),
      path: entry.path,
      mtime: entry.mtime,
      readOnly: readOnly(entry.path),
      children: [],
    };
    attach(note, dirname(entry.path));
  }

  const created = (node: TreeNode): number => {
    const iso = options.createdAt?.get(node.path);
    return iso ? Date.parse(iso) : node.mtime;
  };
  const sortNodes = (nodes: TreeNode[]): void => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (a.kind === 'folder' || options.sort === 'name') return compareNames(a.name, b.name);
      if (options.sort === 'modified') return b.mtime - a.mtime || compareNames(a.name, b.name);
      return created(b) - created(a) || compareNames(a.name, b.name);
    });
    for (const node of nodes) if (node.kind === 'folder') sortNodes(node.children);
  };
  sortNodes(rootNodes);
  return rootNodes;
}

/** Folder paths from the root down to the one containing `path` (to expand the tree to a note). */
export function ancestorFolders(path: string): string[] {
  const parts = dirname(path).split('/').filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}
