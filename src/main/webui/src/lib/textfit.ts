import { FONT_STACKS, layoutStamp, layoutText, STAMP_FONT, type StampLayout, type TextLayout } from './marks';
import type { TextStyle } from './types';
import { mkCanvas } from './util';

let mctx: CanvasRenderingContext2D | null = null;

/** Medidas do texto no browser (canvas). */
export function fitText(text: string, style: TextStyle, fontSize: number): TextLayout {
  mctx ??= mkCanvas(1, 1).getContext('2d')!;
  mctx.font = `100px ${FONT_STACKS[style]}`;
  const k = fontSize / 100;
  return layoutText(text, fontSize, (l) => mctx!.measureText(l).width * k);
}

/** Medidas de um carimbo no browser (canvas). */
export function fitStamp(text: string, fontSize: number): StampLayout {
  mctx ??= mkCanvas(1, 1).getContext('2d')!;
  mctx.font = `bold 100px ${STAMP_FONT}`;
  const k = fontSize / 100;
  return layoutStamp(text, fontSize, (l) => mctx!.measureText(l).width * k);
}
