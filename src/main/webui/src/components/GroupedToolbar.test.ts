import { describe, expect, it } from 'vitest';
import { fittingGroups } from './GroupedToolbar';
describe('toolbar overflow', () => {
  it('reserves overflow space and preserves group priority', () => {
    expect(fittingGroups(320, [100, 100, 100], 60, 5)).toBe(3);
    expect(fittingGroups(269, [100, 100, 100], 60, 5)).toBe(1);
    expect(fittingGroups(50, [100], 60)).toBe(0);
  });
  it('collapses progressively at desktop widths with reserved group space', () => {
    const widths = Array(6).fill(210);
    expect(fittingGroups(1800, widths, 80)).toBe(6);
    expect(fittingGroups(1150, widths, 80)).toBe(4);
    expect(fittingGroups(800, widths, 80)).toBe(3);
  });
});
