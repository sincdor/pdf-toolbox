import { extractInk, INK_COLORS, renderInk } from './ink';
import { isSignature } from './marks';
import { renderMarkInk } from './markdraw';
import type { InkStyle, Placement } from './types';
import { loadImage } from './util';
import { uid } from './workspace';

export interface Signature { id: string; dataUrl: string; w: number; h: number }

const LS_SIGS = 'pdf-toolbox.signatures.v1';
const LS_INK = 'pdf-toolbox.ink.v1';

export function loadSignatures(): Signature[] {
  try {
    const raw = localStorage.getItem(LS_SIGS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveSignatures(sigs: Signature[]): boolean {
  try { localStorage.setItem(LS_SIGS, JSON.stringify(sigs)); return true; } catch { return false; }
}

export const DEFAULT_INK: InkStyle = { color: 'blue', pressure: 55, variation: 45, tilt: 0 };

export function loadInkDefaults(): InkStyle {
  try { return { ...DEFAULT_INK, ...JSON.parse(localStorage.getItem(LS_INK) || '{}') }; } catch { return { ...DEFAULT_INK }; }
}

export function saveInkDefaults(ink: InkStyle) {
  try { localStorage.setItem(LS_INK, JSON.stringify(ink)); } catch { /* sem armazenamento: ignora */ }
}

export function signatureFrom(src: HTMLImageElement | HTMLCanvasElement): Signature {
  const mask = extractInk(src);
  return { id: uid(), dataUrl: mask.toDataURL('image/png'), w: mask.width, h: mask.height };
}

const masks = new Map<string, Promise<HTMLImageElement>>();
export function clearSignatureCache() { masks.clear(); }
export function getMask(sig: Signature) {
  if (!masks.has(sig.id)) masks.set(sig.id, loadImage(sig.dataUrl));
  return masks.get(sig.id)!;
}

export async function renderPlacementInk(p: Placement, sigs: Signature[], pxPerPt: number) {
  if (!isSignature(p)) {
    const [r, g, b] = (INK_COLORS[p.color] ?? INK_COLORS.blue).rgb;
    return renderMarkInk(p, pxPerPt, `rgb(${r},${g},${b})`);
  }
  const sig = sigs.find((s) => s.id === p.sigId);
  if (!sig) return null;
  const mask = await getMask(sig);
  return renderInk(mask, p.w * pxPerPt, p.h * pxPerPt, { ...p, pxPerPt });
}
