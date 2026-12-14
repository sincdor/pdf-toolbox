import { detectTables, tableRows } from './tableLayout';
import type { Doc, PageRef } from './types';
import { isRedact, isWhiteout } from './marks';

export interface TextFragment { text: string; x: number; y: number; w: number; h: number; url?: string; fontName?: string; bold?: boolean; italic?: boolean; dx?: number; dy?: number; rules?: import('./tableLayout').Rule[] }

/** Bounding box of a PDF.js text run in viewport coordinates, including rotated baselines. */
export function textRunBounds(transform: number[], width: number, viewport: { convertToViewportPoint(x: number, y: number): number[] }): { x: number; y: number; w: number; h: number; dx: number; dy: number } {
  const [a,b,c,d,x,y] = transform;
  const length = Math.hypot(a,b) || 1, height = Math.hypot(c,d) || 1;
  const ux = a/length, uy = b/length, vx = c/height, vy = d/height;
  const points = [[x,y],[x+ux*width,y+uy*width],[x+vx*height,y+vy*height],[x+ux*width+vx*height,y+uy*width+vy*height]].map(p => viewport.convertToViewportPoint(p[0],p[1]));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const start = viewport.convertToViewportPoint(x,y), end = viewport.convertToViewportPoint(x+ux,y+uy);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs)-Math.min(...xs), h: Math.max(...ys)-Math.min(...ys), dx: end[0]-start[0], dy: end[1]-start[1] };
}

/** Workspace overlays and crops require recognition of the composed image, never source text. */
export function requiresComposedOcr(doc: Doc, page: PageRef): boolean {
  return !!doc.contentEdits?.some(edit => edit.pageId === page.id) || !!page.crop || !!page.fitA4 || !!doc.decorations?.pageNumbers?.enabled || !!doc.decorations?.watermark?.enabled ||
    doc.placements.some(p => p.pageId === page.id) || (page.src !== null && (!!doc.sensitiveSources?.includes(page.src) || doc.pages.some(q => q.src === page.src && doc.placements.some(p => p.pageId === q.id && (isRedact(p) || isWhiteout(p)))))) || !!(page.src && doc.formValues?.[page.src]);
}

/** Only a restricted text-only operator stream is eligible for direct extraction. */
export function safeTextOperators(names: string[], args: unknown[][]): boolean {
  const allowed = new Set(['dependency', 'save', 'restore', 'transform', 'beginText', 'endText', 'setFont', 'setTextMatrix', 'moveText', 'setLeadingMoveText', 'nextLine', 'setCharSpacing', 'setWordSpacing', 'setHScale', 'setLeading', 'setTextRise', 'showText', 'showSpacedText', 'nextLineShowText', 'nextLineSetSpacingShowText', 'beginMarkedContent', 'beginMarkedContentProps', 'endMarkedContent', 'setTextRenderingMode']);
  return names.every((name, i) => allowed.has(name) && (name !== 'setTextRenderingMode' || args[i]?.[0] === 0));
}

/** Never invoke source extraction for a page that needs composition. */
export async function safeSourceText<T>(doc: Doc, page: PageRef, read: () => Promise<T[]>): Promise<T[]> {
  return requiresComposedOcr(doc, page) ? [] : read();
}

const escapeMd = (s: string) => s.replace(/([\\`*_{}\[\]<>])/g, '\\$1');
/** Return fragments in reading order, splitting only on a clear, empty column gutter. */
export function textColumns(fragments: TextFragment[]): { columns: TextFragment[][]; median: number } {
  const items = fragments.filter(f => f.text.trim() && [f.x, f.y, f.w, f.h].every(Number.isFinite)).sort((a,b) => a.y - b.y || a.x - b.x);
  const heights = items.map(i => i.h).filter(h => h > 0).sort((a,b) => a-b);
  const median = heights[Math.floor(heights.length / 2)] || 1;
  // Recursively split around gutters. Runs crossing a gutter form separate
  // spanning bands (such as a heading) before or after the column region.
  const split = (group: TextFragment[]): TextFragment[][] => {
    if (group.length < 6) return [group];
    const edges = group.flatMap(f => [f.x, f.x + f.w]).sort((a,b) => a-b);
    let best: { x: number; crossings: TextFragment[]; gap: number } | undefined;
    for (let i = 1; i < edges.length; i++) {
      const gap = edges[i]-edges[i-1]; if (gap < median * 2) continue;
      const x = (edges[i]+edges[i-1])/2;
      const crossings = group.filter(f => f.x < x && f.x+f.w > x);
      const left = group.filter(f => f.x+f.w <= x), right = group.filter(f => f.x >= x);
      if (left.length < 3 || right.length < 3 || crossings.length > 2) continue;
      const minY = Math.min(...left.concat(right).map(f => f.y)), maxY = Math.max(...left.concat(right).map(f => f.y));
      if (crossings.some(f => f.y > minY && f.y < maxY)) continue;
      if (!best || gap > best.gap) best = { x, crossings, gap };
    }
    if (!best) return [group];
    const { x, crossings } = best;
    const core = group.filter(f => !crossings.includes(f));
    const before = crossings.filter(f => f.y <= Math.min(...core.map(v => v.y)));
    const after = crossings.filter(f => !before.includes(f));
    return [...(before.length ? [before] : []), ...split(core.filter(f => f.x < x)), ...split(core.filter(f => f.x >= x)), ...(after.length ? [after] : [])];
  };
  const columns = split(items);
  return { columns, median };
}
export function formatTextPage(fragments: TextFragment[], markdown: boolean): string {
  const rules = fragments.flatMap(f => f.rules ?? []);
  const tables = markdown ? detectTables(fragments, 0, rules) : [];
  const tableFragments = new Set(tables.flatMap(t => t.fragments));
  const { columns, median } = textColumns(fragments.filter(f => !tableFragments.has(f)));
  if (tables.length) {
    const entries: { y: number; text: string }[] = tables.map(t => {
      const rows = tableRows(t); const row = (r: string[]) => `| ${r.map(v => escapeMd(v).replace(/\|/g, '\\|')).join(' | ')} |`;
      return { y: Math.min(...t.fragments.map(f => f.y)), text: [row(rows[0]), row(rows[0].map(() => '---')), ...rows.slice(1).map(row)].join('\n') };
    });
    for (const f of fragments.filter(f => !tableFragments.has(f))) entries.push({ y: f.y, text: formatTextPage([f], true) });
    return entries.sort((a,b) => a.y-b.y).map(e => e.text).join('\n\n');
  }
  const blocks: string[] = [];
  for (const column of columns) {
    const lines: TextFragment[][] = [];
    for (const item of column) {
      const vertical = Math.abs(item.dy ?? 0) > Math.abs(item.dx ?? 1);
      const line = lines.find(l => vertical ? Math.abs(l[0].x-item.x) <= Math.max(2, Math.min(l[0].w,item.w)*0.45) : Math.abs(l[0].y - item.y) <= Math.max(2, Math.min(l[0].h, item.h) * 0.45));
      if (line) line.push(item); else lines.push([item]);
    }
    for (const line of lines) line.sort((a,b) => Math.abs(a.dy ?? 0) > Math.abs(a.dx ?? 1) ? ((a.dy ?? 0) < 0 ? b.y-a.y : a.y-b.y) : ((a.dx ?? 1) < 0 ? b.x-a.x : a.x-b.x));
    const count = lines[0]?.length ?? 0;
    const table = markdown && lines.length >= 3 && count >= 2 && lines.every(l => l.length === count && l.every((f, i) => Math.abs(f.x - lines[0][i].x) < median));
    if (table) {
      const row = (l: TextFragment[]) => `| ${l.map(f => escapeMd(f.text.trim()).replace(/\|/g, '\\|')).join(' | ')} |`;
      blocks.push(row(lines[0]), `| ${lines[0].map(() => '---').join(' | ')} |`, ...lines.slice(1).map(row));
      continue;
    }
    let previous: TextFragment[] | undefined;
    for (const line of lines) {

      let text = line.map(f => {
        const s = markdown ? escapeMd(f.text.trim()) : f.text.trim();
        return markdown && f.url && /^https?:\/\//i.test(f.url) ? `[${s}](${encodeURI(f.url).replace(/[()]/g, c => c === '(' ? '%28' : '%29')})` : s;
      }).join(' ');
      const heading = markdown && line[0].h >= median * 1.45 && text.length < 160;
      const list = /^[•●▪]\s*/.test(text) || /^\d+[.)]\s+/.test(text);
      if (markdown && heading) text = `## ${text}`;
      if (markdown && list) text = text.replace(/^[•●▪]\s*/, '- ').replace(/^(\d+)[.)]\s+/, '$1. ');
      const paragraph = !previous || line[0].y - previous[0].y > median * 1.8 || heading || list;
      if (markdown && paragraph && blocks.length) blocks.push('');
      blocks.push(text); previous = line;
    }
  }
  return blocks.join('\n');
}
export function formatTextDocument(pages: TextFragment[][], markdown: boolean): string {
  return pages.map(p => formatTextPage(p, markdown)).join(markdown ? '\n\n---\n\n' : '\n\f\n');
}
