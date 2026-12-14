import { CAP_HEIGHT, numberAnchor, pageNumberLabel, watermarkAnchor } from './decorations';
import type { Decorations } from './types';
import { mkCanvas } from './util';


const NUMBER_FONT = 'Helvetica, Arial, "Liberation Sans", sans-serif';
export const NUMBER_RGB = '#333333';

let mctx: CanvasRenderingContext2D | null = null;
const measure = (font: string, text: string) => {
  mctx ??= mkCanvas(1, 1).getContext('2d')!;
  mctx.font = font;
  return mctx.measureText(text).width;
};

/** Texto da marca d'água numa imagem (caracteres que a Helvetica não codifica), com margem para as hastes. Tamanhos em pontos. */
export function watermarkImage(text: string, fontSize: number, color: string, pxPerPt: number) {
  const font = `bold ${fontSize * pxPerPt}px ${NUMBER_FONT}`;
  const wPt = measure(font, text) / pxPerPt + fontSize * 0.2;
  const hPt = fontSize * 1.4;
  const c = mkCanvas(wPt * pxPerPt, hPt * pxPerPt);
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  // linha de base a (hPt - fontSize*CAP) / 2 + fontSize*CAP do topo, para as maiúsculas ficarem a meio
  const base = hPt / 2 + (fontSize * CAP_HEIGHT) / 2;
  ctx.fillText(text, fontSize * 0.1 * pxPerPt, base * pxPerPt);
  return { canvas: c, wPt, hPt };
}

/**
 * Modo digitalizado: desenha a marca d'água e a numeração no canvas da página (já rodada, `s` px por ponto).
 * `index`/`count` contam as páginas exportadas.
 */
export function drawDecorationsCanvas(ctx: CanvasRenderingContext2D, W: number, H: number, s: number, index: number, count: number, deco: Decorations | undefined, lang: 'pt' | 'en') {
  const wm = deco?.watermark;
  if (wm?.enabled && wm.text.trim()) {
    const text = wm.text.normalize('NFC');
    const font = `bold ${wm.fontSize * s}px ${NUMBER_FONT}`;
    const tw = measure(font, text) / s;
    const a = watermarkAnchor(W, H, wm.fontSize, tw, wm.angle);
    ctx.save();
    ctx.globalAlpha = wm.opacity;
    ctx.fillStyle = wm.color;
    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    ctx.translate(a.x * s, a.y * s);
    ctx.rotate((-a.angle * Math.PI) / 180);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  const pn = deco?.pageNumbers;
  const label = pn?.enabled ? pageNumberLabel(index, count, pn, lang) : null;
  if (pn && label) {
    const font = `${pn.fontSize * s}px ${NUMBER_FONT}`;
    const a = numberAnchor(pn.position, W, H, pn.fontSize, measure(font, label) / s);
    ctx.save();
    ctx.fillStyle = NUMBER_RGB;
    ctx.font = font;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(label, a.x * s, a.y * s);
    ctx.restore();
  }
}
