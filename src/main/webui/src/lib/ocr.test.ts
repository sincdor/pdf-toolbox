import { PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { drawOcrLayer, ocrKey, ocrResults, wordToPdf } from './ocr';
import { buildPdf } from './build';
import type { Doc, Source } from './types';

const word = { text: 'Olá', x: 10, y: 20, w: 40, h: 12 };

describe('OCR text layer', () => {
  it.each([
    [0, 15, 263], [90, 37, 17], [180, 195, 39], [270, 173, 285],
  ])('maps displayed word boxes for rotation %i', (rotation, x, y) => {
    expect(wordToPdf(word, { box: [5, 7, 205, 295], rotation, width: 200, height: 288 })).toEqual({ x, y, width: 40, height: 12, rotation });
  });
  it('fits and hides recognized words and skips unsupported characters', async () => {
    const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica);
    const drawText = vi.fn();
    drawOcrLayer({ drawText } as unknown as PDFPage, font, [word, { ...word, text: '漢' }], { box: [0, 0, 200, 300], rotation: 0, width: 200, height: 300 });
    expect(drawText).toHaveBeenCalledOnce();
    expect(drawText.mock.calls[0][0]).toBe('Olá');
    expect(drawText.mock.calls[0][1]).toMatchObject({ x: 10, y: 268, opacity: 0 });
    expect(drawText.mock.calls[0][1].size).toBeLessThanOrEqual(12);
  });
  it('invalidates cached words when visible form values change', () => {
    const page = { id: 'p', src: 's', index: 0, rot: 0 };
    const original: Doc = { pages: [page], placements: [], formValues: { s: { account: 'PRIVATE123' } } };
    const updated: Doc = { ...original, formValues: { s: { account: 'PUBLIC456' } } };
    expect(ocrKey(page, original)).not.toBe(ocrKey(page, updated));
  });
  it('retains searchable OCR after output metadata changes', async () => {
    const input = await PDFDocument.create(); input.addPage([200, 300]);
    const src: Source = { id: 's', name: 's', bytes: await input.save(), pdf: null, color: '', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] };
    const page = { id: 'p', src: 's', index: 0, rot: 0 };
    const original: Doc = { pages: [page], placements: [] };
    const edited: Doc = { ...original, outputMeta: { title: 'New title', author: '', subject: '', keywords: '', strip: true, producer: false } };
    expect(ocrKey(page, original)).toBe(ocrKey(page, edited));
    ocrResults.set(ocrKey(page, original)!, [word]);
    try {
      const bytes = await buildPdf(edited, null, new Map([['s', src]]), { mode: 'vector', sigs: [] });
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = pdfjs.getDocument({ data: bytes, useSystemFonts: true, verbosity: 0 });
      const pdf = await task.promise;
      const content = await (await pdf.getPage(1)).getTextContent();
      expect(content.items.map(item => 'str' in item ? item.str : '').join('')).toContain('Olá');
      await task.destroy();
    } finally { ocrResults.clear(); }
  });
  it('exports recognized words as searchable text', async () => {
    const input = await PDFDocument.create(); input.addPage([200, 300]);
    const src: Source = { id: 's', name: 's', bytes: await input.save(), pdf: null, color: '', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] };
    const page = { id: 'p', src: 's', index: 0, rot: 0 };
    const bytes = await buildPdf({ pages: [page], placements: [] }, null, new Map([['s', src]]), { mode: 'vector', sigs: [], ocr: new Map([[ocrKey(page)!, [word]]]) });
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: true }).promise;
    const content = await (await pdf.getPage(1)).getTextContent();
    expect(content.items.map(item => 'str' in item ? item.str : '').join('')).toContain('Olá');
  });
  it('does not emit OCR for sensitive sources', async () => {
    const input = await PDFDocument.create(); input.addPage([200, 300]);
    const src: Source = { id: 's', name: 's', bytes: await input.save(), pdf: null, color: '', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] };
    const page = { id: 'p', src: 's', index: 0, rot: 0 };
    const results = new Map([[ocrKey(page)!, [word]]]);
    const doc: Doc = { pages: [page], placements: [], sensitiveSources: ['s'] };
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
    const out = await PDFDocument.load(await buildPdf(doc, null, new Map([['s', src]]), { mode: 'vector', sigs: [], ocr: results, rasterizer: async () => ({ bytes: png, format: 'png' }) }));
    expect(out.getPage(0).node.Resources()?.lookupMaybe('Font' as never, Object as never)).toBeUndefined();
  });
});
