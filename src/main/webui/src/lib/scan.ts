import { mkCanvas } from './util';

export interface ScanOptions { dpi: number; gray: boolean; intensity: number }

/** Simula papel impresso e digitalizado: ligeiramente torto, desfocado, papel não branco, ruído e luz irregular. */
export function scanEffect(src: HTMLCanvasElement, o: { gray: boolean; k: number; rnd: () => number; s: number }) {
  const { gray, k, rnd, s } = o;
  const W = src.width, H = src.height;
  const c = mkCanvas(W, H);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + (rnd() - 0.5) * W * 0.006 * k, H / 2 + (rnd() - 0.5) * H * 0.004 * k);
  ctx.rotate(((rnd() - 0.5) * 2 * (0.7 * k) * Math.PI) / 180);
  const sc = 1 - 0.006 * k;
  ctx.scale(sc, sc);
  ctx.filter = `blur(${((0.25 + 0.5 * k) * s) / 2.78}px) contrast(${1 + 0.15 * k}) ${gray ? 'grayscale(1)' : `saturate(${1 - 0.2 * k})`}`;
  ctx.drawImage(src, -W / 2, -H / 2);
  ctx.restore();
  const id = ctx.getImageData(0, 0, W, H);
  const d = id.data;
  const ga = rnd() * Math.PI * 2, gx = Math.cos(ga), gy = Math.sin(ga);
  const tint = gray ? [246, 246, 246] : [250, 247, 240];
  const black = 18 * k, noiseAmp = 14 * k;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const light = 1 - 0.05 * k * ((x / W - 0.5) * gx + (y / H - 0.5) * gy + 0.5);
      const n = (rnd() - 0.5) * noiseAmp;
      for (let ch = 0; ch < 3; ch++) {
        const v = black + (d[i + ch] / 255) * (tint[ch] - black);
        d[i + ch] = v * light + n;
      }
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}
