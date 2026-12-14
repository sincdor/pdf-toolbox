import { detectPersonalData, type PersonalDataCategory, type PersonalDataMatch } from './personalData';
import type { TextFragment } from './textConversion';

export interface Rect { x: number; y: number; w: number; h: number }
export interface PersonalDataFinding {
  id: string;
  pageIndex: number;
  category: PersonalDataCategory;
  value: string;
  confidence: PersonalDataMatch['confidence'];
  score: number;
  /** Boxes in page display coordinates (points, top-left origin). */
  rects: Rect[];
}

interface Span { fragment: TextFragment; start: number; end: number }

/** Joins fragments into reading-order text, remembering which offsets belong to which fragment. */
export function pageText(fragments: TextFragment[]): { text: string; spans: Span[] } {
  const items = fragments.filter(f => f.text.trim() && [f.x, f.y, f.w, f.h].every(Number.isFinite));
  const sorted = items.slice().sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y));
  let text = '';
  const spans: Span[] = [];
  let prev: TextFragment | undefined;
  for (const f of sorted) {
    if (prev) text += Math.abs(prev.y - f.y) < Math.min(prev.h, f.h) * 0.5 ? ' ' : '\n';
    spans.push({ fragment: f, start: text.length, end: text.length + f.text.length });
    text += f.text;
    prev = f;
  }
  return { text, spans };
}

const horizontal = (f: TextFragment) => (f.dx === undefined || f.dx > 0.99) && (f.dy === undefined || Math.abs(f.dy) < 0.01);

/**
 * Boxes covering [start,end). A fragment fully inside the match gets its own box. A partly covered fragment gets a
 * proportional sub-box widened by one average character on each side (clamped to the fragment), since glyph widths vary;
 * rotated or vertical runs are covered whole. Over-covering is preferred to leaking.
 */
export function rectsForRange(spans: Span[], start: number, end: number, margin = 1.5): Rect[] {
  const out: Rect[] = [];
  for (const s of spans) {
    if (s.end <= start || s.start >= end) continue;
    const f = s.fragment;
    const len = Math.max(1, s.end - s.start);
    const from = Math.max(start, s.start) - s.start, to = Math.min(end, s.end) - s.start;
    let x = f.x, w = f.w;
    if (!(from === 0 && to >= len) && horizontal(f)) {
      const cw = f.w / len;
      x = f.x + Math.max(0, (from - 1) * cw);
      w = Math.min(f.x + f.w, f.x + (to + 1) * cw) - x;
    }
    // Text-run heights stop at the baseline: pad vertically by a quarter of the height so descenders are covered.
    const vy = Math.max(margin, f.h * 0.25);
    out.push({ x: x - margin, y: f.y - vy, w: w + margin * 2, h: f.h + vy * 2 });
  }
  return out;
}

/** Detects personal data in one page and maps each match to boxes. Pure; fragments must be in display points. */
export function findingsForPage(fragments: TextFragment[], pageIndex: number): PersonalDataFinding[] {
  const { text, spans } = pageText(fragments);
  return detectPersonalData(text).flatMap((m, i) => {
    const rects = rectsForRange(spans, m.start, m.end);
    if (!rects.length) return [];
    return [{ id: `${pageIndex}:${i}:${m.start}`, pageIndex, category: m.category, value: text.slice(m.start, m.end), confidence: m.confidence, score: m.score, rects }];
  });
}

/** Clamp a box to the page so a placement never leaves it. */
export function clampRect(r: Rect, width: number, height: number): Rect | null {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(width, r.x + r.w), y1 = Math.min(height, r.y + r.h);
  return x1 - x0 > 0.5 && y1 - y0 > 0.5 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
