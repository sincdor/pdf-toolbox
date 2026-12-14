import { describe, expect, it } from 'vitest';
import { touchTapMoved } from './touchTap';

describe('touch placement', () => {
  it('accepts a stationary tap and small finger movement', () => {
    expect(touchTapMoved(20, 30, 20, 30)).toBe(false);
    expect(touchTapMoved(20, 30, 26, 38)).toBe(false);
  });
  it('rejects a scrolling gesture in either direction', () => {
    expect(touchTapMoved(20, 30, 20, 41)).toBe(true);
    expect(touchTapMoved(20, 30, 9, 30)).toBe(true);
  });
});
