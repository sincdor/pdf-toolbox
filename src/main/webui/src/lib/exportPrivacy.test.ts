import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildPdf } from './build';
import { finalizeExportMetadata } from './exportMetadata';
import type { Doc, Source } from './types';

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

describe('export privacy', () => {
  it('keeps identifying metadata stripped after finalizing an equivalent source', async () => {
    const input = await PDFDocument.create(); input.addPage([200, 300]);
    const bytes = await input.save();
    const source: Source = { id: 'a', name: 'a.pdf', bytes, pdf: null, color: '', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] };
    const sources = new Map([['a', source], ['b', { ...source, id: 'b', bytes: bytes.slice() }]]);
    const doc: Doc = { pages: [{ id: 'a', src: 'a', index: 0, rot: 0 }, { id: 'b', src: 'b', index: 0, rot: 0 }], placements: [{ id: 'r', pageId: 'a', kind: 'redact', sigId: '', x: 0, y: 0, w: 10, h: 10, color: 'blue', pressure: 0, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0 }], outputMeta: { title: '', author: 'PRIVATE123', subject: '', keywords: '', strip: false, producer: false } };
    const built = await buildPdf(doc, ['b'], sources, { mode: 'vector', sigs: [], rasterizer: async () => ({ bytes: png, format: 'png' }) });
    const final = await finalizeExportMetadata(built, doc, [doc.pages[1]], sources);
    expect((await PDFDocument.load(final, { updateMetadata: false })).getAuthor()).toBeUndefined();
  });

  it('does not emit document numbers during parsing', async () => {
    const warnings = ['warn', 'log', 'error'].map(k => vi.spyOn(console, k as 'warn' | 'log' | 'error').mockImplementation(() => {}));
    try {
      const input = await PDFDocument.create(); input.addPage([200, 300]);
      const bytes = await input.save({ useObjectStreams: false });
      const text = new TextDecoder().decode(bytes).replace('/Type /Catalog', '/Secret 123456789123456789123456789\n/Type /Catalog');
      const malformed = new TextEncoder().encode(text);
      await PDFDocument.load(malformed);
      const { PDFDocument: EncryptionPdf } = await import('@cantoo/pdf-lib');
      await EncryptionPdf.load(malformed);
      const src: Source = { id: 's', name: 's.pdf', bytes: malformed, pdf: null, color: '', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] };
      await buildPdf({ pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [] }, null, new Map([['s', src]]), { mode: 'vector', sigs: [] });
      expect(warnings.flatMap(s => s.mock.calls).flat().join(' ')).not.toContain('123456789123456789123456789');
    } finally { warnings.forEach(s => s.mockRestore()); }
  });
});
