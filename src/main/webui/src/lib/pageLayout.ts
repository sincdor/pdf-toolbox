import { A4, displayToPdf, norm } from './geometry';
import type { Box } from './types';

/** Rectangle in the displayed page, in points, with a top-left origin. */
export interface PageRect { x: number; y: number; w: number; h: number }

/** Axis-aligned displayed rectangle expressed in the source PDF's coordinates. */
export function cropToPdf(rect: PageRect, box: Box, rotation: number): Box {
  const a = displayToPdf(rect.x, rect.y, box, rotation);
  const b = displayToPdf(rect.x + rect.w, rect.y + rect.h, box, rotation);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

export function rotateCrop(rect: PageRect, width: number, height: number, delta: number): PageRect {
  let { x, y, w, h } = rect;
  for (let i = 0; i < norm(delta) / 90; i++) {
    [x, y, w, h] = [height - y - h, x, h, w];
    [width, height] = [height, width];
  }
  return { x, y, w, h };
}

/** Fit the displayed content inside A4, leaving a margin in points. */
export function fitA4(width: number, height: number, margin = 28.35) {
  const [w, h] = width > height ? [A4[1], A4[0]] : A4;
  const scale = Math.min((w - 2 * margin) / width, (h - 2 * margin) / height);
  return { width: w, height: h, scale, x: (w - width * scale) / 2, y: (h - height * scale) / 2 };
}

/** Find non-white pixels, compositing transparent pixels against white. Empty images return null. */
export function contentBounds(data: ArrayLike<number>, width: number, height: number, padding = 0): PageRect | null {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, alpha = data[i + 3] / 255;
    if (Math.min(data[i], data[i + 1], data[i + 2]) * alpha + 255 * (1 - alpha) >= 245) continue;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (right < 0) return null;
  left = Math.max(0, left - padding); top = Math.max(0, top - padding);
  right = Math.min(width, right + 1 + padding); bottom = Math.min(height, bottom + 1 + padding);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Apply margins while retaining at least a fifth of each dimension. */
export function safeCrop(width: number, height: number, margins: number[]): PageRect {
  const axis = (size: number, a: number, b: number) => {
    const sum = Math.max(0, a) + Math.max(0, b), scale = sum > size * .8 ? size * .8 / sum : 1;
    return [Math.max(0, a) * scale, Math.max(0, b) * scale];
  };
  const [left, right] = axis(width, margins[3], margins[1]);
  const [top, bottom] = axis(height, margins[0], margins[2]);
  return { x: left, y: top, w: width - left - right, h: height - top - bottom };
}

/** True when the retained rectangle contains a visible non-white pixel. */
export function cropHasContent(data: ArrayLike<number>, width: number, height: number, rect: PageRect): boolean {
  const left = Math.max(0, Math.ceil(rect.x)), top = Math.max(0, Math.ceil(rect.y));
  const right = Math.min(width, Math.floor(rect.x + rect.w)), bottom = Math.min(height, Math.floor(rect.y + rect.h));
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const i = (y * width + x) * 4, alpha = data[i + 3] / 255;
    if (Math.min(data[i], data[i + 1], data[i + 2]) * alpha + 255 * (1 - alpha) < 245) return true;
  }
  return false;
}

/** Fit a mark and its font into the visible page rectangle. */
export function fitPlacement<T extends { x: number; y: number; w: number; h: number; fontSize?: number }>(mark: T, bounds: PageRect): T {
  const scale = Math.min(1, bounds.w / mark.w, bounds.h / mark.h);
  const w = mark.w * scale, h = mark.h * scale;
  return { ...mark, w, h, ...(mark.fontSize === undefined ? {} : { fontSize: mark.fontSize * scale }),
    x: Math.max(bounds.x, Math.min(mark.x, bounds.x + bounds.w - w)),
    y: Math.max(bounds.y, Math.min(mark.y, bounds.y + bounds.h - h)) };
}
