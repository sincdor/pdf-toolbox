import { forEachCooperative } from './cooperative';

/** Fraction of the inner page occupied by connected, non-near-white pixels. */
export function blanknessScore(data: Uint8ClampedArray, width: number, height: number): number {
  const marginX = Math.floor(width * 0.03), marginY = Math.floor(height * 0.03);
  const dark = new Uint8Array(width * height);
  for (let y = marginY; y < height - marginY; y++) for (let x = marginX; x < width - marginX; x++) {
    const i = (y * width + x) * 4, alpha = data[i + 3] / 255;
    // Composite transparent pixels over the white PDF page.
    const luminance = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * alpha + 255 * (1 - alpha);
    if (luminance < 245) dark[y * width + x] = 1;
  }
  let count = 0;
  for (let y = marginY; y < height - marginY; y++) for (let x = marginX; x < width - marginX; x++) {
    const i = y * width + x;
    if (!dark[i]) continue;
    let neighbors = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && x + dx >= marginX && x + dx < width - marginX && y + dy >= marginY && y + dy < height - marginY) neighbors += dark[(y + dy) * width + x + dx];
    }
    if (neighbors >= 2) count++;
  }
  return count / Math.max(1, (width - 2 * marginX) * (height - 2 * marginY));
}

export interface BlankPageScore { id: string; score: number; hasPlacements: boolean }
/** Higher sensitivity accepts a larger fraction of content as blank. */
export function blankCandidates(pages: BlankPageScore[], threshold: number): Set<string> {
  return new Set(pages.filter((p) => !p.hasPlacements && p.score <= threshold).map((p) => p.id));
}

/** Yield between page previews, including synthetic pages that render synchronously. */
export function forEachBlankPage<T>(pages: Iterable<T>, signal: AbortSignal, analyze: (page: T) => void | Promise<void>): Promise<void> {
  return forEachCooperative(pages, signal, analyze);
}
