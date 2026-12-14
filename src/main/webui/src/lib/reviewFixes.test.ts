import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { buildPdf } from './build';
import { zipFiles } from './download';
import { exportRasterPageIds } from './redact';
import { boundedScale } from './render';
import type { Doc, Source, Sources } from './types';

describe('review regressions', () => {
  it('exports page occurrences in requested order', async () => {
    const doc: Doc = { pages: [1, 2, 3].map(n => ({ id: String(n), src: null, w: n * 100, h: 100, rot: 0 })), placements: [] };
    const out = await PDFDocument.load(await buildPdf(doc, ['3', '1', '3'], new Map(), { mode: 'vector', sigs: [] }));
    expect(out.getPages().map(p => p.getWidth())).toEqual([300, 100, 300]);
  });
  it('preserves duplicate zip entries with unique names', () => {
    const zip = unzipSync(zipFiles([{ name: 'a.pdf', bytes: new Uint8Array([1]) }, { name: 'a.pdf', bytes: new Uint8Array([2]) }]));
    expect(Object.keys(zip)).toEqual(['a.pdf', 'a_2.pdf']);
  });
  it('rasterizes byte-identical sensitive sources', () => {
    const doc: Doc = { pages: [{ id: 'p', src: 'copy', index: 0, rot: 0 }], placements: [], sensitiveSources: ['original'] };
    const source = (id: string) => ({ id, bytes: new Uint8Array([1, 2]) } as Source);
    const sources: Sources = new Map([['original', source('original')], ['copy', source('copy')]]);
    expect([...exportRasterPageIds(doc, doc.pages, sources)]).toEqual(['p']);
  });
  it('bounds dimensions and pixel count including user units', () => {
    const scale = boundedScale(10000, 20000, 300 / 72, 10);
    expect(10000 * 10 * scale).toBeLessThanOrEqual(8192);
    expect(20000 * 10 * scale).toBeLessThanOrEqual(8192);
    expect(10000 * 20000 * 100 * scale * scale).toBeLessThanOrEqual(16000000.01);
  });
  it('removes omitted pages reachable through additional actions', async () => {
    const pdf = await PDFDocument.create(); const first = pdf.addPage(); const second = pdf.addPage();
    second.drawText('SECRET');
    first.node.set(PDFName.of('AA'), pdf.context.obj({ O: { S: 'GoTo', D: [second.ref, 'Fit'] } }));
    const bytes = await pdf.save();
    const source = { id: 's', name: 'test', bytes, pages: [{ view: [0, 0, 595, 842], rotate: 0 }, { view: [0, 0, 595, 842], rotate: 0 }] } as Source;
    const doc: Doc = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [] };
    const out = await PDFDocument.load(await buildPdf(doc, null, new Map([['s', source]]), { mode: 'vector', sigs: [] }));
    const pageObjects = [...out.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of('Type'))?.toString() === '/Page');
    expect(pageObjects).toHaveLength(1);
  });
});
