/** Fit the widest page into the available viewer width. */
export function fitPageWidth(viewportWidth: number, pageWidths: number[]): number | null {
  if (!pageWidths.length || viewportWidth <= 0) return null;
  const widest = Math.max(...pageWidths);
  if (!Number.isFinite(widest) || widest <= 0) return null;
  return Math.max(0.3, Math.min(4, (viewportWidth - 24) / widest));
}
