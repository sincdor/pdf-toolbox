import { describe, expect, it } from 'vitest';
import type { PDFRawStream as RawStream } from 'pdf-lib';
import { bookletOrder, sheetSlots } from './imposition';
describe('imposition', () => {
  it('orders and pads booklet pages', () => { expect(bookletOrder(8).map(x => x === null ? null : x + 1)).toEqual([8, 1, 2, 7, 6, 3, 4, 5]); expect(bookletOrder(5)).toEqual([null, 0, 1, null, null, 2, 3, 4]); });
  it('lays out A4 slots in reading order', () => { const two = sheetSlots('2'); expect(two.width).toBeGreaterThan(two.height); expect(two.slots).toHaveLength(2); expect(two.slots[1].x).toBeGreaterThan(two.slots[0].x); const four = sheetSlots('4'); expect(four.height).toBeGreaterThan(four.width); expect(four.slots).toHaveLength(4); expect(four.slots[2].y).toBeLessThan(four.slots[0].y); expect(four.slots[2].x).toBe(four.slots[0].x); });
});

it('embeds linked pages without repeatedly copying the connected document', async () => {
  const { PDFDocument, PDFName } = await import('pdf-lib');
  const { imposePdf } = await import('./imposition');
  const doc = await PDFDocument.create();
  const pages = Array.from({ length: 30 }, () => doc.addPage());
  for (let i = 0; i < pages.length; i++) {
    const annot = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], Dest: [pages[(i + 1) % pages.length].ref, 'Fit'] }));
    pages[i].node.set(PDFName.of('Annots'), doc.context.obj([annot]));
  }
  const result = await PDFDocument.load(await imposePdf(await doc.save(), '2', false));
  expect(result.context.enumerateIndirectObjects().length).toBeLessThan(500);
});

it('flattens printable appearances into vector page content before imposing', async () => {
  const { PDFDocument, PDFName, PDFArray, PDFStream, decodePDFRawStream, PDFRawStream } = await import('pdf-lib');
  const { imposePdf } = await import('./imposition');
  const doc = await PDFDocument.create(), page = doc.addPage([200, 200]);
  const appearance = doc.context.flateStream('1 0 0 rg 0 0 10 10 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Matrix: [1, 0, 0, 1, 2, 3], Resources: {} });
  const ref = doc.context.register(appearance);
  const annot = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', F: 4, Rect: [20, 30, 60, 80], AP: { N: ref } }));
  page.node.set(PDFName.of('Annots'), doc.context.obj([annot]));
  const result = await PDFDocument.load(await imposePdf(await doc.save(), '2', false));
  const streams = result.context.enumerateIndirectObjects().map(([, obj]) => obj).filter((obj): obj is RawStream => obj instanceof PDFRawStream);
  const text = streams.map(s => new TextDecoder().decode(decodePDFRawStream(s).decode())).join('\n');
  expect(text).toContain('12 15 cm');
  expect(text).toContain('1 0 0 rg');
  expect(result.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)?.size() ?? 0).toBe(0);
  expect(streams.every(s => s instanceof PDFStream)).toBe(true);
});

it('honors cancellation during sheet generation', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const { imposePdf } = await import('./imposition');
  const doc = await PDFDocument.create();
  for (let i = 0; i < 20; i++) doc.addPage();
  const bytes = await doc.save();
  const controller = new AbortController();
  const result = imposePdf(bytes, '2', false, controller.signal);
  setTimeout(() => controller.abort(), 0);
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});
