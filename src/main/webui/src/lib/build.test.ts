import { PDFDocument, PDFDict, PDFName, PDFRawStream, decodePDFRawStream, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from './build';
import type { Doc, Source, Sources } from './types';

async function makePdf(n: number, label: string, rotate = 0) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) {
    const p = d.addPage([600, 800]);
    p.drawText(`${label}${i + 1}`, { x: 50, y: 700, size: 20, font: f });
    if (rotate) p.setRotation({ type: 'degrees', angle: rotate } as never);
  }
  return d.save();
}

async function source(id: string, n: number, label: string, rotate = 0): Promise<Source> {
  return { id, name: id + '.pdf', bytes: await makePdf(n, label, rotate), pdf: null, color: '', pages: Array(n).fill({ view: [0, 0, 600, 800], rotate }) };
}

async function texts(bytes: Uint8Array) {
  // o pdf-lib não extrai texto; confirma pela estrutura: nº de páginas e rotação
  const d = await PDFDocument.load(bytes);
  return d.getPages().map((p) => ({ rot: p.getRotation().angle, w: p.getWidth(), h: p.getHeight() }));
}

describe('buildPdf (modo normal)', () => {
  it('junta, reordena, roda, duplica e insere páginas em branco', async () => {
    const sources: Sources = new Map([['a', await source('a', 3, 'A')], ['b', await source('b', 2, 'B', 90)]]);
    const doc: Doc = {
      placements: [],
      pages: [
        { id: '1', src: 'b', index: 1, rot: 0 },
        { id: '2', src: 'a', index: 0, rot: 90 },
        { id: '3', src: null, w: 300, h: 400, rot: 0 },
        { id: '4', src: 'a', index: 0, rot: 0 }, // duplicada
        { id: '5', src: 'b', index: 0, rot: 270 },
      ],
    };
    const out = await texts(await buildPdf(doc, null, sources, { mode: 'vector', sigs: [] }));
    expect(out).toEqual([
      { rot: 90, w: 600, h: 800 },
      { rot: 90, w: 600, h: 800 },
      { rot: 0, w: 300, h: 400 },
      { rot: 0, w: 600, h: 800 },
      { rot: 0, w: 600, h: 800 }, // 90 do PDF + 270
    ]);
  });

  it('exporta só as páginas pedidas, pela ordem do documento', async () => {
    const sources: Sources = new Map([['a', await source('a', 3, 'A')]]);
    const doc: Doc = { placements: [], pages: [0, 1, 2].map((i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 })) };
    const bytes = await buildPdf(doc, ['p2', 'p0'], sources, { mode: 'vector', sigs: [] });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    await expect(buildPdf(doc, [], sources, { mode: 'vector', sigs: [] })).rejects.toThrow(/Não há páginas/);
  });

  it('não duplica recursos partilhados ao copiar várias páginas da mesma origem', async () => {
    const src = await source('a', 20, 'A');
    const sources: Sources = new Map([['a', src]]);
    const doc: Doc = { placements: [], pages: Array.from({ length: 20 }, (_, i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 })) };
    const bytes = await buildPdf(doc, null, sources, { mode: 'vector', sigs: [] });
    expect(bytes.length).toBeLessThan(src.bytes.length * 1.5);
  });
});


describe('created form export', () => {
  it.each([false, true])('preserves interactive fields after composition (A4: %s)', async fit => {
    const doc: Doc = { pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 90, fitA4: fit }], placements: [], newFields: [{ name: 'answer', type: 'text', required: true, widgets: [{ pageId: 'p', x: 10, y: 20, w: 80, h: 20 }] }] };
    const pdf = await PDFDocument.load(await buildPdf(doc, null, new Map(), { mode: 'vector', sigs: [] }));
    const field = pdf.getForm().getTextField('answer');
    expect(field.isRequired()).toBe(true);
    const r = field.acroField.getWidgets()[0].getRectangle();
    if (!fit) expect(r).toEqual({ x: 20, y: 10, width: 20, height: 80 });
    else expect(r.width).toBeGreaterThan(80);
  });
  it('rejects fields outside the crop', async () => {
    const doc: Doc = { pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 0, crop: { x: 0, y: 0, w: 30, h: 30 } }], placements: [], newFields: [{ name: 'answer', type: 'text', required: false, widgets: [{ pageId: 'p', x: 20, y: 20, w: 20, h: 20 }] }] };
    await expect(buildPdf(doc, null, new Map(), { mode: 'vector', sigs: [] })).rejects.toThrow();
  });
});

it('creates a separate field on each repeated output page', async () => {
  const doc: Doc = { pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 0 }], placements: [], newFields: [{ name: 'answer', type: 'text', required: false, widgets: [{ pageId: 'p', x: 10, y: 20, w: 80, h: 20 }] }] };
  const pdf = await PDFDocument.load(await buildPdf(doc, ['p', 'p'], new Map(), { mode: 'vector', sigs: [] }));
  expect(pdf.getPages().map(p => p.node.Annots()?.size())).toEqual([1, 1]);
  expect(pdf.getForm().getFields().map(f => f.getName())).toEqual(['answer', 'answer__page_2']);
});

it('does not copy an omitted page through an annotation field parent', async () => {
  const input = await PDFDocument.create();
  const first = input.addPage([200, 300]);
  const omitted = input.addPage([200, 300]);
  const secret = input.context.flateStream('BT (OMITTED_SECRET_123) Tj ET');
  omitted.node.addContentStream(input.context.register(secret));
  const parent = input.context.obj({ Kids: [] });
  const parentRef = input.context.register(parent);
  const widget1 = input.context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: parentRef, P: first.ref, Rect: [0, 0, 10, 10] });
  const widget2 = input.context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: parentRef, P: omitted.ref, Rect: [0, 0, 10, 10] });
  const ref1 = input.context.register(widget1), ref2 = input.context.register(widget2);
  parent.set(PDFName.of('Kids'), input.context.obj([ref1, ref2]));
  first.node.set(PDFName.of('Annots'), input.context.obj([ref1]));
  omitted.node.set(PDFName.of('Annots'), input.context.obj([ref2]));
  const src: Source = { id: 'a', name: 'a.pdf', bytes: await input.save(), pdf: null, color: '', pages: Array(2).fill({ view: [0, 0, 200, 300], rotate: 0 }) };
  const doc: Doc = { pages: [{ id: 'p', src: 'a', index: 0, rot: 0 }], placements: [] };
  const output = await PDFDocument.load(await buildPdf(doc, null, new Map([['a', src]]), { mode: 'vector', sigs: [] }));
  let pageObjects = 0;
  for (const [, object] of output.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Page')) pageObjects++;
    if (object instanceof PDFRawStream) expect(new TextDecoder().decode(decodePDFRawStream(object).decode())).not.toContain('OMITTED_SECRET_123');
  }
  expect(pageObjects).toBe(1);
});
