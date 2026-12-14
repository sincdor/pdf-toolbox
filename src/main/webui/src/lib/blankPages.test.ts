import { describe, expect, it } from 'vitest';
import { forEachBlankPage, blankCandidates, blanknessScore } from './blankPages';

const width = 100, height = 100;
function white() { return new Uint8ClampedArray(width * height * 4).fill(255); }
function pixel(data: Uint8ClampedArray, x: number, y: number, value: number) {
  const i = (y * width + x) * 4;
  data[i] = data[i + 1] = data[i + 2] = value;
}

describe('blanknessScore', () => {
  it('scores white pages and isolated speckles as blank', () => {
    const data = white();
    expect(blanknessScore(data, width, height)).toBe(0);
    for (let x = 10; x < 90; x += 10) pixel(data, x, 50, 100);
    expect(blanknessScore(data, width, height)).toBe(0);
  });
  it('detects faint connected text', () => {
    const data = white();
    for (let x = 20; x < 70; x++) for (let y = 40; y < 43; y++) pixel(data, x, y, 230);
    expect(blanknessScore(data, width, height)).toBeGreaterThan(0.01);
  });
  it('ignores a shadow in the border margin', () => {
    const data = white();
    for (let y = 0; y < height; y++) for (let x = 0; x < 3; x++) pixel(data, x, y, 80);
    expect(blanknessScore(data, width, height)).toBe(0);
  });
});

describe('blankCandidates', () => {
  it('uses the inclusive threshold and never selects marked pages', () => {
    const pages = [{ id: 'a', score: 0, hasPlacements: false }, { id: 'b', score: 0.002, hasPlacements: false }, { id: 'c', score: 0, hasPlacements: true }, { id: 'd', score: 0.003, hasPlacements: false }];
    expect([...blankCandidates(pages, 0.002)]).toEqual(['a', 'b']);
    expect([...blankCandidates(pages, 0)]).toEqual(['a']);
    expect([...blankCandidates(pages, 0.004)]).toEqual(['a', 'b', 'd']);
  });
});

it('allows cancellation during a large batch of synthetic pages', async () => {
  const controller = new AbortController();
  const pages = Array.from({ length: 1000 }, (_, i) => ({ id: String(i), src: null }));
  const seen: string[] = [];
  const task = forEachBlankPage(pages, controller.signal, page => {
    seen.push(page.id);
    if (seen.length === 1) setTimeout(() => controller.abort(), 0);
  });
  await expect(task).rejects.toBeDefined();
  expect(seen).toEqual(['0']);
});
