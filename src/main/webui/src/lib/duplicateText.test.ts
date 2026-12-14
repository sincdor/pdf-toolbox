import { describe, expect, it, vi } from 'vitest';
import { duplicateSourceText } from './duplicateText';
import type { Doc, Source, Sources } from './types';

describe('duplicate text privacy', () => {
  it('never extracts source text from a sensitive source or an identical copy', async () => {
    const read = vi.fn();
    const page = { id: 'p', src: 'copy', index: 0, rot: 0 } as const;
    const doc: Doc = { pages: [page], placements: [], sensitiveSources: ['s'] };
    const source = (id: string) => ({ id, bytes: new Uint8Array([1, 2]), pdf: { getPage: read } }) as unknown as Source;
    const sources: Sources = new Map([['s', source('s')], ['copy', source('copy')]]);
    expect(await duplicateSourceText(doc, page, sources)).toBeUndefined();
    expect(await duplicateSourceText({ ...doc, sensitiveSources: [] }, { ...page, crop: { x: 0, y: 0, w: 1, h: 1 } }, sources)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });
});
