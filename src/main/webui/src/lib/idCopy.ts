import { A4 } from './geometry';

export type Point = { x: number; y: number };
export type Quad = [Point, Point, Point, Point];
export const fallbackCorners = (): Quad => [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }];

/** Projective transform from four corresponding points, with h[8] fixed at 1. */
export function homography(from: Quad, to: Quad): number[] {
  const rows: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], u = to[i].x, v = to[i].y;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let pivot = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
    if (Math.abs(rows[pivot][c]) < 1e-10) throw new Error('Degenerate quadrilateral');
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    const n = rows[c][c]; for (let j = c; j <= 8; j++) rows[c][j] /= n;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = rows[r][c]; for (let j = c; j <= 8; j++) rows[r][j] -= f * rows[c][j]; }
  }
  return [...rows.map((r) => r[8]), 1];
}
export function mapPoint(h: number[], p: Point): Point {
  const d = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / d, y: (h[3] * p.x + h[4] * p.y + h[5]) / d };
}
/** Contrast edges, grouped by quadrant; reject weak or implausible detections. */
export function detectCorners(data: Uint8ClampedArray, w: number, h: number): Quad {
  const best = [0, 0, 0, 0], points: Point[] = [];
  const gray = (x: number, y: number) => { const i = (y * w + x) * 4; return .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]; };
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const score = Math.abs(gray(x + 1, y) - gray(x - 1, y)) + Math.abs(gray(x, y + 1) - gray(x, y - 1));
    const q = y < h / 2 ? (x < w / 2 ? 0 : 1) : (x < w / 2 ? 3 : 2);
    // Prefer edges near the outside of each quadrant, approximating card corners.
    const weight = score * (0.3 + Math.abs(x / w - .5) + Math.abs(y / h - .5));
    if (weight > best[q]) { best[q] = weight; points[q] = { x: x / (w - 1), y: y / (h - 1) }; }
  }
  if (best.some((n) => n < 35) || points.length !== 4 || points[1].x - points[0].x < .25 || points[3].y - points[0].y < .2 || !validCorners(points as Quad)) return fallbackCorners();
  return points as Quad;
}
export function validCorners(q: Quad): boolean {
  const cross = q.map((p, i) => { const b = q[(i + 1) % 4], c = q[(i + 2) % 4]; return (b.x - p.x) * (c.y - b.y) - (b.y - p.y) * (c.x - b.x); });
  return cross.every((v) => v > .0001);
}
export const cardLayout = () => {
  const mm = 72 / 25.4, width = 85.6 * mm, height = 54 * mm, gap = 12 * mm;
  return { page: A4, width, height, x: (A4[0] - width) / 2, y: [(A4[1] + gap) / 2, (A4[1] - gap) / 2 - height] };
};
export function watermarkText(lang: 'pt' | 'en', purpose: string, date: Date): string {
  const prefix = lang === 'pt' ? 'Cópia para efeitos de' : 'Copy for';
  return `${prefix} ${purpose.trim()} — ${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}
