import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Placement, Sources } from './types';

const mocks = vi.hoisted(() => ({ render: vi.fn(), flatten: vi.fn(), getDocument: vi.fn(), paint: vi.fn(), edited: vi.fn() }));
vi.mock('./existingText', () => ({ editedSource: mocks.edited }));
vi.mock('./render', () => ({ renderPage: mocks.render }));
vi.mock('./forms', () => ({ fillAndFlatten: mocks.flatten, sourceHasFields: () => true }));
vi.mock('./pdfjs', () => ({ pdfjs: { getDocument: mocks.getDocument }, sharedWorker: {} }));
// Keep the real source preparation while observing the overlay call.
vi.mock('./raster', async (importOriginal) => ({ ...await importOriginal<typeof import('./raster')>(), paintPageOverlays: mocks.paint }));

import { filledSources } from './raster';
import { hasVisibleDecoration, renderBlankPagePreview, reviewMarkedPageIds } from './blankPagePreview';

const page = { id: 'p', src: 's', index: 0, rot: 0 } as const;
const redaction: Placement = { id: 'r', pageId: 'p', kind: 'redact', sigId: '', x: 1, y: 2, w: 3, h: 4, color: 'black', pressure: 0, variation: 0, tilt: 0, jitter: 0, seed: 0, rot: 0 };
const sources = new Map([['s', { id: 's', name: '', bytes: new Uint8Array([1]), pdf: null, pages: [{ view: [0, 0, 100, 100] as [number, number, number, number], rotate: 0 }], color: '' }]]) as Sources;

describe('blank page previews', () => {
  beforeEach(() => vi.clearAllMocks());
  it('prepares the current form values for detection and releases the prepared document', async () => {
    const doc: Doc = { pages: [page], placements: [], formValues: { s: { name: 'Filled value' } } };
    const pdf = { getPage: vi.fn() }, destroy = vi.fn();
    mocks.flatten.mockResolvedValue({ bytes: new Uint8Array([2]), warnings: [] });
    mocks.getDocument.mockReturnValue({ promise: Promise.resolve(pdf), destroy });
    const prepared = await filledSources(doc, doc.pages, sources);
    expect(mocks.flatten).toHaveBeenCalledWith(sources.get('s')!.bytes, { name: 'Filled value' });
    expect(prepared.sources.get('s')!.pdf).toBe(pdf);
    const canvas = { width: 400, height: 400, getContext: () => ({}) };
    mocks.render.mockResolvedValue(canvas);
    expect(await renderBlankPagePreview(page, doc, prepared.sources)).toBe(canvas);
    expect(mocks.render.mock.calls[0][1].get('s').pdf).toBe(pdf);
    prepared.release();
    expect(destroy).toHaveBeenCalledOnce();
  });
  it('stops preparing further form sources and releases opened documents on cancellation', async () => {
    const controller = new AbortController(), destroy = vi.fn();
    const otherPage = { ...page, id: 'p2', src: 's2' };
    const bothSources = new Map(sources); bothSources.set('s2', { ...sources.get('s')!, id: 's2' });
    const doc: Doc = { pages: [page, otherPage], placements: [] };
    mocks.flatten.mockResolvedValue({ bytes: new Uint8Array([2]), warnings: [] });
    mocks.getDocument.mockImplementation(() => ({ promise: Promise.resolve().then(() => { controller.abort(); return {}; }), destroy }));
    await expect(filledSources(doc, doc.pages, bothSources, undefined, controller.signal)).rejects.toBeDefined();
    expect(mocks.flatten).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledOnce();
  });
  it('paints the current decorations on the actual page before blank scoring', async () => {
    const decorations: Doc['decorations'] = { watermark: { enabled: true, text: 'COPY', opacity: 0.5, angle: 45, fontSize: 90, color: '#808080' } };
    const other = { ...page, id: 'other' };
    const doc: Doc = { pages: [other, page], placements: [], decorations };
    const ctx = {}, canvas = { width: 400, height: 400, getContext: () => ctx };
    mocks.render.mockResolvedValue(canvas);
    await renderBlankPagePreview(page, doc, sources);
    expect(mocks.paint).toHaveBeenCalledWith(ctx, page, sources, { pages: doc.pages, placements: [], decorations }, [], 4, 1, 2, 'en');
  });
  it('paints current redactions before returning preview pixels, without caching', async () => {
    const doc: Doc = { pages: [page], placements: [redaction] };
    const ctx = {};
    const canvas = { width: 400, height: 400, getContext: () => ctx };
    mocks.render.mockResolvedValue(canvas);
    mocks.paint.mockResolvedValue(undefined);
    await renderBlankPagePreview(page, doc, sources);
    expect(mocks.paint).toHaveBeenCalledWith(ctx, page, sources, { pages: [page], placements: [redaction], decorations: undefined }, [], 4, 0, 1, 'en');
    await renderBlankPagePreview(page, { ...doc, placements: [{ ...redaction, x: 20 }] }, sources);
    expect(mocks.paint.mock.calls[1][3].placements[0].x).toBe(20);
    expect(mocks.render).toHaveBeenCalledTimes(2);
  });
});

it('protects visible decorations even when their ink is below the blank threshold', () => {
  const watermark = { enabled: true, text: 'X', opacity: 0.01, angle: 45, fontSize: 10, color: '#808080' };
  const doc: Doc = { pages: [page], placements: [], decorations: { watermark } };
  expect(hasVisibleDecoration(page, doc, 'en')).toBe(true);
  expect(hasVisibleDecoration(page, { ...doc, decorations: { watermark: { ...watermark, opacity: 0 } } }, 'en')).toBe(false);
});

it('renders edits from a private source and protects edited pages from review selection', async () => {
  const edit = { pageId: 'p' } as NonNullable<Doc['contentEdits']>[number];
  const doc: Doc = { pages: [page], placements: [], contentEdits: [edit], formValues: { s: { name: 'filled' } } };
  const release = vi.fn(), edited = { ...sources.get('s')!, pdf: {} };
  mocks.edited.mockResolvedValue({ source: edited, release });
  mocks.render.mockResolvedValue({ width: 400, height: 400, getContext: () => ({}) });
  await renderBlankPagePreview(page, doc, sources);
  expect(mocks.edited).toHaveBeenCalledWith(sources.get('s'), 0, [edit], doc.formValues!.s);
  expect(mocks.render.mock.calls[0][1].get('s')).toBe(edited);
  expect(sources.get('s')).not.toBe(edited);
  expect(release).toHaveBeenCalledOnce();
  expect(reviewMarkedPageIds(doc)).toEqual(new Set(['p']));
});
