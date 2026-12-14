import { describe, expect, it } from 'vitest';
import { PDFContext } from 'pdf-lib';
import { reversePredictor } from './imageFilters';

describe('PDF image predictors', () => {
  const c = PDFContext.create();
  it('reverses PNG filters using previous pixels and rows', () => {
    const params = c.obj({ Predictor: 15, Colors: 1, BitsPerComponent: 8, Columns: 3 });
    expect([...reversePredictor(Uint8Array.of(1,10,10,10, 4,5,5,5), params)]).toEqual([10,20,30,15,25,35]);
  });
  it('reverses TIFF differences for packed and multi-channel samples', () => {
    expect([...reversePredictor(Uint8Array.of(0xf0), c.obj({ Predictor: 2, Colors: 1, BitsPerComponent: 1, Columns: 8 }))]).toEqual([0xa0]);
    expect([...reversePredictor(Uint8Array.of(1,2,3,4,5,6), c.obj({ Predictor: 2, Colors: 3, Columns: 2 }))]).toEqual([1,2,3,5,7,9]);
  });
  it('rejects malformed predictor data', () => {
    expect(() => reversePredictor(Uint8Array.of(5,1), c.obj({ Predictor: 15 }))).toThrow();
  });
});
