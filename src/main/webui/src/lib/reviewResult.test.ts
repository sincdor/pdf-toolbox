import { describe, expect, it } from 'vitest';
import { comparisonReport, remainingPageIds } from './reviewResult';

describe('review results', () => {
  it('preserves page order and excludes selected pages', () => {
    expect(remainingPageIds([{ id: 'a' }, { id: 'b' }, { id: 'c' }], new Set(['b']))).toEqual(['a', 'c']);
  });
  it('includes text changes and visual and missing-page status', () => {
    expect(comparisonReport([{ diff: [{ kind: 'remove', text: 'old' }, { kind: 'add', text: 'new' }], visualChanged: true, missing: true }], { page: n => `Page ${n}`, visualChanged: 'Changed', visualSame: 'Same', missing: 'Missing' })).toBe('Page 1\nMissing\nChanged\n- old\n+ new\n');
  });
});
