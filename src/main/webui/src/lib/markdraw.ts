import { renderInk } from './ink';
import { BASELINE, FONT_STACKS, isText, kindOf, layoutText, STAMP_FONT, STAMP_RGB, stampLabel } from './marks';
import { mkCanvas, mulberry32, vnoise } from './util';
import type { Placement } from './types';

/** Máscara (preto com alfa) de um ✓ ou ✗ desenhado à mão, estável para a mesma semente. */
export function markMask(kind: 'check' | 'cross', w: number, h: number, seed: number): HTMLCanvasElement {
  const c = mkCanvas(w, h);
  const ctx = c.getContext('2d')!;
  const r = mulberry32(seed);
  const j = (a = 0.04) => (r() - 0.5) * 2 * a;
  const m = Math.min(c.width, c.height);
  const P = (x: number, y: number): [number, number] => [(x + j()) * c.width, (y + j()) * c.height];
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (pts: [number, number][]) => {
    ctx.lineWidth = m * (0.1 + r() * 0.03);
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    ctx.lineTo(...pts[pts.length - 1]);
    ctx.stroke();
  };
  if (kind === 'check') {
    stroke([P(0.14, 0.55), P(0.27, 0.66), P(0.38, 0.82), P(0.6, 0.45), P(0.88, 0.14)]);
  } else {
    stroke([P(0.18, 0.18), P(0.5, 0.5), P(0.82, 0.82)]);
    stroke([P(0.82, 0.2), P(0.5, 0.5), P(0.2, 0.8)]);
  }
  return c;
}

/** Desenha o texto de um placement (cor opaca) num canvas de wPx×hPx. */
export function textCanvas(p: Placement, wPx: number, hPx: number, rgb: string): HTMLCanvasElement {
  const style = p.style ?? 'typed';
  const fs = p.fontSize ?? 14;
  const c = mkCanvas(wPx, hPx);
  const ctx = c.getContext('2d')!;
  const k = c.width / p.w;
  const lay = layoutText(p.text ?? '', fs, () => 0);
  ctx.fillStyle = rgb;
  ctx.font = `${fs * k}px ${FONT_STACKS[style]}`;
  ctx.textBaseline = 'alphabetic';
  lay.lines.forEach((line, i) => ctx.fillText(line, lay.pad * k, (lay.pad + i * lay.lh + BASELINE * fs) * k));
  return c;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Carimbo de borracha: moldura dupla de cantos redondos e texto em maiúsculas a negrito, na cor da tinta,
 * com falhas e manchas de tinta gasta (ruído estável para a mesma semente).
 */
export function renderStamp(p: Placement, wPx: number, hPx: number): HTMLCanvasElement | null {
  const label = stampLabel(p.stampText ?? '');
  if (!label) return null;
  const c = mkCanvas(wPx, hPx);
  const W = c.width, H = c.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  const lw = H * 0.06;
  roundRectPath(ctx, lw / 2, lw / 2, W - lw, H - lw, H * 0.2);
  ctx.lineWidth = lw;
  ctx.stroke();
  const inset = H * 0.13;
  roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, H * 0.12);
  ctx.lineWidth = Math.max(1, H * 0.02);
  ctx.stroke();
  ctx.font = `bold 100px ${STAMP_FONT}`;
  const tw100 = ctx.measureText(label).width || 1;
  const fs = Math.min(H * 0.5, ((W - H * 0.85) / tw100) * 100);
  ctx.font = `bold ${fs}px ${STAMP_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W / 2, H / 2 + fs * 0.04);

  // tinta gasta: manchas largas + textura fina + grão, que tiram tinta nalguns pontos
  const [r, g, b] = STAMP_RGB[p.stampColor ?? 'red'];
  const rnd = mulberry32(p.seed + 17);
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const big = Math.max(4, H * 0.14), fine = Math.max(2, H * 0.03);
  const smooth = (a: number, bb: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (bb - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const a = d[i + 3];
      if (!a) continue;
      const wear = 0.5 * vnoise(x / big, y / big, p.seed) + 0.32 * vnoise(x / fine, y / fine, p.seed + 1) + 0.18 * rnd();
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
      d[i + 3] = a * smooth(0.24, 0.46, wear) * (0.82 + 0.18 * vnoise(x / (big * 3), y / (big * 3), p.seed + 2));
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Tinta de uma marca que não depende de assinaturas guardadas. */
export function renderMarkInk(p: Placement, pxPerPt: number, rgb: string): HTMLCanvasElement | null {
  const kind = kindOf(p);
  const wPx = p.w * pxPerPt, hPx = p.h * pxPerPt;
  if (kind === 'stamp') return renderStamp(p, wPx, hPx);
  if (kind === 'check' || kind === 'cross') {
    return renderInk(markMask(kind, 256, Math.max(8, 256 * (p.h / p.w)), p.seed), wPx, hPx, { ...p, pxPerPt });
  }
  if (!isText(p) || !(p.text ?? '').trim()) return null;
  if ((p.style ?? 'typed') === 'typed') return textCanvas(p, wPx, hPx, rgb);
  return renderInk(textCanvas(p, wPx, hPx, '#000'), wPx, hPx, { ...p, pxPerPt });
}
