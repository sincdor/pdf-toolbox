import { validCorners, type Point, type Quad } from './idCopy';

export const fullImage = (): Quad => [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
export function orderQuad(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / 4, cy = points.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const start = sorted.reduce((best, p, i) => p.x + p.y < sorted[best].x + sorted[best].y ? i : best, 0);
  return [...sorted.slice(start), ...sorted.slice(0, start)] as Quad;
}
export function landscape(q: Quad, width: number, height: number): boolean {
  const length = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  return length(q[0], q[1]) + length(q[3], q[2]) > length(q[0], q[3]) + length(q[1], q[2]);
}
/** Estimate width / height from the mean lengths of opposite edges. */
export function paperAspect(q: Quad, width: number, height: number): number {
  const length = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  return (length(q[0], q[1]) + length(q[3], q[2])) / (length(q[0], q[3]) + length(q[1], q[2]));
}

/** Fit a convex quadrilateral by progressively removing the least significant hull vertex. */
function fitQuad(points: Point[]): Quad | null {
  const cross = (a: Point, b: Point, c: Point) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const sorted = [...points].sort((a,b) => a.x-b.x || a.y-b.y);
  const half = (ps: Point[]) => { const hull: Point[] = []; for (const p of ps) { while (hull.length >= 2 && cross(hull[hull.length-2], hull[hull.length-1], p) <= 0) hull.pop(); hull.push(p); } return hull; };
  const hull = [...half(sorted).slice(0,-1), ...half(sorted.reverse()).slice(0,-1)];
  if (hull.length < 4) return null;
  while (hull.length > 4) {
    let index = 0, smallest = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const area = Math.abs(cross(hull[(i+hull.length-1)%hull.length], hull[i], hull[(i+1)%hull.length]));
      if (area < smallest) { smallest = area; index = i; }
    }
    hull.splice(index, 1);
  }
  return orderQuad(hull);
}
export function photoPaperSize(paper: 'a4' | 'letter' | 'auto', wide: boolean): [number, number] {
  const size: [number, number] = paper === 'letter' ? [612, 792] : [595.28, 841.89];
  return wide ? [size[1], size[0]] : size;
}
/** Center an image on a page without changing its proportions. */
export function fitOnPage(aspect: number, pageWidth: number, pageHeight: number) {
  const width = Math.min(pageWidth, pageHeight * aspect), height = width / aspect;
  return { x: (pageWidth-width)/2, y: (pageHeight-height)/2, width, height };
}
/** Local mean threshold, using an integral image. */
export function adaptiveThreshold(data: Uint8ClampedArray, w: number, h: number, radius = 20): void {
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; row += .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]; integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - radius), y0 = Math.max(0, y - radius), x1 = Math.min(w, x + radius + 1), y1 = Math.min(h, y + radius + 1), stride = w + 1;
    const mean = (integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0]) / ((x1 - x0) * (y1 - y0));
    const i = (y * w + x) * 4, gray = .299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2], v = gray < mean * .85 ? 0 : 255;
    data[i] = data[i + 1] = data[i + 2] = v;
  }
}
/** Blur, threshold gradients, and select the largest plausible connected edge quadrilateral. */
export function detectPaper(data: Uint8ClampedArray, w: number, h: number): Quad {
  const gray = new Float32Array(w * h), blur = new Float32Array(w * h), edges = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = .299 * data[i * 4] + .587 * data[i * 4 + 1] + .114 * data[i * 4 + 2];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += gray[(y + dy) * w + x + dx]; blur[y * w + x] = s / 9; }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) if (Math.abs(blur[y*w+x+1]-blur[y*w+x-1]) + Math.abs(blur[(y+1)*w+x]-blur[(y-1)*w+x]) > 25) edges[y*w+x] = 1;
  let bestArea = 0, best = fullImage();
  for (let i = 0; i < edges.length; i++) if (edges[i]) {
    const stack = [i], points: Point[] = []; edges[i] = 0;
    while (stack.length) { const n = stack.pop()!, x = n % w, y = Math.floor(n / w); points.push({ x: x / (w - 1), y: y / (h - 1) }); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy, j = yy*w+xx; if (xx >= 0 && xx < w && yy >= 0 && yy < h && edges[j]) { edges[j] = 0; stack.push(j); } } }
    if (points.length < 30) continue;
    const q = fitQuad(points);
    if (!q) continue;
    const area = Math.abs(q.reduce((s,p,k) => s + p.x*q[(k+1)%4].y - p.y*q[(k+1)%4].x, 0)) / 2;
    if (validCorners(q) && area > .12 && area > bestArea) { bestArea = area; best = q; }
  }
  return best;
}
