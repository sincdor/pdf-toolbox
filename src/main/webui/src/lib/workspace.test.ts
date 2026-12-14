import { describe, expect, it } from 'vitest';
import { historyReducer, type HistoryState } from './history';
import type { Doc, PageRef, Placement, Source, Sources } from './types';
import { deletePages, duplicatePages, interleave, movePages, repeatPlacement, reversePages, rotatePages, setFormValue } from './workspace';

const sources: Sources = new Map([
  ['s', { id: 's', name: 'a.pdf', bytes: new Uint8Array(), pdf: null, color: '', pages: Array(6).fill({ view: [0, 0, 600, 800], rotate: 0 }) } as Source],
]);
const pages = (n: number): PageRef[] => Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), src: 's', index: i, rot: 0 }));
const ids = (d: Doc) => d.pages.map((p) => p.id).join(' ');
const pl = (o: Partial<Placement>): Placement => ({
  id: 'x', pageId: 'p1', sigId: 'g', x: 100, y: 700, w: 60, h: 20, color: 'blue', pressure: 50, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0, ...o,
});

describe('operações de páginas', () => {
  const doc: Doc = { pages: pages(5), placements: [] };

  it('move uma seleção para antes/depois de outra página', () => {
    expect(ids(movePages(doc, new Set(['p4', 'p5']), 1))).toBe('p1 p4 p5 p2 p3');
    expect(ids(movePages(doc, new Set(['p1', 'p3']), 5))).toBe('p2 p4 p5 p1 p3');
    expect(ids(movePages(doc, new Set(['p2']), 4))).toBe('p1 p3 p4 p2 p5');
    expect(movePages(doc, new Set(['p2']), 1)).toBe(doc); // sem alteração
  });

  it('apaga páginas e as assinaturas nelas', () => {
    const d = deletePages({ ...doc, placements: [pl({ pageId: 'p2' }), pl({ id: 'y', pageId: 'p3' })] }, new Set(['p2']));
    expect(ids(d)).toBe('p1 p3 p4 p5');
    expect(d.placements.map((p) => p.id)).toEqual(['y']);
  });

  it('duplica a seguir ao original, com novas ids', () => {
    const d = duplicatePages({ ...doc, placements: [pl({ pageId: 'p2' })] }, new Set(['p2']));
    expect(d.pages).toHaveLength(6);
    expect(d.pages[2]).toMatchObject({ src: 's', index: 1 });
    expect(d.pages[2].id).not.toBe('p2');
    expect(d.placements.filter((p) => p.pageId === d.pages[2].id)).toHaveLength(1);
  });

  it('inverte a seleção nas suas posições, ou tudo', () => {
    expect(ids(reversePages(doc, new Set(['p1', 'p3', 'p5'])))).toBe('p5 p2 p3 p4 p1');
    expect(ids(reversePages(doc))).toBe('p5 p4 p3 p2 p1');
  });

  it('intercala frentes e versos (versos em ordem inversa)', () => {
    const d: Doc = { pages: pages(6), placements: [] }; // frentes p1-p3, versos p4-p6 digitalizados ao contrário
    expect(ids(interleave(d, true))).toBe('p1 p6 p2 p5 p3 p4');
    expect(ids(interleave(d, false))).toBe('p1 p4 p2 p5 p3 p6');
    expect(ids(interleave(doc, false))).toBe('p1 p4 p2 p5 p3');
  });

  it('roda páginas e as assinaturas acompanham', () => {
    const d = rotatePages({ ...doc, placements: [pl({ pageId: 'p1' })] }, new Set(['p1']), 90, sources);
    expect(d.pages[0].rot).toBe(90);
    expect(d.placements[0].rot).toBe(90);
    expect(rotatePages(d, new Set(['p1']), -90, sources).pages[0].rot).toBe(0);
  });

  it('rubrica todas as páginas na mesma posição relativa, sem repetir', () => {
    const d = repeatPlacement({ ...doc, placements: [pl({ pageId: 'p1' })] }, 'x', sources);
    expect(d.placements).toHaveLength(5);
    expect(new Set(d.placements.map((p) => p.pageId)).size).toBe(5);
    expect(d.placements.every((p) => Math.abs(p.x - 100) < 1e-9 && Math.abs(p.y - 700) < 1e-9)).toBe(true);
    expect(new Set(d.placements.map((p) => p.seed)).size).toBeGreaterThan(1);
    expect(repeatPlacement(d, 'x', sources)).toBe(d);
  });
});

describe('histórico', () => {
  const d0: Doc = { pages: pages(2), placements: [] };
  const s0: HistoryState = { past: [], present: d0, future: [], key: null };

  it('desfaz e refaz', () => {
    const s1 = historyReducer(s0, { type: 'commit', fn: (d) => reversePages(d) });
    expect(ids(s1.present)).toBe('p2 p1');
    const s2 = historyReducer(s1, { type: 'undo' });
    expect(s2.present).toBe(d0);
    expect(ids(historyReducer(s2, { type: 'redo' }).present)).toBe('p2 p1');
  });

  it('agrupa alterações contínuas com a mesma chave', () => {
    let s = historyReducer(s0, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 1000 });
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 1400 });
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 1900 });
    expect(s.past).toHaveLength(1);
    expect(historyReducer(s, { type: 'undo' }).present).toBe(d0);
  });

  it('a mesma chave passado mais de 1 s cria uma entrada nova', () => {
    let s = historyReducer(s0, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 1000 });
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 2500 });
    expect(s.past).toHaveLength(2);
    expect(historyReducer(s, { type: 'undo' }).present).toBe(s.past[1]);
  });

  it('uma rajada contínua continua a agrupar-se (a janela conta desde a última alteração)', () => {
    let s = s0;
    for (let t = 1000; t <= 3000; t += 600) s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: t });
    expect(s.past).toHaveLength(1);
  });

  it('sem hora não agrupa; chaves diferentes não agrupam', () => {
    let s = historyReducer(s0, { type: 'commit', fn: (d) => reversePages(d), key: 'k' });
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k' });
    expect(s.past).toHaveLength(2);
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'j', now: 5 });
    s = historyReducer(s, { type: 'commit', fn: (d) => reversePages(d), key: 'k', now: 6 });
    expect(s.past).toHaveLength(4);
  });

  it('ignora commits que não alteram nada', () => {
    expect(historyReducer(s0, { type: 'commit', fn: (d) => d })).toBe(s0);
  });
});

describe('valores de formulário', () => {
  const base: Doc = { pages: [{ id: 'a', src: 's', index: 0, rot: 0 }], placements: [] };
  it('setFormValue é compatível com documentos sem formValues e funde por chave no histórico', () => {
    const d1 = setFormValue(base, 's', 'nome', 'A');
    expect(d1.formValues).toEqual({ s: { nome: 'A' } });
    expect(setFormValue(d1, 's', 'nome', 'A')).toBe(d1);
    let st = historyReducer({ past: [], present: base, future: [], key: null }, { type: 'commit', fn: (d) => setFormValue(d, 's', 'nome', 'A'), key: 'form:s:nome', now: 100 });
    st = historyReducer(st, { type: 'commit', fn: (d) => setFormValue(d, 's', 'nome', 'Ab'), key: 'form:s:nome', now: 300 });
    expect(st.past).toHaveLength(1);
    expect(historyReducer(st, { type: 'undo' }).present).toBe(base);
  });
  it('apagar, duplicar e rodar mantêm os valores', () => {
    const d = setFormValue(base, 's', 'x', true);
    expect(duplicatePages(d, new Set(['a'])).formValues).toEqual(d.formValues);
    expect(deletePages(d, new Set(['a'])).formValues).toEqual(d.formValues);
    expect(rotatePages(d, new Set(['a']), 90, sources).formValues).toEqual(d.formValues);
  });
});

describe('deleting pages referenced by edited bookmarks', () => {
  it('removes their bookmarks and promotes the children so backups stay valid', async () => {
    const { validateOutlineTree } = await import('./outlineTree');
    const pages: PageRef[] = ['a', 'b', 'c'].map(id => ({ id, src: null, w: 100, h: 100, rot: 0 }));
    const d: Doc = { pages, placements: [], outline: [{ id: 'n1', title: 'One', pageId: 'b', children: [{ id: 'n2', title: 'Two', pageId: 'c', children: [] }] }, { id: 'n3', title: 'Three', pageId: 'a', children: [] }] };
    const next = deletePages(d, new Set(['b']));
    expect(next.outline).toEqual([{ id: 'n2', title: 'Two', pageId: 'c', children: [] }, { id: 'n3', title: 'Three', pageId: 'a', children: [] }]);
    expect(validateOutlineTree(next.outline!, new Set(next.pages.map(p => p.id)))).toBe(true);
    expect('outline' in deletePages({ pages, placements: [] }, new Set(['b']))).toBe(false);
  });
});
