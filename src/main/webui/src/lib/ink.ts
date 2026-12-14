import type { InkColor, InkStyle } from './types';
import { clamp, mkCanvas, mulberry32, vnoise } from './util';
import { AppError } from './errors';

/** Cores das canetas; os nomes estão nas traduções (t.ink). */
export const INK_COLORS: Record<InkColor, { rgb: [number, number, number] }> = {
  blue: { rgb: [22, 42, 135] },
  black: { rgb: [30, 30, 36] },
  navy: { rgb: [14, 30, 88] },
  gel: { rgb: [12, 12, 14] },
};

/**
 * Converte uma imagem (fotografia, scan, PNG ou desenho) numa máscara de tinta:
 * preto com alfa = quantidade de tinta, recortada à volta do traço.
 * Em fotografias o papel é estimado localmente, para aguentar sombras e luz irregular.
 */
export function extractInk(src: HTMLImageElement | HTMLCanvasElement): HTMLCanvasElement {
  const iw = (src as HTMLImageElement).naturalWidth || src.width;
  const ih = (src as HTMLImageElement).naturalHeight || src.height;
  const sc = Math.min(1, 1400 / Math.max(iw, ih));
  const w = Math.round(iw * sc), h = Math.round(ih * sc);
  const c = mkCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  let transparent = 0;
  for (let i = 0; i < n; i++) {
    L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    A[i] = d[i * 4 + 3] / 255;
    if (d[i * 4 + 3] < 250) transparent++;
  }
  const alpha = new Float32Array(n);
  if (transparent > n * 0.02) {
    alpha.set(A); // PNG já transparente: a tinta é a parte opaca
  } else {
    const cell = 24, gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
    const bg = new Float32Array(gw * gh);
    const buf: number[] = [];
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      buf.length = 0;
      for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y++)
        for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x++) buf.push(L[y * w + x]);
      buf.sort((a, b) => a - b);
      bg[gy * gw + gx] = buf[Math.floor(buf.length * 0.9)];
    }
    const bg2 = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      let m = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++)
        m = Math.max(m, bg[clamp(gy + oy, 0, gh - 1) * gw + clamp(gx + ox, 0, gw - 1)]);
      bg2[gy * gw + gx] = m;
    }
    const ink = Float32Array.from(L).sort()[Math.floor(n * 0.005)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = clamp(x / cell - 0.5, 0, gw - 1), fy = clamp(y / cell - 0.5, 0, gh - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const b = (bg2[y0 * gw + x0] * (1 - tx) + bg2[y0 * gw + x1] * tx) * (1 - ty)
        + (bg2[y1 * gw + x0] * (1 - tx) + bg2[y1 * gw + x1] * tx) * ty;
      const paper = b - Math.max(10, (b - ink) * 0.14);
      const v = clamp((paper - L[y * w + x]) / Math.max(12, paper - ink), 0, 1);
      alpha[y * w + x] = v * v * (3 - 2 * v);
    }
  }
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (alpha[y * w + x] > 0.1) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) throw new AppError((t) => t.errors.noInk);
  const pad = 4;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const ow = maxX - minX + 1, oh = maxY - minY + 1;
  const out = mkCanvas(ow, oh);
  const octx = out.getContext('2d')!;
  const od = octx.createImageData(ow, oh);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++)
    od.data[(y * ow + x) * 4 + 3] = Math.round(alpha[(y + minY) * w + (x + minX)] * 255);
  octx.putImageData(od, 0, 0);
  return out;
}

export interface InkRenderOptions extends InkStyle { seed: number; pxPerPt: number }

/** Recolore a máscara como tinta de caneta: pressão variável, falhas, grão e absorção no papel. */
export function renderInk(mask: CanvasImageSource, wPx: number, hPx: number, o: InkRenderOptions): HTMLCanvasElement {
  const c = mkCanvas(wPx, hPx);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mask, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  const [R, G, B] = (INK_COLORS[o.color] ?? INK_COLORS.blue).rgb;
  const v = o.variation / 100;
  const gamma = 1.7 - 1.2 * (o.pressure / 100);
  const rnd = mulberry32(o.seed);
  const W = c.width, H = c.height, ref = Math.max(W, H);
  const f1 = 7 / ref, f2 = 26 / ref; // independentes da resolução: pré-visualização = exportação
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let a = d[i + 3] / 255;
    if (a === 0) continue;
    a = Math.pow(a, gamma);
    const n1 = vnoise(x * f1, y * f1, o.seed);
    const n2 = vnoise(x * f2, y * f2, o.seed + 17);
    const dens = 1 - v * (0.38 * n1 + 0.32 * Math.max(0, n2 - 0.45) * 1.8 + 0.18 * rnd());
    a = clamp(a * dens, 0, 1);
    const shade = 1 - 0.25 * (n1 - 0.5) * v;
    d[i] = clamp(R * shade, 0, 255);
    d[i + 1] = clamp(G * shade, 0, 255);
    d[i + 2] = clamp(B * shade, 0, 255);
    d[i + 3] = Math.round(a * 0.94 * 255);
  }
  ctx.putImageData(id, 0, 0);
  const out = mkCanvas(c.width, c.height);
  const octx = out.getContext('2d')!;
  octx.filter = `blur(${Math.max(0.3, 0.45 * o.pxPerPt)}px)`;
  octx.globalAlpha = 0.9;
  octx.drawImage(c, 0, 0);
  octx.filter = 'none';
  octx.globalAlpha = 0.8;
  octx.drawImage(c, 0, 0);
  return out;
}
