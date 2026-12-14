import { expect, it } from 'vitest';
import { isSafeComparisonSource } from './compareSafety';
import type { Doc, Source } from './types';

it('excludes redacted sources, persistent sensitive sources, and identical reuploads', () => {
  const source = (id: string, bytes: number[]) => ({ id, bytes: new Uint8Array(bytes) }) as Source;
  const a = source('a', [1, 2]), b = source('b', [3]), copy = source('copy', [1, 2]);
  const doc = { pages: [{ id: 'p', src: 'a', index: 0, rot: 0 }], placements: [{ pageId: 'p', kind: 'redact' }], sensitiveSources: ['b'] } as Doc;
  const sources = new Map([[a.id, a], [b.id, b]]);
  expect(isSafeComparisonSource(a, doc, sources)).toBe(false);
  expect(isSafeComparisonSource(b, doc, sources)).toBe(false);
  expect(isSafeComparisonSource(copy, doc, sources)).toBe(false);
  expect(isSafeComparisonSource(source('other', [1, 3]), doc, sources)).toBe(true);
});

it('rejects original image bytes even when the workspace holds a converted PDF', async () => {
  const { inputFingerprint, isSafeInput } = await import('./compareSafety');
  const image = new Uint8Array([1, 2, 3]);
  const source = { id: 'img', name: 'photo.png', bytes: new Uint8Array([9]), originalFingerprint: await inputFingerprint(image) } as Source;
  const doc = { pages: [], placements: [], sensitiveSources: ['img'] } as Doc;
  const sources = new Map([['img', source]]);
  expect(await isSafeInput(image, true, doc, sources)).toBe(false);
  expect(await isSafeInput(new Uint8Array([1, 2, 4]), true, doc, sources)).toBe(true);
  sources.set('img', { ...source, originalFingerprint: undefined });
  expect(await isSafeInput(image, true, doc, sources)).toBe(false);
});
