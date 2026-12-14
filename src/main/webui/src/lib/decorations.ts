import { displayToPdf, norm } from './geometry';
import type { Box, Decorations, NumberFormat, NumberPosition, PageNumbers, Watermark } from './types';

export const DEFAULT_PAGE_NUMBERS: PageNumbers = {
  enabled: true, position: 'bottom-center', format: 'n', startAt: 1, skipFirst: false, fontSize: 10,
};
export const DEFAULT_WATERMARK: Watermark = {
  enabled: true, text: '', opacity: 0.2, angle: 45, fontSize: 90, color: '#808080',
};

/** Distância da margem da página ao texto da numeração, em pontos. */
export const NUMBER_MARGIN = 28;
/** Altura aproximada das maiúsculas da Helvetica, em múltiplos do corpo da letra. */
export const CAP_HEIGHT = 0.72;

export const decoActive = (d: Decorations | undefined) => ({
  numbers: !!d?.pageNumbers?.enabled,
  watermark: !!d?.watermark?.enabled && !!d.watermark.text.trim(),
});

export const NUMBER_FORMATS: NumberFormat[] = ['n', 'n-of-total', 'page-n', 'page-n-of-total'];
export const NUMBER_POSITIONS: NumberPosition[] = ['bottom-center', 'bottom-right', 'bottom-left', 'top-center', 'top-right', 'top-left'];

/**
 * Texto da numeração para a página `index` (0-based) de um conjunto de `count` páginas exportadas, ou null se não leva número.
 * A contagem é sempre sobre as páginas exportadas: exportar uma seleção numera 1..k.
 * Com `skipFirst` a primeira página fica sem número mas conta (a segunda mostra startAt+1).
 * O total é o último número atribuído (startAt + count - 1).
 */
export function pageNumberLabel(index: number, count: number, pn: PageNumbers, lang: 'pt' | 'en'): string | null {
  if (pn.skipFirst && index === 0) return null;
  const start = Number.isFinite(pn.startAt) ? Math.trunc(pn.startAt) : 1;
  const n = start + index;
  const total = start + count - 1;
  switch (pn.format) {
    case 'n': return `${n}`;
    case 'n-of-total': return `${n}/${total}`;
    case 'page-n': return `${lang === 'pt' ? 'Página' : 'Page'} ${n}`;
    case 'page-n-of-total': return `${lang === 'pt' ? 'Página' : 'Page'} ${n} ${lang === 'pt' ? 'de' : 'of'} ${total}`;
  }
}

/** Texto posicionado no espaço da página como é mostrada (origem no canto superior esquerdo, y para baixo). */
export interface TextAnchor {
  /** início da linha de base */
  x: number;
  y: number;
  /** graus, sentido contrário ao dos ponteiros do relógio, como se vê */
  angle: number;
}

/** Início da linha de base da numeração, para uma página mostrada de W×H e um texto de largura `textW`. */
export function numberAnchor(pos: NumberPosition, W: number, H: number, fontSize: number, textW: number, margin = NUMBER_MARGIN): TextAnchor {
  const [v, h] = pos.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const x = h === 'left' ? margin : h === 'right' ? W - margin - textW : (W - textW) / 2;
  const y = v === 'bottom' ? H - margin : margin + fontSize * CAP_HEIGHT;
  return { x, y, angle: 0 };
}

/**
 * Canto inferior esquerdo (na direção do texto) de uma caixa `w`×`h` rodada `angle` graus (anti-horário) em torno do centro (cx, cy),
 * em coordenadas do ecrã. Serve para o texto da marca d'água (h = altura das maiúsculas, base a meio) e para a sua imagem.
 */
export function centeredBox(cx: number, cy: number, w: number, h: number, angle: number): { x: number; y: number } {
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a), uy = -Math.sin(a); // direção do texto
  const vx = -Math.sin(a), vy = -Math.cos(a); // "para cima" do texto
  return { x: cx - (ux * w) / 2 - (vx * h) / 2, y: cy - (uy * w) / 2 - (vy * h) / 2 };
}

/** Início da linha de base do texto da marca d'água, centrado na página mostrada. */
export function watermarkAnchor(W: number, H: number, fontSize: number, textW: number, angle: number): TextAnchor {
  const p = centeredBox(W / 2, H / 2, textW, fontSize * CAP_HEIGHT, angle);
  return { ...p, angle };
}

/** Âncora do ecrã → posição e rotação em coordenadas PDF (para `drawText`/`drawImage` do pdf-lib, que rodam em torno de x,y). */
export function anchorToPdf(a: TextAnchor, box: Box, rotation: number): { x: number; y: number; rotate: number } {
  const [x, y] = displayToPdf(a.x, a.y, box, rotation);
  // a página roda no sentido horário; o conteúdo tem de rodar o mesmo no sentido contrário para ficar na vertical
  return { x, y, rotate: norm(a.angle + rotation) };
}
