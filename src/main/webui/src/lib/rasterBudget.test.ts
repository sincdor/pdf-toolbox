import { describe, expect, it } from 'vitest';
import { boundedDimensions, pngDimensionsWithinBudget, MAX_PIXELS, MAX_SIDE_PX } from './rasterBudget';

describe('shared raster budget', () => {
  it('bounds large imported photographs while preserving their aspect ratio', () => {
    const [w, h] = boundedDimensions(12000, 9000);
    expect(w).toBeLessThanOrEqual(MAX_SIDE_PX);
    expect(h).toBeLessThanOrEqual(MAX_SIDE_PX);
    expect(w * h).toBeLessThanOrEqual(MAX_PIXELS);
    expect(w / h).toBeCloseTo(4 / 3, 3);
  });
  it('preserves images already within the budget', () => {
    expect(boundedDimensions(800, 600)).toEqual([800, 600]);
  });
});

describe('PNG header budget', () => {
  function header(w: number, h: number) {
    const bytes = new Uint8Array(24);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
    const view = new DataView(bytes.buffer); view.setUint32(16, w); view.setUint32(20, h);
    return bytes;
  }
  it('rejects excessive area and sides before decoding', () => {
    expect(pngDimensionsWithinBudget(header(10000, 10000))).toBe(false);
    expect(pngDimensionsWithinBudget(header(4001, 4000))).toBe(false);
    expect(pngDimensionsWithinBudget(header(8193, 1))).toBe(false);
    expect(pngDimensionsWithinBudget(header(4000, 4000))).toBe(true);
  });
  it('rejects invalid and truncated headers', () => {
    expect(pngDimensionsWithinBudget(header(0, 10))).toBeNull();
    expect(pngDimensionsWithinBudget(header(1, 1).slice(0, 23))).toBeNull();
    expect(pngDimensionsWithinBudget(new Uint8Array(24))).toBeNull();
  });
});

describe('image headers before decoding', () => {
  it('checks JPEG dimensions and rejects truncated segments', async () => {
    const { imageDimensionsWithinBudget } = await import('./rasterBudget');
    const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 8, 8, h >> 8, h & 255, w >> 8, w & 255, 1]);
    expect(imageDimensionsWithinBudget(jpeg(12000, 9000))).toBe(false);
    expect(imageDimensionsWithinBudget(jpeg(4000, 4000))).toBe(true);
    expect(imageDimensionsWithinBudget(jpeg(4000, 4000).slice(0, 15))).toBeNull();
  });
  it('checks GIF and WebP dimensions', async () => {
    const { imageDimensionsWithinBudget } = await import('./rasterBudget');
    expect(imageDimensionsWithinBudget(new Uint8Array([71,73,70,56,57,97, 0x40,0x1f, 0x40,0x1f]))).toBe(false);
    const webp = new Uint8Array(30); webp.set(new TextEncoder().encode('RIFF'), 0); webp.set(new TextEncoder().encode('WEBPVP8X'), 8);
    webp[24] = 0xff; webp[25] = 0x1f;
    expect(imageDimensionsWithinBudget(webp)).toBe(true);
    webp[24] = 0; webp[25] = 0x20;
    expect(imageDimensionsWithinBudget(webp)).toBe(false);
  });
});
