import { describe, expect, it } from 'vitest';
import { signatureRange } from './signatureRange';

const bytes = new TextEncoder().encode('abc<01 aF>xyz!');
const contents = new Uint8Array([1, 175]);
describe('signature byte range structure', () => {
  it('recognizes the exact contents gap and later bytes', () => {
    expect(signatureRange(bytes, [0, 3, 10, 3], contents)).toEqual({ signedEnd: 13, coversFile: false });
    expect(signatureRange(bytes, [0, 3, 10, 4], contents)).toEqual({ signedEnd: 14, coversFile: true });
  });
  it('rejects invalid bounds, unrelated gaps and content', () => {
    for (const range of [[1, 3, 10, 3], [0, 3, 10, 5], [0, 4, 10, 3], [0, 3, 9, 3], [0, 3, 10, -1], [0, 3, 10, 1.5]]) {
      expect(signatureRange(bytes, range, contents)).toBeNull();
    }
    expect(signatureRange(bytes, [0, 3, 10, 3], new Uint8Array([1, 174]))).toBeNull();
  });
});
