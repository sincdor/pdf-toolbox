import { textColumns, type TextFragment } from './textConversion';
import { imageBaseName } from './images';
import type { Doc } from './types';

export function detectTranslationLanguage(text: string): 'pt' | 'en' {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const pt = new Set(['o', 'a', 'os', 'as', 'de', 'do', 'da', 'que', 'não', 'uma', 'um', 'para', 'com', 'está', 'documento']);
  const en = new Set(['the', 'and', 'is', 'are', 'of', 'to', 'a', 'an', 'for', 'with', 'this', 'that', 'document']);
  const score = (set: Set<string>) => words.reduce((n, w) => n + Number(set.has(w)), 0);
  return score(pt) > score(en) ? 'pt' : 'en';
}
export function textParagraphs(page: TextFragment[]): string[] {
  const { columns, median } = textColumns(page);
  const paragraphs: string[] = [];
  for (const column of columns) {
    const lines: TextFragment[][] = [];
    for (const f of column) { const line = lines.find(l => Math.abs(l[0].y-f.y) <= Math.max(2, Math.min(l[0].h,f.h)*.45)); if (line) line.push(f); else lines.push([f]); }
    let previous: TextFragment[] | undefined;
    for (const line of lines) { line.sort((a,b) => a.x-b.x); const text = line.map(f => f.text.trim()).join(' '); if (!previous || line[0].y-previous[0].y > median*1.8) paragraphs.push(text); else paragraphs[paragraphs.length-1] += ' ' + text; previous = line; }
  }
  return paragraphs;
}
export function translationFilename(doc: Doc, sourceName: string, neutral: string, target: 'pt' | 'en', extension: string): string {
  return `${imageBaseName(doc, sourceName, neutral)} (translated ${target.toUpperCase()}).${extension}`;
}
export function translationFragments(pages: string[][]): TextFragment[][] { return pages.map(page => page.map((text, i) => ({ text, x: 0, y: i*30, w: 400, h: 10 }))); }
