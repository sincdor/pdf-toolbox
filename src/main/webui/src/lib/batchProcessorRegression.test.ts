import { describe, expect, it, vi } from 'vitest';
import type { Source } from './types';

const mocks = vi.hoisted(() => ({ build: vi.fn(), compress: vi.fn(), load: vi.fn() }));
vi.mock('./build', () => ({ buildPdf: mocks.build }));
vi.mock('./compress', () => ({ compressPdf: mocks.compress }));
vi.mock('./sources', () => ({ loadSourceFromFile: mocks.load }));
import { makeBatchProcessor } from './batchProcessor';

describe('batch processor reports', () => {
  it.each([true, false])('numbers split output in operation order (numbers first: %s)', async numbersFirst => {
    const source = { id: 's', encrypted: false, pages: Array.from({ length: 5 }, () => ({ view: [0, 0, 10, 10], rotate: 0 })) } as unknown as Source;
    mocks.load.mockResolvedValue(source);
    const starts: number[] = [];
    mocks.build.mockImplementation(async doc => { starts.push(doc.decorations.pageNumbers.startAt); return new Uint8Array([1]); });
    const p = makeBatchProcessor({ lang: 'en', password: '', operationCount: 2, index: () => 0, review: async () => new Set(), progress: () => {} });
    const signal = new AbortController().signal;
    const s = await p.open({ name: 'a.pdf' } as File, signal);
    const numbers = { id: 'pageNumbers' as const, params: { startAt: 7 } };
    const split = { id: 'split' as const, params: { pagesPerFile: 2 } };
    for (const op of numbersFirst ? [numbers, split] : [split, numbers]) await p.apply(s, op, signal);
    const result = await p.finish(s, signal);
    expect(starts).toEqual(numbersFirst ? [7, 9, 11] : [7, 7, 7]);
    expect(result.output).toHaveLength(3);
  });
  it('forwards form warnings and compression progress and completes the file', async () => {
    const source = { id: 's', encrypted: false, pages: [{ view: [0, 0, 10, 10], rotate: 0 }], destroy: vi.fn() } as unknown as Source;
    mocks.load.mockResolvedValue(source);
    mocks.build.mockImplementation(async (_doc, _pages, _sources, opts) => { opts.warnings.push({ field: 'name', kind: 'replaced' }); return new Uint8Array([1]); });
    mocks.compress.mockImplementation(async (bytes, _level, _recode, progress) => { progress(1, 2); progress(2, 2); return { bytes, keptOriginal: true }; });
    const progress: number[] = [];
    const p = makeBatchProcessor({ lang: 'en', password: '', operationCount: 1, index: () => 0, review: async () => new Set(), progress: (n, total) => progress.push(n / total) });
    const signal = new AbortController().signal;
    const s = await p.open({ name: 'a.pdf' } as File, signal);
    await p.apply(s, { id: 'compress', params: { level: 'balanced' } }, signal);
    const result = await p.finish(s, signal);
    expect(result.warnings).toEqual([{ field: 'name', kind: 'replaced' }, { kind: 'compression' }]);
    expect(progress.some(n => n > 2 / 3 && n < 1)).toBe(true);
    expect(progress.at(-1)).toBe(1);
    await p.release(s);
  });
});
