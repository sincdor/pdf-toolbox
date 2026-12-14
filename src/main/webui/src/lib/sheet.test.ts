import { describe, expect, it } from 'vitest';
import { shouldDismissSheet } from './sheet';
describe('sheet dismissal', () => {
  it('requires a deliberate downward swipe', () => {
    expect(shouldDismissSheet(10, 100)).toBe(true);
    expect(shouldDismissSheet(70, 90)).toBe(false);
    expect(shouldDismissSheet(0, 80)).toBe(false);
    expect(shouldDismissSheet(0, -100)).toBe(false);
  });
});
