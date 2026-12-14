type Rect = { x: number; y: number; w: number; h: number };

/** Move or resize within the displayed page bounds, in PDF points. */
export function keyboardPlacement(p: Rect, pageW: number, pageH: number, dx: number, dy: number, large: boolean, resize: boolean): Rect {
  const step = large ? 10 : 1;
  if (resize) return { ...p, w: Math.max(1, Math.min(pageW - p.x, p.w + dx * step)), h: Math.max(1, Math.min(pageH - p.y, p.h + dy * step)) };
  return { ...p, x: Math.max(0, Math.min(pageW - p.w, p.x + dx * step)), y: Math.max(0, Math.min(pageH - p.h, p.y + dy * step)) };
}
