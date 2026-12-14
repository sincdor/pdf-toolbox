import type { PlacementKind } from './types';
import type { PageRect } from './pageLayout';

/** Menor dimensão editável de uma marca, em pontos. */
export const MIN_PANE_SIZE = 6;

export type PaneSizeMode = 'font' | 'box' | 'aspect';

const FONT_KINDS: PlacementKind[] = ['text', 'stamp'];
const BOX_KINDS: PlacementKind[] = ['redact', 'whiteout'];

/** Como o painel de propriedades edita o tamanho de uma marca deste tipo. */
export function paneSizeMode(kind: PlacementKind): PaneSizeMode {
  if (FONT_KINDS.includes(kind)) return 'font';
  if (BOX_KINDS.includes(kind)) return 'box';
  return 'aspect';
}

/**
 * Largura e altura seguintes quando se edita um dos campos de tamanho.
 * `null` se o campo não se aplica ao tipo (marcas dimensionadas pela letra)
 * ou se o valor não for um número utilizável. Vistos e cruzes ficam quadrados;
 * assinaturas mantêm a proporção; ocultações e corretores são livres.
 */
export function paneResize(kind: PlacementKind, w: number, h: number, field: 'w' | 'h', value: number): { w: number; h: number } | null {
  if (!Number.isFinite(value)) return null;
  const mode = paneSizeMode(kind);
  if (mode === 'font') return null;
  const size = Math.max(MIN_PANE_SIZE, value);
  if (mode === 'box') return { w: field === 'w' ? size : w, h: field === 'h' ? size : h };
  if (kind === 'check' || kind === 'cross') return { w: size, h: size };
  const ratio = Math.max(h, MIN_PANE_SIZE) / Math.max(w, MIN_PANE_SIZE);
  return field === 'w' ? { w: size, h: size * ratio } : { w: size / ratio, h: size };
}

/**
 * Interpreta o texto escrito num campo numérico do painel: aceita vírgula
 * decimal e limita o resultado aos extremos. Devolve `null` para valores
 * rejeitados (texto vazio ou não numérico), em vez de os ler como 0.
 */
export function parsePaneInput(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

/**
 * Ajusta a caixa de uma marca ao retângulo visível da página: tamanho limitado
 * à página e posição com meia marca fora, como o arrasto na página permite.
 */
export function clampPaneBox(box: { x: number; y: number; w: number; h: number }, bounds: PageRect): PageRect {
  const w = Math.min(Math.max(box.w, MIN_PANE_SIZE), Math.max(MIN_PANE_SIZE, bounds.w));
  const h = Math.min(Math.max(box.h, MIN_PANE_SIZE), Math.max(MIN_PANE_SIZE, bounds.h));
  return {
    x: Math.min(Math.max(box.x, bounds.x - w / 2), bounds.x + bounds.w - w / 2),
    y: Math.min(Math.max(box.y, bounds.y - h / 2), bounds.y + bounds.h - h / 2),
    w, h,
  };
}
