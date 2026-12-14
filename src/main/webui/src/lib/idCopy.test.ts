import { describe, expect, it } from 'vitest';
import { cardLayout, detectCorners, fallbackCorners, homography, mapPoint, watermarkText, validCorners, type Quad } from './idCopy';

describe('ID copy geometry', () => {
  it('maps the corners of a projective transform and its inverse', () => {
    const a: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    const b: Quad = [{ x: .1, y: .2 }, { x: .9, y: .1 }, { x: .8, y: .9 }, { x: .2, y: .8 }];
    expect(validCorners(b)).toBe(true);
    expect(validCorners([b[0], b[2], b[1], b[3]])).toBe(false);
    const h = homography(a, b), inverse = homography(b, a);
    a.forEach((p, i) => { const q = mapPoint(h, p); expect(q.x).toBeCloseTo(b[i].x); expect(q.y).toBeCloseTo(b[i].y); const back = mapPoint(inverse, q); expect(back.x).toBeCloseTo(p.x); expect(back.y).toBeCloseTo(p.y); });
    expect(() => homography(a, [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])).toThrow();
  });
  it('places two real-size cards centered and separated on A4', () => {
    const l = cardLayout(), mm = 72 / 25.4;
    expect(l.width).toBeCloseTo(85.6 * mm); expect(l.height).toBeCloseTo(54 * mm);
    expect(l.page[0]).toBeCloseTo(210 * mm, 0); expect(l.page[1]).toBeCloseTo(297 * mm, 0);
    expect(l.x * 2 + l.width).toBeCloseTo(l.page[0]); expect(l.y[0] - (l.y[1] + l.height)).toBeCloseTo(12 * mm);
    expect(l.y[1]).toBeGreaterThan(0); expect(l.y[0] + l.height).toBeLessThan(l.page[1]);
  });
  it('builds localized watermark with local month and year', () => {
    const date = new Date(2026, 10, 1);
    expect(watermarkText('pt', ' arrendamento ', date)).toBe('Cópia para efeitos de arrendamento — 11/2026');
    expect(watermarkText('en', 'rental', date)).toBe('Copy for rental — 11/2026');
  });
  it('uses the centered fallback for a uniform synthetic image', () => {
    expect(detectCorners(new Uint8ClampedArray(40 * 30 * 4).fill(120), 40, 30)).toEqual(fallbackCorners());
  });
  it('falls back when strong edges form a concave quadrilateral', () => {
    const data = new Uint8ClampedArray(100 * 100 * 4);
    for (const [cx, cy] of [[8, 8], [90, 40], [54, 54], [40, 90]]) {
      for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
        const i = (y * 100 + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
      }
    }
    expect(detectCorners(data, 100, 100)).toEqual(fallbackCorners());
  });
});
