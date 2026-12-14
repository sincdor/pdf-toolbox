/** Insertion slot before or after a card, in document order. */
export function insertionIndex(index: number, x: number, left: number, width: number, count: number): number {
  return Math.max(0, Math.min(count, index + (x >= left + width / 2 ? 1 : 0)));
}
export const LONG_PRESS_MS = 300;
export const LONG_PRESS_SLOP = 10;
export function longPressCancelled(startX: number, startY: number, x: number, y: number): boolean {
  return Math.hypot(x - startX, y - startY) > LONG_PRESS_SLOP;
}

/** A pending touch can activate only while the original gesture remains single-finger. */
export function canActivateLongPress(startGeneration: number, generation: number, touches: number): boolean {
  return startGeneration === generation && touches === 1;
}
