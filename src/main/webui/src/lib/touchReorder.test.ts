import { describe, expect, it } from 'vitest';
import { insertionIndex, LONG_PRESS_MS, longPressCancelled, canActivateLongPress } from './touchReorder';
describe('touch reordering', () => {
  it('chooses and clamps insertion slots around a card midpoint', () => {
    expect(insertionIndex(2, 49, 0, 100, 4)).toBe(2);
    expect(insertionIndex(2, 50, 0, 100, 4)).toBe(3);
    expect(insertionIndex(4, 100, 0, 100, 4)).toBe(4);
  });
  it('rejects activation after a second finger or a changed gesture', () => {
    expect(canActivateLongPress(0, 0, 1)).toBe(true);
    expect(canActivateLongPress(0, 0, 2)).toBe(false);
    expect(canActivateLongPress(0, 1, 1)).toBe(false);
  });
  it('waits 300 ms and cancels when movement exceeds the slop', () => {
    expect(LONG_PRESS_MS).toBe(300);
    expect(longPressCancelled(0, 0, 6, 8)).toBe(false);
    expect(longPressCancelled(0, 0, 7, 8)).toBe(true);
  });
});
