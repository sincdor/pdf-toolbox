import { describe, expect, it } from 'vitest';
import { duplicateBatchRecipe, isBatchRecipe, isRecipe, type Recipe } from './recipes';

const recipe = (operations: unknown[]) => ({ version: 1, name: 'Archive', operations });
describe('recipe validation', () => {
  it('accepts supported data-only operations', () => {
    expect(isRecipe(recipe([{ id: 'stripMetadata', params: {} }, { id: 'watermark', params: { text: 'Copy', opacity: 0.5 } }, { id: 'export', params: { mode: 'vector' } }]))).toBe(true);
  });
  it('validates batch rotation, protection, rename and splitting without storing passwords', () => {
    expect(isRecipe(recipe([
      { id: 'rotate', params: { degrees: 270 } }, { id: 'protect', params: {} },
      { id: 'rename', params: { pattern: '{name}_{index}' } }, { id: 'split', params: { pagesPerFile: 2 } },
    ]))).toBe(true);
    for (const op of [
      { id: 'rotate', params: { degrees: 45 } }, { id: 'protect', params: { password: 'secret' } },
      { id: 'rename', params: { pattern: '../secret' } }, { id: 'split', params: { pagesPerFile: 0 } },
      { id: 'split', params: { pagesPerFile: 1.5 } },
    ]) expect(isRecipe(recipe([op]))).toBe(false);
  });
  it('rejects unknown keys, operations and malformed parameters', () => {
    for (const op of [
      { id: 'execute', params: {} }, { id: 'stripMetadata', params: { script: 'x' } },
      { id: 'ocr', params: { language: 'other' } }, { id: 'sizeTarget', params: { bytes: Infinity } },
      { id: 'removeBlank', params: { threshold: -1 } }, { id: 'pageNumbers', params: { startAt: 1.5 } },
      { id: 'export', params: { mode: 'vector' }, extra: true },
    ]) expect(isRecipe(recipe([op]))).toBe(false);
    expect(isRecipe({ ...recipe([{ id: 'stripMetadata', params: {} }]), extra: true })).toBe(false);
    expect(isRecipe(recipe([]))).toBe(false);
  });
  it('bounds imported names and operation counts', () => {
    expect(isRecipe({ ...recipe([]), name: 'x'.repeat(121) })).toBe(false);
    expect(isRecipe(recipe(Array.from({ length: 33 }, () => ({ id: 'stripMetadata', params: {} }))))).toBe(false);
  });
});

it('rejects batch sequences that cannot be executed in their stated order', async () => {
  const op = (id: string, params: object) => ({ id, params });
  const split = op('split', { pagesPerFile: 2 }), compress = op('compress', { level: 'light' });
  const protect = op('protect', {}), rotate = op('rotate', { degrees: 90 });
  const watermark = op('watermark', { text: 'COPY', opacity: 0.5 });
  expect(isBatchRecipe(recipe([rotate, watermark, op('removeBlank', { threshold: 0.002 }), split, compress, protect]))).toBe(true);
  const numbers = op('pageNumbers', { startAt: 1 });
  expect(isBatchRecipe(recipe([numbers, split]))).toBe(true);
  expect(isBatchRecipe(recipe([split, numbers]))).toBe(true);
  for (const ops of [[split, split], [compress, split], [protect, compress], [split, rotate], [watermark, rotate], [compress, compress]]) {
    expect(isBatchRecipe(recipe(ops))).toBe(false);
  }
});

it('duplicates a maximum-length name into a valid recipe that survives JSON round trips', () => {
  const original: Recipe = { version: 1, name: 'x'.repeat(120), operations: [{ id: 'split', params: { pagesPerFile: 2 } }] };
  const copy = duplicateBatchRecipe(original, 'copy');
  expect(copy.name).toHaveLength(120);
  expect(copy.name.endsWith(' (copy)')).toBe(true);
  expect(isBatchRecipe(JSON.parse(JSON.stringify(copy)))).toBe(true);
});
