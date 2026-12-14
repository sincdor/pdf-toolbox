import { describe, expect, it } from 'vitest';
import { fitPageWidth } from './editorZoom';

describe('fitPageWidth', () => {
  it('fits the widest page and respects zoom limits', () => {
    expect(fitPageWidth(624, [300, 600])).toBe(1);
    expect(fitPageWidth(100, [600])).toBe(0.3);
    expect(fitPageWidth(10000, [100])).toBe(4);
  });
  it('does not calculate a zoom without usable pages', () => {
    expect(fitPageWidth(320, [])).toBeNull();
    expect(fitPageWidth(320, [0])).toBeNull();
  });
});
