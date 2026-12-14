import type { OutlineItem } from './outlines';
import type { Doc, PageRef, Sources } from './types';

/** An editable bookmark. It points at a workspace page id, so page moves, merges and splits remap it automatically. */
export interface OutlineNode { id: string; title: string; pageId: string; children: OutlineNode[]; /** Source whose text produced the title (bookmarks and detected headings). */ from?: string }
/** A bookmark read from a loaded PDF: the page index is in that source file. */
export interface SourceOutlineItem { title: string; pageIndex: number; children: SourceOutlineItem[] }

export const MAX_OUTLINE_NODES = 5000;
export const MAX_OUTLINE_DEPTH = 32;

export function validateOutlineTree(nodes: OutlineNode[], pageIds: ReadonlySet<string>): boolean {
  let count = 0;
  const ids = new Set<string>();
  const visit = (list: OutlineNode[], depth: number): boolean => {
    if (!Array.isArray(list) || depth > MAX_OUTLINE_DEPTH) return false;
    for (const n of list) {
      if (!n || typeof n.id !== 'string' || !n.id || ids.has(n.id) || ++count > MAX_OUTLINE_NODES || typeof n.title !== 'string' || n.title.length > 1000 || typeof n.pageId !== 'string' || !pageIds.has(n.pageId) || (n.from !== undefined && (typeof n.from !== 'string' || !n.from))) return false;
      ids.add(n.id);
      if (!visit(n.children, depth + 1)) return false;
    }
    return true;
  };
  return visit(nodes, 0);
}

export const outlineId = () => 'o' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function flattenOutline(nodes: OutlineNode[], depth = 0): { node: OutlineNode; depth: number }[] {
  return nodes.flatMap(n => [{ node: n, depth }, ...flattenOutline(n.children, depth + 1)]);
}

const mapNodes = (nodes: OutlineNode[], f: (n: OutlineNode) => OutlineNode | null): OutlineNode[] =>
  nodes.flatMap(n => { const r = f(n); return r ? [{ ...r, children: mapNodes(r.children, f) }] : []; });

export const renameNode = (tree: OutlineNode[], id: string, title: string) => mapNodes(tree, n => n.id === id ? { ...n, title } : n);
export const setNodePage = (tree: OutlineNode[], id: string, pageId: string) => mapNodes(tree, n => n.id === id ? { ...n, pageId } : n);
export const removeNode = (tree: OutlineNode[], id: string) => mapNodes(tree, n => n.id === id ? null : n);

interface Loc { list: OutlineNode[]; index: number; parent: Loc | null }
function locate(list: OutlineNode[], id: string, parent: Loc | null = null): Loc | null {
  for (let i = 0; i < list.length; i++) {
    const loc: Loc = { list, index: i, parent };
    if (list[i].id === id) return loc;
    const inner = locate(list[i].children, id, loc);
    if (inner) return inner;
  }
  return null;
}
const clone = (nodes: OutlineNode[]): OutlineNode[] => nodes.map(n => ({ ...n, children: clone(n.children) }));

/** Adds a node after `afterId` (same level), or at the end of the root when absent. */
export function addNode(tree: OutlineNode[], node: OutlineNode, afterId?: string): OutlineNode[] {
  const next = clone(tree);
  const loc = afterId ? locate(next, afterId) : null;
  if (loc) loc.list.splice(loc.index + 1, 0, node); else next.push(node);
  return next;
}

/** Moves a node up (-1) or down (1) among its siblings. */
export function moveNode(tree: OutlineNode[], id: string, dir: -1 | 1): OutlineNode[] {
  const next = clone(tree);
  const loc = locate(next, id);
  if (!loc) return tree;
  const to = loc.index + dir;
  if (to < 0 || to >= loc.list.length) return tree;
  [loc.list[loc.index], loc.list[to]] = [loc.list[to], loc.list[loc.index]];
  return next;
}

/** Makes the node the last child of its previous sibling. */
export function indentNode(tree: OutlineNode[], id: string): OutlineNode[] {
  const next = clone(tree);
  const loc = locate(next, id);
  if (!loc || loc.index === 0) return tree;
  let depth = 0; for (let p = loc.parent; p; p = p.parent) depth++;
  const [node] = loc.list.splice(loc.index, 1);
  const prev = loc.list[loc.index - 1];
  const subtreeDepth = (n: OutlineNode): number => 1 + Math.max(0, ...n.children.map(subtreeDepth));
  if (depth + 1 + subtreeDepth(node) > MAX_OUTLINE_DEPTH) return tree;
  prev.children.push(node);
  return next;
}

/** Makes the node the next sibling of its parent. */
export function outdentNode(tree: OutlineNode[], id: string): OutlineNode[] {
  const next = clone(tree);
  const loc = locate(next, id);
  if (!loc || !loc.parent) return tree;
  const [node] = loc.list.splice(loc.index, 1);
  loc.parent.list.splice(loc.parent.index + 1, 0, node);
  return next;
}

/** Source whose text produced a bookmark title; older sessions only encode it in the ids of file bookmarks. */
export function nodeOrigin(n: OutlineNode): string | undefined {
  return n.from ?? (n.id.startsWith('src:') ? n.id.slice(4).split(':')[0] || undefined : undefined);
}

/** Bookmarks whose titles were taken from text of one of `hidden` (redacted) sources. */
export function hasHiddenOrigin(tree: OutlineNode[], hidden: ReadonlySet<string>): boolean {
  return flattenOutline(tree).some(({ node }) => { const origin = nodeOrigin(node); return origin !== undefined && hidden.has(origin); });
}

/**
 * Converts the tree to destinations in the exported page list. Bookmarks whose page is not exported, or whose title
 * came from the text of a redacted source (`hiddenSources`), are dropped and their children promoted.
 */
export function toOutlineItems(tree: OutlineNode[], exportedPageIds: string[], hiddenSources: ReadonlySet<string> = new Set()): OutlineItem[] {
  const first = new Map<string, number>();
  exportedPageIds.forEach((id, i) => { if (!first.has(id)) first.set(id, i); });
  const convert = (nodes: OutlineNode[]): OutlineItem[] => nodes.flatMap(n => {
    const children = convert(n.children);
    const pageIndex = first.get(n.pageId);
    const origin = nodeOrigin(n);
    return pageIndex === undefined || !n.title.trim() || (origin !== undefined && hiddenSources.has(origin)) ? children : [{ title: n.title.trim(), pageIndex, children }];
  });
  return convert(tree);
}

/** Bookmarks of loaded PDFs mapped onto the workspace pages. Several files with bookmarks are grouped under one entry per file. */
export function sourceOutlineTree(doc: Pick<Doc, 'pages' | 'sensitiveSources'>, sources: Sources): OutlineNode[] {
  const firstPage = (srcId: string, index: number) => doc.pages.find(p => p.src === srcId && p.index === index)?.id;
  const convert = (srcId: string, items: SourceOutlineItem[], path: string): OutlineNode[] => items.flatMap((it, i) => {
    const children = convert(srcId, it.children, `${path}.${i}`);
    const pageId = firstPage(srcId, it.pageIndex);
    return pageId ? [{ id: `src:${srcId}:${path}.${i}`, title: it.title, pageId, children, from: srcId }] : children;
  });
  const used: string[] = [];
  for (const p of doc.pages) if (p.src && !used.includes(p.src)) used.push(p.src);
  const groups = used.flatMap(id => {
    const s = sources.get(id);
    if (!s?.outline?.length || doc.sensitiveSources?.includes(id)) return [];
    const nodes = convert(id, s.outline, 'r');
    return nodes.length ? [{ id, name: s.name, nodes }] : [];
  });
  if (groups.length <= 1) return groups.flatMap(g => g.nodes);
  return groups.map(g => ({ id: `src:${g.id}`, title: g.name.replace(/\.pdf$/i, ''), pageId: g.nodes[0].pageId, children: g.nodes, from: g.id }));
}

export const effectiveOutline = (doc: Doc, sources: Sources): OutlineNode[] => doc.outline ?? sourceOutlineTree(doc, sources);

/** A text run of one page for heading detection. `size` is the font height in points, `y` grows downwards. */
export interface TextRun { pageId: string; text: string; size: number; y: number; x: number }

/** Lines set larger than the body text become bookmarks; up to three distinct larger sizes give levels 1-3. */
export function detectHeadings(runs: TextRun[]): { title: string; pageId: string; level: number }[] {
  const lines: { pageId: string; text: string; size: number; y: number; order: number }[] = [];
  runs.forEach((r, order) => {
    if (!r.text.trim() || !(r.size > 0)) return;
    const last = lines.at(-1);
    if (last && last.pageId === r.pageId && Math.abs(last.y - r.y) < 2 && Math.abs(last.size - r.size) < 0.6) last.text += (last.text.endsWith(' ') || r.text.startsWith(' ') ? '' : ' ') + r.text;
    else lines.push({ pageId: r.pageId, text: r.text, size: r.size, y: r.y, order });
  });
  if (!lines.length) return [];
  const weight = new Map<number, number>();
  for (const l of lines) { const k = Math.round(l.size * 2) / 2; weight.set(k, (weight.get(k) ?? 0) + l.text.length); }
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const sizes = [...new Set(lines.map(l => Math.round(l.size * 2) / 2))].filter(s => s >= body * 1.15).sort((a, b) => b - a).slice(0, 3);
  return lines.flatMap(l => {
    const level = sizes.indexOf(Math.round(l.size * 2) / 2);
    const title = l.text.replace(/\s+/g, ' ').trim();
    return level < 0 || title.length < 2 || title.length > 200 ? [] : [{ title, pageId: l.pageId, level: level + 1 }];
  });
}

/** Builds a nested tree from a flat list of headings with levels. A level jump attaches to the nearest shallower heading. */
export function headingsToTree(headings: { title: string; pageId: string; level: number }[], origin: (pageId: string) => string | undefined = () => undefined): OutlineNode[] {
  const root: OutlineNode[] = [];
  const stack: { level: number; node: OutlineNode }[] = [];
  for (const h of headings) {
    const from = origin(h.pageId);
    const node: OutlineNode = { id: outlineId(), title: h.title, pageId: h.pageId, children: [], ...(from ? { from } : {}) };
    while (stack.length && stack.at(-1)!.level >= h.level) stack.pop();
    (stack.at(-1)?.node.children ?? root).push(node);
    stack.push({ level: h.level, node });
  }
  return root;
}

export function pageIdsOf(pages: PageRef[]): Set<string> { return new Set(pages.map(p => p.id)); }
