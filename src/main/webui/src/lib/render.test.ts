import { describe, expect, it } from 'vitest';
import { thumbKey } from './render';
import type { PageRef } from './types';

const src = (src: string, index = 0): PageRef => ({ id: 'p1', src, index, rot: 0 });
const blank = (w = 595, h = 842): PageRef => ({ id: 'b1', src: null, w, h, rot: 0 });

describe('chave de cache das miniaturas', () => {
  it('distingue páginas por origem e índice', () => {
    expect(thumbKey(src('a.pdf', 0), 0)).not.toBe(thumbKey(src('b.pdf', 0), 0));
    expect(thumbKey(src('a.pdf', 0), 0)).not.toBe(thumbKey(src('a.pdf', 1), 0));
  });

  it('a rotação extra participa da chave', () => {
    expect(thumbKey(src('a.pdf', 0), 0)).not.toBe(thumbKey(src('a.pdf', 0), 90));
  });

  it('o recorte participa da chave', () => {
    const cut: PageRef = { ...src('a.pdf', 0), crop: { x: 0, y: 0, w: 100, h: 100 } };
    expect(thumbKey(cut, 0)).not.toBe(thumbKey(src('a.pdf', 0), 0));
    expect(thumbKey(cut, 0)).toBe(thumbKey({ ...cut }, 0)); // sem recorte definido não muda
  });

  it('páginas em branco: dimensões e rotação entram na chave', () => {
    expect(thumbKey(blank(), 0)).not.toBe(thumbKey(blank(612, 792), 0));
    expect(thumbKey(blank(), 0)).not.toBe(thumbKey(blank(), 180));
    expect(thumbKey(blank(), 0)).toBe(thumbKey(blank(), 0));
  });
});

describe('page canvas budget', () => {
  it('limits both dimensions and pixel count', async () => {
    const { boundedScale } = await import('./render');
    const scale = boundedScale(100000, 100000, 2);
    expect(100000 * scale).toBeLessThanOrEqual(8192);
    expect((100000 * scale) ** 2).toBeLessThanOrEqual(16000000);
  });
});
