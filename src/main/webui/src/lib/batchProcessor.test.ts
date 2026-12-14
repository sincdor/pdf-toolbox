import { describe, expect, it } from 'vitest';
import { batchName, pageGroups } from './batchProcessor';
describe('batch naming and splitting', () => {
  it('expands templates and removes unsafe path separators', () => expect(batchName('{n}-{name}', '../a.pdf', 3)).toBe('3-.._a.pdf'));
  it('preserves page order and the final short group', () => expect(pageGroups([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]));
});
