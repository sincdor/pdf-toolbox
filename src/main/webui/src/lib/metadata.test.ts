import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { buildPdf } from './build';
import { DEFAULT_OUTPUT_METADATA, outputMetadata, patchOutputMetadata } from './metadata';

describe('output metadata', () => {
  it('strips identifying fields by default and keeps the title', () => {
    expect(outputMetadata({ ...DEFAULT_OUTPUT_METADATA, title: 'Report', author: 'Ana', subject: 'private', keywords: 'secret' })).toMatchObject({ title: 'Report', author: '', subject: '', keywords: '' });
  });
  it('allows explicit values when stripping is disabled and supports history-friendly no-op', () => {
    const doc = patchOutputMetadata({ pages: [], placements: [] }, { strip: false, author: 'Ana' });
    expect(outputMetadata(doc.outputMeta).author).toBe('Ana');
    expect(patchOutputMetadata(doc, { author: 'Ana' })).toBe(doc);
    expect(outputMetadata(doc.outputMeta, true).author).toBe('');
  });
  it.each(['vector', 'scan'] as const)('builds a %s PDF with the chosen title and no identifying metadata', async (mode) => {
    const bytes = await buildPdf({ pages: [{ id: 'p', src: null, w: 100, h: 100, rot: 0 }], placements: [], outputMeta: { ...DEFAULT_OUTPUT_METADATA, title: 'Report', author: 'Ana', subject: 'secret', keywords: 'private' } }, null, new Map(), { mode, sigs: [], rasterizer: async () => ({ bytes: Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0)), format: 'png' }) });
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getTitle()).toBe('Report');
    expect([pdf.getAuthor(), pdf.getSubject(), pdf.getKeywords(), pdf.getCreator(), pdf.getProducer()]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(pdf.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
    const info = pdf.context.lookup(pdf.context.trailerInfo.Info!);
    expect(info).toBeInstanceOf(PDFDict);
  });
});
