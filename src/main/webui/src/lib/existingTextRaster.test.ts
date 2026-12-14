import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Doc, Source } from './types';

const observed = vi.hoisted(() => ({ texts: [] as string[], effects: 0, redactions: 0 }));
vi.mock('./pdfjs', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return { pdfjs, sharedWorker: undefined };
});
vi.mock('./scan', () => ({ scanEffect: (canvas: HTMLCanvasElement) => { observed.effects++; return canvas; } }));
vi.mock('./render', () => ({ renderPage: async (page: { src: string; index: number }, sources: Map<string, Source>) => {
  const pdfPage = await sources.get(page.src)!.pdf!.getPage(page.index + 1);
  const content = await pdfPage.getTextContent();
  observed.texts.push(content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' '));
  const image = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==', 'base64'));
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, fillRect() { observed.redactions++; } };
  return { width: 300, height: 300, getContext: () => ctx, toBlob: (callback: (b: Blob) => void) => callback(new Blob([image], { type: 'image/png' })) };
} }));

import { findExistingRuns, makeContentEdit } from './existingText';
import { buildPdf } from './build';

describe('edited text raster export', () => {
  it.each(['scan', 'redacted'] as const)('renders the edited private page in %s mode', async mode => {
    observed.texts = []; observed.effects = 0; observed.redactions = 0;
    const pdf = await PDFDocument.create(); pdf.addPage([300, 300]).drawText('Hello', { x: 40, y: 200 });
    const bytes = await pdf.save(); const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    const source: Source = { id: 's', name: 'test.pdf', bytes, pdf: await task.promise, color: '', pages: [{ view: [0, 0, 300, 300], rotate: 0 }] };
    const run = (await findExistingRuns(source, 0, 0, false))[0];
    const edit = (await makeContentEdit(run.edit!, 'p', 'World'))!;
    const doc: Doc = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: mode === 'redacted' ? [{ id: 'r', pageId: 'p', kind: 'redact', sigId: '', x: 10, y: 10, w: 10, h: 10, jitter: 0, seed: 0, rot: 0, color: 'black', pressure: 1, variation: 0, tilt: 0 }] : [], contentEdits: [edit] };
    // Retain the actual builder and rasterizer; substitute only canvas/pdf.js rendering and image encoding.
    const output = await buildPdf(doc, null, new Map([['s', source]]), { mode: mode === 'scan' ? 'scan' : 'vector', sigs: [] });
    expect((await PDFDocument.load(output)).getPageCount()).toBe(1);
    expect(observed.texts).toEqual(['World']); expect(observed.effects).toBe(mode === 'scan' ? 1 : 0); expect(observed.redactions).toBe(mode === 'redacted' ? 1 : 0);
    await task.destroy();
  });
});
