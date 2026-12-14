import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { duplicateContent } from './duplicateContent';
import type { Doc, Source } from './types';

describe('duplicate content evidence', () => {
  it('normalizes stream whitespace, detects image changes and excludes sensitive sources', async () => {
    const pdf = await PDFDocument.create(), ctx = pdf.context;
    for (const [content, pixel] of [['/Im Do', 20], [' /Im   Do\n', 20], ['/Im Do', 21]] as const) {
      const image = ctx.register(ctx.flateStream(Uint8Array.of(pixel), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
      const page = pdf.addPage();
      page.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { Im: image } }));
      page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(content)));
    }
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const pages = [0, 1, 2].map(index => ({ id: String(index), src: 's', index, rot: 0 }));
    const doc: Doc = { pages, placements: [] }, cache = new Map();
    const values = await Promise.all(pages.map(page => duplicateContent(doc, page, sources, cache)));
    expect(values[0]).toBeDefined(); expect(values[0]).toEqual(values[1]); expect(values[0]).not.toEqual(values[2]);
    expect(await duplicateContent({ ...doc, sensitiveSources: ['s'] }, pages[0], sources, cache)).toBeUndefined();
  });
  it('includes inline image data in normalized evidence', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    for (const pixel of [10, 10, 11]) {
      const page = pdf.addPage();
      page.node.set(PDFName.of('Contents'), c.register(c.stream(Uint8Array.from([...new TextEncoder().encode('BI /W 1 /H 1 /BPC 8 /CS /G ID '), pixel, ...new TextEncoder().encode(' EI')]))));
    }
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const pages = [0,1,2].map(index => ({ id: String(index), src: 's', index, rot: 0 })), doc: Doc = { pages, placements: [] };
    const hashes = await Promise.all(pages.map(page => duplicateContent(doc, page, sources, new Map())));
    expect(hashes[0]).toBeDefined(); expect(hashes[0]).toBe(hashes[1]); expect(hashes[0]).not.toBe(hashes[2]);
  });
  it('includes invoked nested Form streams and bindings in content evidence', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    for (const color of ['1 0 0 rg', '0 0.5098 0 rg']) {
      const inner = c.register(c.flateStream(`${color} 0 0 10 10 re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
      const outer = c.register(c.flateStream('/Nested Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: { XObject: { Nested: inner } } }));
      const p = pdf.addPage(); p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Form: outer } })); p.node.set(PDFName.of('Contents'), c.register(c.flateStream('/Form Do')));
    }
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const pages = [0, 1].map(index => ({ id: String(index), src: 's', index, rot: 0 })), doc: Doc = { pages, placements: [] };
    const a = await duplicateContent(doc, pages[0], sources, new Map()), b = await duplicateContent(doc, pages[1], sources, new Map());
    expect(a).toBeDefined(); expect(b).toBeDefined(); expect(a).not.toEqual(b);
  });
});
