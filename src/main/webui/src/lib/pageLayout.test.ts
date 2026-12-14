import { describe, expect, it } from 'vitest';
import { contentBounds, cropHasContent, fitPlacement, cropToPdf, fitA4, rotateCrop, safeCrop } from './pageLayout';

describe('page layout', () => {
  it('keeps at least 20 percent of each page with oversized margins', () => {
    const rect = safeCrop(400, 300, [500, 500, 500, 500]);
    expect(rect.w).toBeCloseTo(80); expect(rect.h).toBeCloseTo(60);
    expect(safeCrop(400, 300, [10, 20, 30, 40])).toEqual({ x: 40, y: 10, w: 340, h: 260 });
  });
  it('finds padded content and ignores transparent pixels', () => {
    const pixels = new Uint8Array(5 * 4 * 4).fill(255);
    pixels[(2 * 5 + 3) * 4] = 0;
    pixels[0] = 0; pixels[3] = 0;
    expect(contentBounds(pixels, 5, 4, 1)).toEqual({ x: 2, y: 1, w: 3, h: 3 });
    expect(contentBounds(new Uint8Array(16), 2, 2)).toBeNull();
  });
  it('converts crops at each right-angle rotation', () => {
    const crop = { x: 10, y: 20, w: 30, h: 40 };
    const box: [number, number, number, number] = [5, 7, 205, 307];
    expect(cropToPdf(crop, box, 0)).toEqual([15, 247, 45, 287]);
    expect(cropToPdf(crop, box, 90)).toEqual([25, 17, 65, 47]);
    expect(cropToPdf(crop, box, 180)).toEqual([165, 27, 195, 67]);
    expect(cropToPdf(crop, box, 270)).toEqual([145, 267, 185, 297]);
  });
  it('rotates a crop with its page', () => {
    expect(rotateCrop({ x: 10, y: 20, w: 30, h: 40 }, 200, 300, 90)).toEqual({ x: 240, y: 10, w: 40, h: 30 });
  });
  it('centres content within A4 margins', () => {
    const fit = fitA4(1000, 500, 20);
    expect(fit.width).toBe(841.89);
    expect(fit.height).toBe(595.28);
    expect(fit.x).toBeCloseTo(20);
    expect(fit.y).toBeCloseTo((fit.height - 500 * fit.scale) / 2);
  });
});


describe('crop and placement safeguards', () => {
  it('rejects blank space between separate columns', () => {
    const data = new Uint8Array(10 * 2 * 4).fill(255);
    for (const x of [1, 8]) { const i = x * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
    expect(cropHasContent(data, 10, 2, { x: 3, y: 0, w: 4, h: 2 })).toBe(false);
    expect(cropHasContent(data, 10, 2, { x: 0, y: 0, w: 4, h: 2 })).toBe(true);
  });
  it('scales font with oversized text and clamps to offset crop', () => {
    expect(fitPlacement({ x: 0, y: 0, w: 400, h: 40, fontSize: 20 }, { x: 50, y: 30, w: 200, h: 100 }))
      .toEqual({ x: 50, y: 30, w: 200, h: 20, fontSize: 10 });
    expect(fitPlacement({ x: 500, y: 500, w: 40, h: 20 }, { x: 50, y: 30, w: 200, h: 100 }))
      .toEqual({ x: 210, y: 110, w: 40, h: 20 });
  });
});
