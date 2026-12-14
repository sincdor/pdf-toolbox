import { Document, HeadingLevel, LevelFormat, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import { textColumns, type TextFragment } from './textConversion';
import { detectTables, tableCells } from './tableLayout';

type Line = { fragments: TextFragment[]; x: number; y: number; h: number; heading: boolean };
type Block = { type: 'paragraph'; lines: Line[] } | { type: 'table'; rows: TextFragment[][][] };

/** Reconstruct only aligned, regularly spaced rows as a table; ambiguous layouts remain text. */
export function reconstructPage(page: TextFragment[]): Block[] {
  const items = page.filter(f => f.text.trim() && [f.x, f.y, f.w, f.h].every(Number.isFinite) && f.h > 0)
    .slice().sort((a, b) => { const vertical = Math.abs(a.dy ?? 0) > Math.abs(a.dx ?? 1) && Math.abs(b.dy ?? 0) > Math.abs(b.dx ?? 1); return vertical ? (a.dy! < 0 ? b.y-a.y : a.y-b.y) : a.y-b.y || a.x-b.x; });
  const heights = items.map(f => f.h).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] || 1;
  const lines: Line[] = [];
  for (const f of items) {
    const line = lines.find(l => (Math.abs(f.dy ?? 0) > Math.abs(f.dx ?? 1) ? Math.abs(l.x-f.x) <= Math.max(2, f.w*.45) : Math.abs(l.y - f.y) <= Math.max(2, Math.min(l.h, f.h) * .45)));
    if (line) { line.fragments.push(f); line.h = Math.max(line.h, f.h); }
    else lines.push({ fragments: [f], x: f.x, y: f.y, h: f.h, heading: false });
  }
  for (const line of lines) {
    line.fragments.sort((a, b) => Math.abs(a.dy ?? 0) > Math.abs(a.dx ?? 1) ? ((a.dy ?? 0) < 0 ? b.y-a.y : a.y-b.y) : ((a.dx ?? 1) < 0 ? b.x-a.x : a.x-b.x)); line.x = line.fragments[0].x;
    const text = line.fragments.map(f => f.text.trim()).join(' ');
    line.heading = line.h >= median * 1.45 && text.length < 160;
  }
  const blocks: Block[] = [];
  const detected = detectTables(page, 0, page.flatMap(f => f.rules ?? []));
  const inTable = new Set(detected.flatMap(t => t.fragments));
  const emitted = new Set<typeof detected[number]>();
  for (let i = 0; i < lines.length;) {
    const first = lines[i];
    if (first.fragments.every(f => inTable.has(f))) {
      const table = detected.find(t => t.fragments.includes(first.fragments[0]));
      if (table && !emitted.has(table)) {
        emitted.add(table);
        blocks.push({ type: 'table', rows: tableCells(table) });
      }
      i++; continue;
    }
    const prev = blocks[blocks.length - 1];
    const previousLine = prev?.type === 'paragraph' ? prev.lines[prev.lines.length - 1] : undefined;
    const list = /^[•●▪]|^\d+[.)]\s/.test(first.fragments[0].text.trim());
    if (prev?.type === 'paragraph' && previousLine && !first.heading && !previousLine.heading && !list && first.y - previousLine.y <= median * 1.8 && Math.abs(first.x - previousLine.x) <= median * 1.5) prev.lines.push(first);
    else blocks.push({ type: 'paragraph', lines: [first] });
    i++;
  }
  return blocks;
}

function runs(lines: Line[]): TextRun[] {
  const out: TextRun[] = [];
  lines.forEach((line, li) => line.fragments.forEach((f, fi) => {
    const font = f.fontName ?? '';
    out.push(new TextRun({ text: `${li || fi ? ' ' : ''}${f.text.trim()}`, bold: f.bold || /bold|black|heavy|demi|semibold/i.test(font), italics: f.italic || /italic|oblique/i.test(font) }));
  }));
  return out;
}

/** Build editable content without embedding source pages. */
export async function createDocx(pages: TextFragment[][], images: import('./docxImages').DocxImage[][] = [], signal?: AbortSignal): Promise<Uint8Array> {
  const children: (Paragraph | Table)[] = [];
  for (let index = 0; index < pages.length; index++) {
    signal?.throwIfAborted();
    const page = pages[index];
    const rules = page.flatMap(f => f.rules ?? []);
    const tables = detectTables(page, 0, rules);
    const columns = tables.length ? [page] : textColumns(page).columns;
    const blocks = columns.flatMap(reconstructPage);
    // A separate paragraph makes page breaks work even when a page begins with a table or is empty.
    if (index > 0) children.push(new Paragraph({ pageBreakBefore: true }));
    for (const block of blocks) {
      if (block.type === 'paragraph') {
        const first = block.lines[0].fragments[0];
        const bullet = /^[•●▪]\s*/.test(first.text.trim());
        const numbered = /^\d+[.)]\s+/.test(first.text.trim());
        const lines = bullet || numbered ? block.lines.map((line, i) => i ? line : { ...line, fragments: line.fragments.map((f, j) => j ? f : { ...f, text: f.text.trim().replace(/^(?:[•●▪]\s*|\d+[.)]\s+)/, '') }) }) : block.lines;
        children.push(new Paragraph({ children: runs(lines), heading: block.lines[0].heading ? HeadingLevel.HEADING_2 : undefined, bullet: bullet ? { level: 0 } : undefined, numbering: numbered ? { reference: 'numbered', level: 0 } : undefined }));
      }
      else children.push(new Table({ rows: block.rows.map(row => new TableRow({ children: row.map(cell => new TableCell({ children: [new Paragraph({ children: runs([{ fragments: cell, x: 0, y: 0, h: 0, heading: false }]) })] })) })) }));
    }
    for (const image of images[index] ?? []) { const scale = Math.min(1, 600 / image.width, 800 / image.height); children.push(new Paragraph({ children: [new ImageRun({type: image.format === 'jpg' ? 'jpg' : 'png', data: image.bytes, transformation: {width: Math.max  (1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale))}})] })); }
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  signal?.throwIfAborted();
  return new Uint8Array(await Packer.toArrayBuffer(new Document({ numbering: { config: [{ reference: 'numbered', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: 'start' }] }] }, sections: [{ children }] })));
}
