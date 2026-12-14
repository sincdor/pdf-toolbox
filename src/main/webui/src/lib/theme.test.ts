import { describe, expect, it } from 'vitest';
import { parseTheme, storageChange, type Theme } from './theme';

describe('parseTheme', () => {
  it('accepts the three valid values', () => {
    for (const value of ['system', 'light', 'dark'] as const)
      expect(parseTheme(value)).toBe(value);
  });
  it('rejects unknown and missing values', () => {
    expect(parseTheme(null)).toBeNull();
    expect(parseTheme('')).toBeNull();
    expect(parseTheme('auto')).toBeNull();
  });
});

describe('storageChange', () => {
  // Regression: opening a link like "?theme=dark" used to overwrite the
  // stored preference (or clear it, for ?theme=system) without any explicit
  // user choice. A URL-forced theme must keep storage untouched.
  it('keeps the stored preference when the theme comes from the URL', () => {
    for (const theme of ['system', 'light', 'dark'] as const)
      expect(storageChange(true, theme)).toEqual({ op: 'keep' });
  });
  it('persists an explicit user choice', () => {
    expect(storageChange(false, 'light')).toEqual({ op: 'set', theme: 'light' });
    expect(storageChange(false, 'dark')).toEqual({ op: 'set', theme: 'dark' });
    expect(storageChange(false, 'system')).toEqual({ op: 'remove' });
  });
  it('switches back to persisting after a URL-forced visit (explicit user action)', () => {
    // Sequence of one hook session: page loads with ?theme=dark over a stored
    // 'light' preference, then the user explicitly picks 'light'.
    const forced: Theme = 'dark';
    expect(storageChange(true, forced)).toEqual({ op: 'keep' });
    expect(storageChange(false, 'light')).toEqual({ op: 'set', theme: 'light' });
  });
});
