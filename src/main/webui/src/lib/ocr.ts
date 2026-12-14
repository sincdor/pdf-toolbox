import { degrees, type PDFFont, type PDFPage } from 'pdf-lib';
import { displayToPdf, norm, type PageGeom } from './geometry';
import { isEncodable } from './marks';
import type { Doc, PageRef, Sources } from './types';

export interface OcrWord { text: string; x: number; y: number; w: number; h: number }
export type OcrResults = Map<string, OcrWord[]>;
export const ocrResults: OcrResults = new Map();
export function ocrKey(page: PageRef, doc?: Doc): string | null {
  if (page.src === null) return null;
  if (!doc) return JSON.stringify([page.src, page.index, norm(page.rot)]);
  const { outputMeta: _outputMeta, ...visualDoc } = doc;
  return JSON.stringify([page.src, page.index, norm(page.rot), page.id, visualDoc]);
}
export function wordToPdf(word: OcrWord, g: PageGeom) {
  const [x, y] = displayToPdf(word.x, word.y + word.h, g.box, g.rotation);
  return { x, y, width: word.w, height: word.h, rotation: norm(g.rotation) };
}
export function drawOcrLayer(page: PDFPage, font: PDFFont, words: OcrWord[], g: PageGeom) {
  const allowed = new Set(font.getCharacterSet());
  for (const word of words) {
    const text = word.text.trim().normalize('NFC');
    if (!text || !isEncodable(text, allowed) || word.w <= 0 || word.h <= 0) continue;
    const p = wordToPdf(word, g);
    const size = Math.min(p.height, p.width / font.widthOfTextAtSize(text, 1));
    if (!Number.isFinite(size) || size <= 0) continue;
    page.drawText(text, { x: p.x, y: p.y, size, font, rotate: degrees(p.rotation), opacity: 0 });
  }
}
export function wordsForPage(page: PageRef, sources: Sources, results = ocrResults, doc?: Doc) {
  const key = ocrKey(page, results === ocrResults ? doc : undefined);
  return key && sources.has(page.src!) ? results.get(key) : undefined;
}
