import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import { addNode, detectHeadings, hasHiddenOrigin, headingsToTree, indentNode, moveNode, outdentNode, removeNode, renameNode, setNodePage, sourceOutlineTree, toOutlineItems, validateOutlineTree, type OutlineNode } from './outlineTree';
import { movePages } from './workspace';
import type { Doc, Source, Sources } from './types';

const n = (id: string, pageId: string, children: OutlineNode[] = []): OutlineNode => ({ id, title: id.toUpperCase(), pageId, children });
const ids = (tree: OutlineNode[]): unknown[] => tree.map(x => x.children.length ? [x.id, ids(x.children)] : x.id);

describe('outline tree operations', () => {
  const tree = [n('a', 'p1', [n('a1', 'p1')]), n('b', 'p2'), n('c', 'p3')];
  it('adds, renames, retargets and removes', () => {
    expect(ids(addNode(tree, n('x', 'p1'), 'a'))).toEqual([['a', ['a1']], 'x', 'b', 'c']);
    expect(ids(addNode(tree, n('x', 'p1'), 'a1'))).toEqual([['a', ['a1', 'x']], 'b', 'c']);
    expect(renameNode(tree, 'b', 'New')[1].title).toBe('New');
    expect(setNodePage(tree, 'b', 'p3')[1].pageId).toBe('p3');
    expect(ids(removeNode(tree, 'a'))).toEqual(['b', 'c']);
  });
  it('reorders, indents and outdents without mutating the input', () => {
    const before = JSON.stringify(tree);
    expect(ids(moveNode(tree, 'c', -1))).toEqual([['a', ['a1']], 'c', 'b']);
    expect(moveNode(tree, 'a', -1)).toBe(tree);
    expect(ids(indentNode(tree, 'b'))).toEqual([['a', ['a1', 'b']], 'c']);
    expect(indentNode(tree, 'a')).toBe(tree);
    expect(ids(outdentNode(tree, 'a1'))).toEqual(['a', 'a1', 'b', 'c']);
    expect(outdentNode(tree, 'a')).toBe(tree);
    expect(JSON.stringify(tree)).toBe(before);
  });
  it('validates ids, pages and depth', () => {
    const pages = new Set(['p1', 'p2', 'p3']);
    expect(validateOutlineTree(tree, pages)).toBe(true);
    expect(validateOutlineTree([n('a', 'zz')], pages)).toBe(false);
    expect(validateOutlineTree([n('a', 'p1'), n('a', 'p2')], pages)).toBe(false);
    let deep = n('d0', 'p1'); for (let i = 1; i < 40; i++) deep = n('d' + i, 'p1', [deep]);
    expect(validateOutlineTree([deep], pages)).toBe(false);
  });
  it('maps to the exported pages, promoting children of dropped pages', () => {
    const t = [n('a', 'p1', [n('a1', 'p2')]), n('b', 'p3')];
    expect(toOutlineItems(t, ['p3', 'p2'])).toEqual([{ title: 'A1', pageIndex: 1, children: [] }, { title: 'B', pageIndex: 0, children: [] }]);
  });
});

describe('heading detection', () => {
  const run = (text: string, size: number, y: number, pageId = 'p1') => ({ pageId, text, size, y, x: 10 });
  it('turns larger text into levels and builds the hierarchy', () => {
    const runs = [run('Chapter One', 24, 50), ...Array.from({ length: 6 }, (_, i) => run('Body text line number ' + i, 11, 100 + i * 14)), run('Section 1.1', 16, 200), run('More body text goes here', 11, 230), run('Chapter Two', 24, 50, 'p2'), run('Body body body body', 11, 100, 'p2')];
    const found = detectHeadings(runs);
    expect(found.map(h => [h.title, h.level])).toEqual([['Chapter One', 1], ['Section 1.1', 2], ['Chapter Two', 1]]);
    const tree = headingsToTree(found);
    expect(tree.map(x => x.title)).toEqual(['Chapter One', 'Chapter Two']);
    expect(tree[0].children.map(x => x.title)).toEqual(['Section 1.1']);
  });
  it('finds nothing in uniform text', () => {
    expect(detectHeadings(Array.from({ length: 5 }, (_, i) => run('same size ' + i, 12, i * 20)))).toEqual([]);
  });
});

async function makeSource(id: string, count: number, outline?: Source['outline']): Promise<Source> {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < count; i++) d.addPage([300, 400]).drawText(`${id}${i}`, { x: 20, y: 300, size: 14, font: f });
  return { id, name: `${id}.pdf`, bytes: await d.save(), pdf: null, color: '', pages: Array(count).fill({ view: [0, 0, 300, 400], rotate: 0 }), outline };
}

async function readOutline(bytes: Uint8Array) {
  const d = await PDFDocument.load(bytes);
  const pageRefs = d.getPages().map(p => p.ref);
  const root = d.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const walk = (first: PDFRef | undefined): { title: string; page: number; children: unknown[] }[] => {
    const out: { title: string; page: number; children: unknown[] }[] = [];
    for (let ref = first; ref;) {
      const dict = d.context.lookup(ref, PDFDict);
      const title = (dict.lookup(PDFName.of('Title')) as PDFHexString | PDFString).decodeText();
      const dest = dict.lookup(PDFName.of('Dest'), PDFArray);
      out.push({ title, page: pageRefs.findIndex(r => r === dest.get(0)), children: walk(dict.get(PDFName.of('First')) as PDFRef | undefined) });
      ref = dict.get(PDFName.of('Next')) as PDFRef | undefined;
    }
    return out;
  };
  return root ? walk(root.get(PDFName.of('First')) as PDFRef) : [];
}

describe('outline export', () => {
  const doc = (): Doc => ({ placements: [], pages: [0, 1, 2].map(i => ({ id: 'p' + i, src: 'a', index: i, rot: 0 })) });
  it('writes edited bookmarks and follows reordered pages', async () => {
    const sources: Sources = new Map([['a', await makeSource('a', 3)]]);
    const d = { ...doc(), outline: [n('x', 'p0', [n('y', 'p2')]), n('z', 'p1')] };
    expect(await readOutline(await buildPdf(d, null, sources, { mode: 'vector', sigs: [] }))).toEqual([
      { title: 'X', page: 0, children: [{ title: 'Y', page: 2, children: [] }] }, { title: 'Z', page: 1, children: [] }]);
    const moved = movePages(d, new Set(['p2']), 0); // p2 first
    expect(await readOutline(await buildPdf(moved, null, sources, { mode: 'vector', sigs: [] }))).toEqual([
      { title: 'X', page: 1, children: [{ title: 'Y', page: 0, children: [] }] }, { title: 'Z', page: 2, children: [] }]);
  });
  it('remaps for a split (subset of pages) and drops bookmarks of omitted pages', async () => {
    const sources: Sources = new Map([['a', await makeSource('a', 3)]]);
    const d = { ...doc(), outline: [n('x', 'p0'), n('z', 'p2')] };
    expect(await readOutline(await buildPdf(d, ['p2'], sources, { mode: 'vector', sigs: [] }))).toEqual([{ title: 'Z', page: 0, children: [] }]);
  });
  it('keeps the bookmarks of loaded files, grouped per file when merging', async () => {
    const a = await makeSource('a', 2, [{ title: 'A one', pageIndex: 0, children: [{ title: 'A two', pageIndex: 1, children: [] }] }]);
    const b = await makeSource('b', 2, [{ title: 'B one', pageIndex: 1, children: [] }]);
    const sources: Sources = new Map([['a', a], ['b', b]]);
    const d: Doc = { placements: [], pages: [{ id: 'b0', src: 'b', index: 0, rot: 0 }, { id: 'b1', src: 'b', index: 1, rot: 0 }, { id: 'a0', src: 'a', index: 0, rot: 0 }, { id: 'a1', src: 'a', index: 1, rot: 0 }] };
    expect(sourceOutlineTree(d, sources).map(x => x.title)).toEqual(['b', 'a']);
    expect(await readOutline(await buildPdf(d, null, sources, { mode: 'vector', sigs: [] }))).toEqual([
      { title: 'b', page: 1, children: [{ title: 'B one', page: 1, children: [] }] },
      { title: 'a', page: 2, children: [{ title: 'A one', page: 2, children: [{ title: 'A two', page: 3, children: [] }] }] }]);
    // single file: no wrapper
    const single: Doc = { placements: [], pages: [{ id: 'a0', src: 'a', index: 0, rot: 0 }, { id: 'a1', src: 'a', index: 1, rot: 0 }] };
    expect((await readOutline(await buildPdf(single, null, sources, { mode: 'vector', sigs: [] })))[0].title).toBe('A one');
  });
  it('an explicitly empty outline exports without bookmarks', async () => {
    const a = await makeSource('a', 1, [{ title: 'A one', pageIndex: 0, children: [] }]);
    const out = await buildPdf({ placements: [], pages: [{ id: 'a0', src: 'a', index: 0, rot: 0 }], outline: [] }, null, new Map([['a', a]]), { mode: 'vector', sigs: [] });
    expect(await readOutline(out)).toEqual([]);
  });
  it('does not carry bookmarks of sources with hidden content', async () => {
    const a = await makeSource('a', 1, [{ title: 'Secret', pageIndex: 0, children: [] }]);
    const out = await buildPdf({ placements: [], pages: [{ id: 'a0', src: 'a', index: 0, rot: 0 }], sensitiveSources: ['a'] }, null, new Map([['a', a]]), { mode: 'vector', sigs: [], rasterizer: async () => ({ bytes: Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0)), format: 'png' }) });
    expect(await readOutline(out)).toEqual([]);
  });
  it('drops edited bookmarks whose titles came from a source redacted later', async () => {
    const png = async () => ({ bytes: Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0)), format: 'png' as const });
    const a = await makeSource('a', 1, [{ title: 'Secret bookmark', pageIndex: 0, children: [] }]);
    const b = await makeSource('b', 1);
    const pages: Doc['pages'] = [{ id: 'a0', src: 'a', index: 0, rot: 0 }, { id: 'b0', src: 'b', index: 0, rot: 0 }];
    const fromFiles = sourceOutlineTree({ pages }, new Map([['a', a], ['b', b]]));
    expect(fromFiles[0].from).toBe('a');
    const headings = headingsToTree([{ title: 'Secret heading', pageId: 'a0', level: 1 }, { title: 'Public', pageId: 'b0', level: 1 }], id => pages.find(p => p.id === id)?.src ?? undefined);
    // Sessions saved before `from` existed only identify file bookmarks by id.
    const legacy: OutlineNode = { id: 'src:a:r.0', title: 'Legacy secret', pageId: 'a0', children: [] };
    const outline = [...fromFiles, ...headings, legacy, { id: 'own', title: 'Typed by me', pageId: 'a0', children: [] }];
    const d: Doc = { placements: [], pages, outline, sensitiveSources: ['a'] };
    expect(hasHiddenOrigin(outline, new Set(['a']))).toBe(true);
    const out = await buildPdf(d, null, new Map([['a', a], ['b', b]]), { mode: 'vector', sigs: [], rasterizer: png });
    expect((await readOutline(out)).map(x => x.title)).toEqual(['Public', 'Typed by me']);
  });
});
