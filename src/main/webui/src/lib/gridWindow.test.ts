import { describe, expect, it } from 'vitest';
import { INITIAL_PAGE_LIMIT, PAGE_BATCH, hasMore, nextLimit } from './gridWindow';

describe('janela incremental da grelha', () => {
  it('cresce um lote de cada vez', () => {
    expect(nextLimit(0, 1000)).toBe(PAGE_BATCH);
    expect(nextLimit(PAGE_BATCH, 1000)).toBe(PAGE_BATCH * 2);
  });

  it('limita-se ao total', () => {
    expect(nextLimit(INITIAL_PAGE_LIMIT - 10, 60)).toBe(60);
    expect(nextLimit(70, 60)).toBe(60);
    expect(nextLimit(60, 60)).toBe(60);
    expect(nextLimit(0, 0)).toBe(0);
  });

  it('só indica mais páginas enquanto o limite não cobre o total', () => {
    expect(hasMore(0, 5)).toBe(true);
    expect(hasMore(5, 5)).toBe(false);
    expect(hasMore(9, 5)).toBe(false);
  });

  it('carrega sequencialmente até ao total (simulação de descer a grelha)', () => {
    const total = 300;
    let limit = INITIAL_PAGE_LIMIT;
    let calls = 0;
    while (hasMore(limit, total)) { limit = nextLimit(limit, total); calls++; }
    expect(limit).toBe(total);
    expect(calls).toBe(Math.ceil((total - INITIAL_PAGE_LIMIT) / PAGE_BATCH));
  });
});

describe('visible row window', () => {
  it('aligns to rows, overscans, and bounds mounted items while scrolling', async () => {
    const { gridWindow } = await import('./gridWindow');
    const first = gridWindow(201, 3, 200, 0, 600);
    const middle = gridWindow(201, 3, 200, 4000, 600);
    const last = gridWindow(201, 3, 200, 13000, 600);
    expect(first.start).toBe(0);
    expect(middle.start).toBe(54);
    expect(middle.end - middle.start).toBeLessThanOrEqual(21);
    expect(last.end).toBe(201);
    expect(last.after).toBe(0);
  });
});
