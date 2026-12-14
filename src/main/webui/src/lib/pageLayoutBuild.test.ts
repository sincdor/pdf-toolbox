import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildPdf } from './build';

describe('cropped vector export', () => {
  it('sets both PDF boxes to the crop rectangle', async () => {
    const bytes = await buildPdf({ pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 0, crop: { x: 10, y: 20, w: 100, h: 120 } }], placements: [] }, null, new Map(), { mode: 'vector', sigs: [] });
    const result = await PDFDocument.load(bytes);
    expect(result.getPage(0).getCropBox()).toEqual({ x: 10, y: 160, width: 100, height: 120 });
    expect(result.getPage(0).getMediaBox()).toEqual({ x: 10, y: 160, width: 100, height: 120 });
  });
});

import { thumbKey } from './render';

it('fits mixed and cropped pages to oriented A4', async () => {
  const pages = [
    { id: 'p', src: null as null, w: 200, h: 300, rot: 0, fitA4: true },
    { id: 'q', src: null as null, w: 200, h: 300, rot: 90, crop: { x: 20, y: 10, w: 250, h: 150 }, fitA4: true },
  ];
  const result = await PDFDocument.load(await buildPdf({ pages, placements: [] }, null, new Map(), { mode: 'vector', sigs: [] }));
  expect(result.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
  expect(result.getPage(1).getSize()).toEqual({ width: 841.89, height: 595.28 });
});

it('uses cropped dimensions for raster export', async () => {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0d0AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
  const page = { id: 'p', src: null as null, w: 200, h: 300, rot: 0, crop: { x: 10, y: 20, w: 100, h: 120 } };
  const result = await PDFDocument.load(await buildPdf({ pages: [page], placements: [] }, null, new Map(), { mode: 'scan', sigs: [], rasterizer: async () => ({ bytes: png, format: 'png' }) }));
  expect(result.getPage(0).getSize()).toEqual({ width: 100, height: 120 });
});

it('distinguishes cropped thumbnails', () => {
  const page = { id: 'p', src: null as null, w: 200, h: 300, rot: 0 };
  expect(thumbKey(page, 0)).not.toBe(thumbKey({ ...page, crop: { x: 1, y: 2, w: 100, h: 150 } }, 0));
});

 it('uses crop dimensions when vector export rasterizes a redacted page', async () => {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0d0AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
  const page = { id: 'p', src: null as null, w: 200, h: 300, rot: 0, crop: { x: 10, y: 20, w: 100, h: 120 } };
  const mark = { id: 'r', pageId: 'p', kind: 'redact' as const, sigId: '', x: 20, y: 30, w: 20, h: 20, color: 'black' as const, pressure: 0, variation: 0, tilt: 0, jitter: 0, seed: 0, rot: 0 };
  const result = await PDFDocument.load(await buildPdf({ pages: [page], placements: [mark] }, null, new Map(), { mode: 'vector', sigs: [], rasterizer: async () => ({ bytes: png, format: 'png' }) }));
  expect(result.getPage(0).getSize()).toEqual({ width: 100, height: 120 });
});

it('cancels a multi-page A4 export when the event loop receives an abort', async () => {
  const pages = Array.from({ length: 20 }, (_, i) => ({ id: String(i), src: null as null, w: 200, h: 300, rot: 0, fitA4: true }));
  const controller = new AbortController();
  const result = buildPdf({ pages, placements: [] }, null, new Map(), { mode: 'vector', sigs: [], signal: controller.signal });
  setTimeout(() => controller.abort(), 0);
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});
