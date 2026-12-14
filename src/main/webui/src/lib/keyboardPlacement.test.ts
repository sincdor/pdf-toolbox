import { expect, it } from 'vitest';
import { keyboardPlacement } from './keyboardPlacement';
it('moves and resizes by the chosen step within page bounds', () => {
  const p = { x: 10, y: 10, w: 20, h: 20 };
  expect(keyboardPlacement(p, 40, 40, 1, 0, false, false).x).toBe(11);
  expect(keyboardPlacement(p, 40, 40, 1, 0, true, false).x).toBe(20);
  expect(keyboardPlacement(p, 40, 40, 1, 0, true, true).w).toBe(30);
  expect(keyboardPlacement(p, 40, 40, 0, -1, true, true).h).toBe(10);
});
