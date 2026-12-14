import { describe, expect, it } from 'vitest';
import { clampRect, findingsForPage, pageText, rectsForRange } from './personalDataBoxes';
import { redactFindings, type PageFinding } from './personalDataRedact';
import type { Doc, Sources } from './types';

const frag = (text: string, x: number, y: number, w = text.length * 6, h = 10) => ({ text, x, y, w, h, dx: 1, dy: 0 });

describe('personal data boxes', () => {
  it('orders fragments into lines and keeps offsets per fragment', () => {
    const { text, spans } = pageText([frag('789', 100, 20), frag('NIF', 10, 20), frag('Next', 10, 50), frag('123 456', 40, 20)]);
    expect(text).toBe('NIF 123 456 789\nNext');
    expect(text.slice(spans[1].start, spans[1].end)).toBe('123 456');
  });
  it('boxes a whole fragment, or a padded proportional part of a longer run', () => {
    const whole = findingsForPage([frag('123456789', 50, 20)], 0)[0];
    expect(whole.rects).toHaveLength(1);
    expect(whole.rects[0].x).toBeLessThan(50);
    expect(whole.rects[0].x + whole.rects[0].w).toBeGreaterThan(50 + 54);
    const run = frag('NIF 123456789 fim', 0, 0);
    const part = findingsForPage([run], 0)[0].rects[0];
    // match covers chars 4..13 of 17 (6pt each): box must contain 24..78pt
    expect(part.x).toBeLessThanOrEqual(24);
    expect(part.x + part.w).toBeGreaterThanOrEqual(78);
    expect(part.x).toBeGreaterThanOrEqual(-1.5);
    expect(part.x + part.w).toBeLessThanOrEqual(run.w + 1.5);
  });
  it('covers every fragment of a value split over several words and rotated runs whole', () => {
    const f = findingsForPage([frag('PT50', 10, 10), frag('0002', 40, 10), frag('0123', 70, 10), frag('1234', 100, 10), frag('5678', 130, 10), frag('9015', 160, 10), frag('4', 190, 10)], 0).find(x => x.category === 'iban')!;
    expect(f.rects).toHaveLength(7);
    const spans = pageText([{ text: 'AB 123456789 CD', x: 0, y: 0, w: 15, h: 90, dx: 0, dy: 1 }]).spans;
    const r = rectsForRange(spans, 3, 12, 0)[0];
    expect(r).toMatchObject({ x: 0, w: 15 }); expect(r.h).toBeGreaterThanOrEqual(90);
  });
  it('clamps boxes to the page', () => {
    expect(clampRect({ x: -5, y: 10, w: 20, h: 10 }, 100, 100)).toEqual({ x: 0, y: 10, w: 15, h: 10 });
    expect(clampRect({ x: 200, y: 10, w: 20, h: 10 }, 100, 100)).toBeNull();
  });
});

describe('redacting findings', () => {
  const sources: Sources = new Map([['s', { id: 's', name: 'a.pdf', bytes: new Uint8Array(), pdf: null, color: '#000', pages: [{ view: [0, 0, 200, 300], rotate: 0 }] }]]);
  const doc: Doc = { pages: [{ id: 'p1', src: 's', index: 0, rot: 0 }], placements: [] };
  const finding = (id: string): PageFinding => ({ id, pageId: 'p1', pageIndex: 0, category: 'nif', value: '123456789', confidence: 'confirmed', score: 0.9, rects: [{ x: 10, y: 10, w: 50, h: 12 }, { x: 150, y: 290, w: 100, h: 30 }] });
  it('adds secure redact placements only for selected findings and marks the source sensitive', () => {
    const result = redactFindings(doc, sources, [finding('a'), finding('b')], new Set(['a']));
    expect(result.boxes).toBe(2); expect(result.pages).toBe(1);
    expect(result.doc.placements.every(p => p.kind === 'redact' && p.pageId === 'p1')).toBe(true);
    expect(result.doc.placements[1]).toMatchObject({ x: 150, y: 290, w: 50, h: 10 });
    expect(result.doc.sensitiveSources).toEqual(['s']);
    expect(doc.placements).toHaveLength(0);
  });
  it('does not duplicate existing boxes and skips pages that are gone', () => {
    const once = redactFindings(doc, sources, [finding('a')], new Set(['a'])).doc;
    expect(redactFindings(once, sources, [finding('a')], new Set(['a'])).boxes).toBe(0);
    expect(redactFindings(doc, sources, [{ ...finding('a'), pageId: 'gone' }], new Set(['a'])).boxes).toBe(0);
    expect(redactFindings(doc, sources, [finding('a')], new Set()).boxes).toBe(0);
  });
});
