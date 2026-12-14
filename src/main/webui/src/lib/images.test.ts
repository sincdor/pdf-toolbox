import { describe, expect, it } from 'vitest';
import { a4PixelSize, clampDpi, docForImages, exportImages, imageBaseName, imageFileName, MAX_PIXELS, MAX_SIDE_PX, pixelSize } from './images';
import type { Doc, PageRef, Placement } from './types';
import type { PageRasterizer } from './redact';

const pages: PageRef[] = Array.from({ length: 12 }, (_, i) => ({ id: 'p' + i, src: 'a', index: i, rot: 0 }));
const mk = (id: string, kind: Placement['kind']): Placement => ({
  id, pageId: 'p0', kind, sigId: '', x: 0, y: 0, w: 10, h: 10, color: 'blue', pressure: 0, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0,
} as Placement);
const doc = (placements: Placement[], extra: Partial<Doc> = {}): Doc => ({ pages, placements, ...extra } as Doc);

describe('nomes', () => {
  it('preenche com zeros', () => {
    expect(imageFileName('d', 1, 12, 'png')).toBe('d_p01.png');
    expect(imageFileName('d', 12, 12, 'jpg')).toBe('d_p12.jpg');
    expect(imageFileName('d', 7, 120, 'png')).toBe('d_p007.png');
    expect(imageFileName('d', 1, 1, 'png')).toBe('d_p01.png');
  });
  it('nome neutro com ocultações ou origens sensíveis', () => {
    expect(imageBaseName(doc([]), 'contrato.pdf', 'neutro')).toBe('contrato');
    expect(imageBaseName(doc([mk('a', 'redact')]), 'nif123', 'neutro')).toBe('neutro');
    expect(imageBaseName(doc([], { sensitiveSources: ['a'] }), 'nif123', 'neutro')).toBe('neutro');
    expect(imageBaseName(doc([]), '  ', 'neutro')).toBe('neutro');
  });
});

describe('tamanho', () => {
  it('estima píxeis', () => {
    expect(pixelSize(72, 144, 150)).toEqual([150, 300]);
    expect(a4PixelSize(150)).toEqual([1240, 1754]);
    expect(a4PixelSize(72)).toEqual([595, 842]);
  });
  it('não reduz páginas normais', () => {
    expect(clampDpi(595, 842, 300)).toEqual({ dpi: 300, clamped: false });
  });
  it('reduz por lado e por área', () => {
    const side = clampDpi(5000, 100, 300); // 20833 px de lado
    expect(side.clamped).toBe(true);
    expect(pixelSize(5000, 100, side.dpi)[0]).toBeLessThanOrEqual(MAX_SIDE_PX);
    const area = clampDpi(3000, 3000, 300); // 12500 x 12500 = muito acima
    const [w, h] = pixelSize(3000, 3000, area.dpi);
    expect(w * h).toBeLessThanOrEqual(MAX_PIXELS);
    const mid = clampDpi(2000, 2000, 300); // 8333^2 = 69 MP, lados ok
    const [mw, mh] = pixelSize(2000, 2000, mid.dpi);
    expect(mid.clamped).toBe(true);
    expect(mw * mh).toBeLessThanOrEqual(MAX_PIXELS);
    expect(mw).toBeLessThan(MAX_SIDE_PX);
  });
  it('mantém precisão para UserUnit elevado e respeita os limites arredondados', () => {
    for (const [w, h] of [[595.28 * 75000, 841.89 * 75000], [1000000, 1], [2000, 2000]]) {
      const result = clampDpi(w, h, 300);
      const [pw, ph] = pixelSize(w, h, result.dpi);
      expect(result.clamped).toBe(true);
      expect(result.dpi).toBeGreaterThan(0);
      expect(Math.max(pw, ph)).toBeLessThanOrEqual(MAX_SIDE_PX);
      expect(pw * ph).toBeLessThanOrEqual(MAX_PIXELS);
      expect(Math.max(pw, ph)).toBeGreaterThan(1);
    }
  });
});

describe('docForImages', () => {
  const d = doc([mk('r', 'redact'), mk('w', 'whiteout'), mk('t', 'text')], { decorations: { pageNumbers: { enabled: true } } as Doc['decorations'] });
  it('sem marcações mantém as ocultações', () => {
    const f = docForImages(d, false);
    expect(f.placements.map((p) => p.id)).toEqual(['r', 'w']);
    expect(f.decorations).toBeUndefined();
  });
  it('com marcações devolve tudo', () => expect(docForImages(d, true)).toBe(d));
});

describe('exportImages', () => {
  const run = async (over: Partial<Parameters<typeof exportImages>[0]> = {}, d = doc([mk('r', 'redact'), mk('t', 'text')])) => {
    const calls: { id: string; i: number; n: number; dpi?: number }[] = [];
    const seen: { doc?: Doc; pages?: PageRef[]; released: boolean } = { released: false };
    const raster: PageRasterizer = async (page, i, n, dpi) => {
      calls.push({ id: page.id, i, n, dpi });
      return { bytes: new Uint8Array([i]), format: 'png' };
    };
    const progress: number[] = [];
    const res = await exportImages({
      doc: d, pages: pages.slice(0, 3), format: 'png', dpi: 150, includeMarks: true, base: 'doc', zipSuffix: 'images',
      pageSize: () => [595, 842],
      createRaster: async (dd, ps) => { seen.doc = dd; seen.pages = ps; return { raster, release: () => { seen.released = true; } }; },
      onProgress: (n) => progress.push(n), ...over,
    });
    return { res, calls, seen, progress };
  };
  it('ordem, nomes, ZIP e progresso', async () => {
    const { res, calls, seen, progress } = await run();
    expect(calls.map((c) => c.id)).toEqual(['p0', 'p1', 'p2']);
    expect(calls.every((c) => c.n === 3 && c.dpi === 150)).toBe(true);
    expect(res.files.map((f) => f.name)).toEqual(['doc_p01.png', 'doc_p02.png', 'doc_p03.png']);
    expect(res.zip).toBe(true);
    expect(res.downloadName).toBe('doc_images.zip');
    expect(progress).toEqual([0, 1, 2, 3]);
    expect(seen.released).toBe(true);
  });
  it('uma página sai direta', async () => {
    const { res } = await run({ pages: [pages[4]], format: 'jpg' });
    expect(res.zip).toBe(false);
    expect(res.downloadName).toBe('doc_p01.jpg');
  });
  it('ocultações pedidas mesmo sem marcações', async () => {
    const { seen } = await run({ includeMarks: false });
    expect(seen.doc!.placements.map((p) => p.id)).toEqual(['r']);
  });
  it('conta páginas com dpi reduzido', async () => {
    const { res, calls } = await run({ pageSize: (p) => (p.id === 'p1' ? [5000, 5000] : [595, 842]) });
    expect(res.clamped).toBe(1);
    expect(calls[1].dpi!).toBeLessThan(150);
  });
  it('devolve os avisos de campos produzidos pelo rasterizador', async () => {
    const warning = { field: 'nome', kind: 'replaced' } as const;
    const { res } = await run({ createRaster: async (_doc, _pages, warnings) => {
      warnings.push(warning);
      return { raster: async () => ({ bytes: new Uint8Array(), format: 'png' }), release: () => {} };
    } });
    expect(res.warnings).toEqual([warning]);
  });
});

it('stops after cancellation and releases the rasterizer', async () => {
  const abort = new AbortController();
  let calls = 0, released = false;
  await expect(exportImages({ doc: doc([]), pages: pages.slice(0, 3), format: 'png', dpi: 72, includeMarks: true, base: 'a', zipSuffix: 'images', pageSize: () => [100, 100], signal: abort.signal,
    createRaster: async () => ({ raster: async () => { calls++; abort.abort(); return { bytes: new Uint8Array(), format: 'png' }; }, release: () => { released = true; } }),
  })).rejects.toThrow();
  expect(calls).toBe(1);
  expect(released).toBe(true);
});
