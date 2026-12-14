import { PDFDict, PDFDocument, PDFName, type PDFPage } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import { clearIdentifyingMetadata, exportRasterPageIds, hasRedaction, overlayScale, pageUserUnit, rasterPageSize, rasterPageIds, redactedPageIds } from './redact';
import { addPlacement, deletePages, duplicatePages, repeatPlacement, rotatePages } from './workspace';
import type { Doc, PageRef, Placement, Source, Sources } from './types';
import { decodePDFRawStream, PDFRawStream, PDFStream } from 'pdf-lib';
import { StandardFonts } from 'pdf-lib';

const pages: PageRef[] = [0, 1, 2].map((i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 }));
const box = (o: Partial<Placement>): Placement => ({
  id: 'x', pageId: 'p0', kind: 'redact', sigId: '', x: 100, y: 200, w: 120, h: 30, color: 'blue', pressure: 0, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0, ...o,
});

async function source(): Promise<Source> {
  const d = await PDFDocument.create();
  d.setTitle('Segredo'); d.setAuthor('Ana'); d.setSubject('IBAN'); d.setKeywords(['nif']); d.setCreator('Word');
  const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) d.addPage([600, 800]).drawText(`Pagina${i}`, { x: 50, y: 700, size: 20, font: f });
  return { id: 'a', name: 'a.pdf', bytes: await d.save(), pdf: null, color: '', pages: Array(3).fill({ view: [0, 0, 600, 800], rotate: 0 }) };
}

const dec = new TextDecoder('latin1');

/** Todas as streams do PDF decodificadas como texto (latin1). */
function streams(d: PDFDocument): string[] {
  const out: string[] = [];
  for (const [, obj] of d.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      try { out.push(dec.decode(decodePDFRawStream(obj).decode())); } catch { /* imagem */ }
    } else if (obj instanceof PDFStream) out.push(dec.decode(obj.getContents()));
  }
  return out;
}

const fontCount = (p: PDFPage) => (p.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict)?.keys().length ?? 0);

// PNG 1x1 válido
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('páginas a rasterizar', () => {
  it('identifies a redaction on the first page so the Home preview can be hidden', () => {
    const doc: Doc = { pages, placements: [box({ pageId: 'p0' })] };
    expect(redactedPageIds(doc, [pages[0]]).has(pages[0].id)).toBe(true);
    expect(redactedPageIds({ ...doc, placements: [box({ pageId: 'p1' })] }, [pages[0]]).has(pages[0].id)).toBe(false);
  });

  it('só as que têm ocultações no modo normal; todas no digitalizado', () => {
    const doc: Doc = { pages, placements: [box({ pageId: 'p1' }), box({ id: 'w', pageId: 'p2', kind: 'whiteout' })] };
    expect([...redactedPageIds(doc, pages)]).toEqual(['p1']);
    // todas as páginas da origem com ocultações saem como imagem, mesmo numa exportação parcial
    expect([...rasterPageIds(doc, pages, 'vector')]).toEqual(['p0', 'p1', 'p2']);
    expect([...rasterPageIds(doc, [pages[0]], 'vector')]).toEqual(['p0']);
    const other: PageRef = { id: 'q0', src: 'b', index: 0, rot: 0 };
    const blank: PageRef = { id: 'bl', src: null, w: 10, h: 10, rot: 0 };
    const mixed: Doc = { pages: [...pages, other, blank], placements: [box({ pageId: 'p1' })] };
    expect([...rasterPageIds(mixed, mixed.pages, 'vector')].sort()).toEqual(['p0', 'p1', 'p2']);
    expect(rasterPageIds(doc, pages, 'scan').size).toBe(3);
    expect(redactedPageIds(doc, pages.slice(2)).size).toBe(0);
  });

  it('rasteriza apenas as páginas das origens encriptadas e respeita a seleção', async () => {
    const encrypted = { ...(await source()), encrypted: true };
    const other: PageRef = { id: 'q', src: 'b', index: 0, rot: 0 };
    const blank: PageRef = { id: 'blank', src: null, w: 10, h: 10, rot: 0 };
    const doc: Doc = { pages: [...pages, other, blank], placements: [] };
    const sources: Sources = new Map([['a', encrypted], ['b', await source()]]);
    expect([...exportRasterPageIds(doc, [pages[1], other, blank], sources)]).toEqual(['p1']);
    const bytes = await buildPdf(doc, ['p1', 'q'], sources, { mode: 'vector', sigs: [], rasterizer: async () => ({ bytes: PNG, format: 'png' }) });
    const out = await PDFDocument.load(bytes);
    expect(out.isEncrypted).toBe(false);
    expect(out.getPageCount()).toBe(2);
    expect(streams(out).filter((c) => /Tj/.test(c))).toHaveLength(1);
  });

  it('escala das sobreposições segue o canvas real (/UserUnit)', () => {
    expect(overlayScale(2000, 600)).toBeCloseTo(3.333, 3);
    expect(overlayScale(1200 * 2, 600)).toBe(4); // UserUnit 2: o pdf.js devolve o dobro dos píxeis
    expect(overlayScale(0, 600)).toBe(1);
    expect(overlayScale(100, 0)).toBe(1);
  });
});

describe('buildPdf com corretor e ocultação', () => {
  it('o corretor mantém a página vetorial e desenha um retângulo branco', async () => {
    const sources: Sources = new Map([['a', await source()]]);
    const doc: Doc = { pages, placements: [box({ kind: 'whiteout', pageId: 'p1' })] };
    const bytes = await buildPdf(doc, null, sources, { mode: 'vector', sigs: [], rasterizer: async () => { throw new Error('não devia rasterizar'); } });
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    const all = streams(out);
    expect(all.filter((c) => /Tj/.test(c))).toHaveLength(3); // texto de todas as páginas continua
    const wp = all.find((c) => /1 1 1 rg/.test(c) && /\bh\nf\b/.test(c))!;
    expect(wp).toBeTruthy();
    expect(wp).toContain('1 0 0 1 100 570 cm'); // x=100, y=800-200-30
  });

  it('a página ocultada vira uma só imagem; páginas de outras origens são copiadas; metadados limpos', async () => {
    const b = { ...(await source()), id: 'b' };
    const distinct = await PDFDocument.load(b.bytes); distinct.setTitle('different source'); b.bytes = await distinct.save();
    const sources: Sources = new Map([['a', await source()], ['b', b]]);
    const bp: PageRef[] = [0, 1, 2].map((i) => ({ id: 'b' + i, src: 'b', index: i, rot: 0 }));
    const doc: Doc = { pages: [pages[0], ...bp.slice(0, 1), pages[1], ...bp.slice(1, 2)], placements: [box({ pageId: 'p1' })] };
    const calls: [string, number, number][] = [];
    const bytes = await buildPdf(doc, null, sources, {
      mode: 'vector', sigs: [],
      rasterizer: async (p, i, n) => { calls.push([p.id, i, n]); return { bytes: PNG, format: 'png' }; },
    });
    expect(calls).toEqual([['p0', 0, 4], ['p1', 2, 4]]);
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(out.getPageCount()).toBe(4);
    const [, p0, p1, p2] = out.getPages();
    expect(fontCount(out.getPage(0))).toBe(0);
    const res = p1.node.Resources()!;
    expect(fontCount(p1)).toBe(0);
    const xo = res.lookup(PDFName.of('XObject')) as unknown as { keys(): PDFName[] };
    expect(xo.keys()).toHaveLength(1);
    expect(p1.getSize()).toEqual({ width: 600, height: 800 });
    // texto só nas páginas vetoriais: nenhuma stream do ficheiro contém o texto da página 1
    const text = streams(out).filter((c) => /Tj/.test(c));
    expect(text).toHaveLength(2);
    expect(fontCount(p0)).toBe(1);
    expect(fontCount(p2)).toBe(1);
    expect(out.getTitle()).toBeUndefined();
    expect(out.getAuthor()).toBeUndefined();
    expect(out.getSubject()).toBeUndefined();
    expect(out.getKeywords()).toBeUndefined();
    expect(out.getCreator()).toBeUndefined();
  });

  it('modo digitalizado: todas as páginas passam pelo rasterizador e os metadados são limpos', async () => {
    const sources: Sources = new Map([['a', await source()]]);
    const doc: Doc = { pages, placements: [box({ pageId: 'p0' })] };
    const bytes = await buildPdf(doc, ['p0', 'p1'], sources, { mode: 'scan', sigs: [], rasterizer: async () => ({ bytes: PNG, format: 'png' }) });
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(out.getPageCount()).toBe(2);
    expect(streams(out).some((c) => /Tj/.test(c))).toBe(false);
    expect(out.getCreator()).toBeUndefined();
  });

  it('exportação parcial só das páginas sem ocultação de uma origem ocultada continua rasterizada', async () => {
    const sources: Sources = new Map([['a', await source()]]);
    const doc: Doc = { pages, placements: [box({ pageId: 'p1' })] };
    let n = 0;
    const bytes = await buildPdf(doc, ['p0', 'p2'], sources, { mode: 'vector', sigs: [], rasterizer: async () => { n++; return { bytes: PNG, format: 'png' }; } });
    expect(n).toBe(2);
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(out.getPageCount()).toBe(2);
    expect(streams(out).some((c) => /Tj/.test(c))).toBe(false);
  });

  it('clearIdentifyingMetadata apaga os campos', async () => {
    const d = await PDFDocument.create();
    d.setTitle('t'); d.setAuthor('a');
    clearIdentifyingMetadata(d);
    expect(d.getTitle()).toBeUndefined();
  });
});

/** Fontes com conteúdo secreto que o pdf-lib arrastaria ao copiar: ligação interna e recursos partilhados. */
async function leakySource(kind: 'link' | 'shared'): Promise<Source> {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p1 = d.addPage([600, 800]);
  p1.drawText('visible', { x: 50, y: 700, size: 20, font: f });
  const p2 = d.addPage([600, 800]);
  p2.drawText('SECRET_IBAN', { x: 50, y: 700, size: 20, font: f });
  if (kind === 'link') {
    const annot = d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100], Border: [0, 0, 0], Dest: [p2.ref, 'Fit'] }));
    p1.node.set(PDFName.of('Annots'), d.context.obj([annot]));
  } else {
    const form = d.context.stream('BT /F1 12 Tf (SECRET_SHARED_XOBJECT) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] });
    const res = d.context.register(d.context.obj({ XObject: { Fm: d.context.register(form) } }));
    p1.node.set(PDFName.of('Resources'), res);
    p2.node.set(PDFName.of('Resources'), res);
    p2.node.set(PDFName.of('Contents'), d.context.register(d.context.stream('/Fm Do')));
  }
  return { id: 'a', name: 'a.pdf', bytes: await d.save(), pdf: null, color: '', pages: Array(2).fill({ view: [0, 0, 600, 800], rotate: 0 }) };
}

const HEX_SECRET = '534543524554';
function leaks(bytes: Uint8Array): boolean {
  const raw = dec.decode(bytes);
  return raw.includes('SECRET') || raw.includes(HEX_SECRET);
}
async function expectClean(bytes: Uint8Array) {
  const out = await PDFDocument.load(bytes, { updateMetadata: false });
  expect(leaks(bytes)).toBe(false);
  for (const c of streams(out)) { expect(c).not.toMatch(/SECRET|Tj/); expect(c.includes(HEX_SECRET)).toBe(false); }
  for (const [, obj] of out.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFDict ? obj : obj instanceof PDFRawStream || obj instanceof PDFStream ? obj.dict : null;
    expect(dict?.get(PDFName.of('Subtype'))?.toString()).not.toBe('/Form');
    expect(dict?.get(PDFName.of('Type'))?.toString()).not.toBe('/Font');
    expect(dict?.get(PDFName.of('Subtype'))?.toString()).not.toBe('/Link');
  }
  for (const pg of out.getPages()) expect(pg.node.Annots()?.size() ?? 0).toBe(0);
}

describe('fugas de conteúdo ocultado (ligações e recursos partilhados)', () => {
  const rasterizer = async () => ({ bytes: PNG, format: 'png' as const });
  const pgs: PageRef[] = [0, 1].map((i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 }));

  for (const kind of ['link', 'shared'] as const) {
    it(`${kind}: sem ocultação o pdf-lib arrasta o segredo (controlo); com ocultação não sobra nada`, async () => {
      const sources: Sources = new Map([['a', await leakySource(kind)]]);
      const control = await buildPdf({ pages: pgs, placements: [] }, ['p0'], sources, { mode: 'vector', sigs: [] });
      const ctl = await PDFDocument.load(control, { updateMetadata: false });
      // recursos partilhados vazam sem ocultação (daí a rasterização); as ligações já são limpas por stripLinksToOtherPages
      expect(streams(ctl).some((c) => /SECRET/.test(c) || c.includes(HEX_SECRET))).toBe(kind === 'shared');

      const doc: Doc = { pages: pgs, placements: [box({ pageId: 'p1' })] };
      await expectClean(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [], rasterizer }));
      // exportar só a página sem ocultação (seleção/divisão) também fica limpo
      const only = await buildPdf(doc, ['p0'], sources, { mode: 'vector', sigs: [], rasterizer });
      await expectClean(only);
      expect((await PDFDocument.load(only)).getPageCount()).toBe(1);
    });
  }
});

describe('origens sensíveis persistem e ligações são limpas', () => {
  const rasterizer = async () => ({ bytes: PNG, format: 'png' as const });
  const pgs: PageRef[] = [0, 1].map((i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 }));

  for (const kind of ['link', 'shared'] as const) {
    it(`${kind}: ocultar a página 2, apagá-la e exportar a 1 continua rasterizado e limpo`, async () => {
      const sources: Sources = new Map([['a', await leakySource(kind)]]);
      let doc: Doc = addPlacement({ pages: pgs, placements: [] }, box({ pageId: 'p1' }));
      expect(doc.sensitiveSources).toEqual(['a']);
      doc = deletePages(doc, new Set(['p1']));
      expect(doc.placements).toHaveLength(0);
      expect(hasRedaction(doc)).toBe(true);
      expect([...rasterPageIds(doc, doc.pages, 'vector')]).toEqual(['p0']);
      await expectClean(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [], rasterizer }));
    });
  }

  it('sem ocultação, apagar a página 2 remove a ligação para ela e não arrasta a página', async () => {
    const sources: Sources = new Map([['a', await leakySource('link')]]);
    const doc: Doc = { pages: [pgs[0]], placements: [] };
    const out = await PDFDocument.load(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [] }), { updateMetadata: false });
    expect(out.getPageCount()).toBe(1);
    const pageObjs = [...out.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type'))?.toString() === '/Page');
    expect(pageObjs).toHaveLength(1);
    expect(streams(out).some((c) => /SECRET/.test(c) || c.includes(HEX_SECRET))).toBe(false);
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
  });

  it('remove também ligações com destino nomeado', async () => {
    const d = await PDFDocument.create();
    const p1 = d.addPage([600, 800]);
    const p2 = d.addPage([600, 800]);
    const dests = d.context.obj({ alvo: [p2.ref, 'Fit'] });
    d.catalog.set(PDFName.of('Dests'), dests);
    const annot = d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], A: { S: 'GoTo', D: PDFName.of('alvo') } }));
    p1.node.set(PDFName.of('Annots'), d.context.obj([annot]));
    const src: Source = { id: 'a', name: 'a.pdf', bytes: await d.save(), pdf: null, color: '', pages: Array(2).fill({ view: [0, 0, 600, 800], rotate: 0 }) };
    const out = await PDFDocument.load(await buildPdf({ pages: [pgs[0]], placements: [] }, null, new Map([['a', src]]), { mode: 'vector', sigs: [] }), { updateMetadata: false });
    expect(out.getPageCount()).toBe(1);
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
    expect([...out.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type'))?.toString() === '/Page')).toHaveLength(1);
  });
});

describe('repetir caixas', () => {
  const sources: Sources = new Map([['a', { id: 'a', name: '', bytes: new Uint8Array(), pdf: null, color: '', pages: Array(3).fill({ view: [0, 0, 600, 800], rotate: 0 }) }]]);
  it('uma segunda caixa diferente também é repetida nas páginas que já têm outra', () => {
    let doc: Doc = { pages, placements: [] };
    doc = addPlacement(doc, box({ id: 'addr', pageId: 'p0', x: 50, y: 100, w: 200, h: 30 }));
    doc = repeatPlacement(doc, 'addr', sources);
    expect(doc.placements).toHaveLength(3);
    doc = addPlacement(doc, box({ id: 'iban', pageId: 'p0', x: 300, y: 500, w: 150, h: 20 }));
    doc = repeatPlacement(doc, 'iban', sources);
    expect(doc.placements).toHaveLength(6);
    for (const pg of pages) expect(doc.placements.filter((p) => p.pageId === pg.id && p.w === 150)).toHaveLength(1);
    expect(repeatPlacement(doc, 'iban', sources)).toBe(doc); // repetir de novo não duplica
  });
});

describe('/UserUnit no tamanho das páginas rasterizadas', () => {
  it('helper', () => {
    expect(rasterPageSize(600, 800, 2)).toEqual([1200, 1600]);
    expect(rasterPageSize(600, 800)).toEqual([600, 800]);
    expect(rasterPageSize(600, 800, 0)).toEqual([600, 800]);
  });
  it('a página de saída tem o tamanho físico', async () => {
    const src = await source();
    const us: Source = { ...src, pages: src.pages.map((p) => ({ ...p, userUnit: 2 })) };
    const sources: Sources = new Map([['a', us]]);
    expect(pageUserUnit(pages[0], sources)).toBe(2);
    const bytes = await buildPdf({ pages, placements: [box({ pageId: 'p0' })] }, ['p0'], sources, { mode: 'vector', sigs: [], rasterizer: async () => ({ bytes: PNG, format: 'png' }) });
    expect((await PDFDocument.load(bytes, { updateMetadata: false })).getPage(0).getSize()).toEqual({ width: 1200, height: 1600 });
  });
});

describe('ocultações nas operações de páginas', () => {
  it('rodar 90° troca largura e altura e mantém o retângulo alinhado', () => {
    const sources: Sources = new Map([['a', { id: 'a', name: '', bytes: new Uint8Array(), pdf: null, color: '', pages: Array(3).fill({ view: [0, 0, 600, 800], rotate: 0 }) }]]);
    const doc: Doc = { pages, placements: [box({ pageId: 'p0', x: 100, y: 200, w: 120, h: 30 })] };
    const r = rotatePages(doc, new Set(['p0']), 90, sources).placements[0];
    expect(r.rot).toBe(0);
    expect([r.w, r.h]).toEqual([30, 120]);
    // centro (160,215) numa página 600x800 -> (800-215, 160) = (585,160)
    expect([r.x + r.w / 2, r.y + r.h / 2]).toEqual([585, 160]);
    const back = rotatePages({ ...doc, placements: [r] }, new Set(['p0']), 270, new Map([['a', { ...sources.get('a')!, pages: Array(3).fill({ view: [0, 0, 600, 800], rotate: 90 }) }]])).placements[0];
    expect([back.x, back.y, back.w, back.h]).toEqual([100, 200, 120, 30]);
  });

  it('duplicar copia a ocultação (sem inclinação) e apagar a página remove-a', () => {
    const doc: Doc = { pages, placements: [box({ pageId: 'p0' })] };
    const dup = duplicatePages(doc, new Set(['p0']));
    expect(dup.placements).toHaveLength(2);
    expect(dup.placements[1].pageId).toBe(dup.pages[1].id);
    expect(dup.placements[1].kind).toBe('redact');
    expect(dup.placements[1].jitter).toBe(0);
    expect(redactedPageIds(dup, dup.pages).size).toBe(2);
    expect(deletePages(dup, new Set(['p0'])).placements.map((p) => p.pageId)).toEqual([dup.pages[1].id]);
  });
});
