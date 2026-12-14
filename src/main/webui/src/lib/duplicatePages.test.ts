import { describe, expect, it } from 'vitest';
import { comparePages, fingerprint, groupDuplicates, suggestedDuplicates, measurePages, matchComparison } from './duplicatePages';

const image = (value = 255) => new Uint8ClampedArray(Array.from({ length: 16 * 16 }, () => [value, value, value, 255]).flat());
const page = (id: string, value = 255, marked = false) => fingerprint(id, image(value), 16, 16, marked);
describe('duplicate page fingerprints', () => {
  it('detects identical thumbnails and suggests keeping the first', () => {
    const groups = groupDuplicates([page('a'), page('b'), page('c', 255, true)], 0.5);
    expect(groups[0].confidence).toBe('verySimilar');
    expect([...suggestedDuplicates(groups)]).toEqual(['b']);
  });
  it('recognizes small visual differences but rejects different pages and dimensions', () => {
    expect(comparePages(page('a'), page('b', 253), 0.5)).toBe('similar');
    expect(comparePages(page('a'), page('c', 100), 1)).toBeNull();
    expect(comparePages(page('a'), fingerprint('d', new Uint8ClampedArray(9 * 8 * 4), 9, 8, false), 1)).toBeNull();
  });
  it('does not join a chain whose endpoints do not match', () => {
    expect(groupDuplicates([page('a', 255), page('b', 252), page('c', 249)], 0.5).map(g => g.pages.map(p => p.id))).toEqual([['a', 'b']]);
  });
  it('validates input and composites transparency over white', () => {
    expect(() => fingerprint('x', image(), 1, 1, false)).toThrow();
    const transparent = image(0); for (let i = 3; i < transparent.length; i += 4) transparent[i] = 0;
    expect(comparePages(page('a'), fingerprint('b', transparent, 16, 16, false), 0)).toBe('verySimilar');
  });
  it('rejects a blank page against a small content block at every sensitivity', () => {
    const w = 283, h = 400, blank = new Uint8ClampedArray(w * h * 4).fill(255), block = blank.slice();
    for (let y = 100; y < 110; y++) for (let x = 100; x < 150; x++) {
      const i = (y * w + x) * 4; block[i] = block[i + 1] = block[i + 2] = 0;
    }
    const a = fingerprint('a', blank, w, h, false), b = fingerprint('b', block, w, h, false);
    expect(comparePages(a, b, 0)).toBeNull();
    expect(comparePages(a, b, 1)).toBeNull();
    expect(suggestedDuplicates(groupDuplicates([a, b], 1)).size).toBe(0);
  });
  it('rejects differing extracted text even when thumbnails match', () => {
    const a = fingerprint('a', image(), 16, 16, false, 'Invoice 100');
    const b = fingerprint('b', image(), 16, 16, false, 'Invoice 900');
    expect(comparePages(a, b, 1)).toBeNull();
    expect(comparePages(a, fingerprint('c', image(), 16, 16, false, ' Invoice  100 '), 0)).toBe('verySimilar');
  });
  it('requires matching content evidence for identical confidence', () => {
    const a = fingerprint('a', image(), 16, 16, false, 'same', 'hash');
    const b = fingerprint('b', image(), 16, 16, false, 'same', 'hash');
    expect(comparePages(a, b, 0)).toBe('exact');
    expect(comparePages(a, { ...b, content: 'different' }, 0)).toBe('verySimilar');
    expect(comparePages(a, { ...b, marked: true }, 0)).toBe('verySimilar');
  });
  it('uses cached metrics consistently for each sensitivity', () => {
    const a = page('a'), b = page('b', 251), metrics = measurePages(a, b);
    expect(matchComparison(metrics, 0)).toBeNull();
    expect(matchComparison(metrics, 1)).toBe('similar');
    for (const level of [0, 0.5, 1]) expect(matchComparison(metrics, level)).toBe(comparePages(a, b, level));
  });

});
