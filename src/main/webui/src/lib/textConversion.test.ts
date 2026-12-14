import { describe, expect, it } from 'vitest';
import { formatTextDocument, requiresComposedOcr, safeSourceText, safeTextOperators } from './textConversion';
import type { Doc, PageRef, Placement } from './types';
const page: PageRef = { id: 'p', src: 's', index: 0, rot: 0 };
const mark = { id: 'm', pageId: 'p', kind: 'redact' } as Placement;
describe('text conversion', () => {
  it('never reads source text for redacted pages or other pages from sensitive sources', () => {
    const doc: Doc = { pages: [page], placements: [mark] };
    expect(requiresComposedOcr(doc, page)).toBe(true);
    expect(requiresComposedOcr(doc, { ...page, id: 'other' })).toBe(true);
    expect(requiresComposedOcr({ ...doc, placements: [], sensitiveSources: ['s'] }, page)).toBe(true);
  });
  it('routes edited pages through composition', async () => {
    const edited = { pages: [page], placements: [], contentEdits: [{ pageId: 'p' }] } as unknown as Doc;
    let called = false;
    expect(requiresComposedOcr(edited, page)).toBe(true);
    expect(await safeSourceText(edited, page, async () => { called = true; return ['old']; })).toEqual([]);
    expect(called).toBe(false);
  });
  it('does not invoke source extraction for redacted output in either format', async () => {
    const doc: Doc = { pages: [page], placements: [mark] };
    let called = false;
    const fragments = await safeSourceText(doc, page, async () => { called = true; return [{ text: 'secret', x: 0, y: 0, w: 30, h: 10 }]; });
    for (const markdown of [false, true]) expect(formatTextDocument([fragments], markdown)).not.toContain('secret');
    expect(called).toBe(false);
  });
  it('rejects graphical and invisible text operators before source extraction', () => {
    expect(safeTextOperators(['beginText', 'setTextRenderingMode', 'showText'], [[], [0], []])).toBe(true);
    expect(safeTextOperators(['setTextRenderingMode'], [[3]])).toBe(false);
    expect(safeTextOperators(['rectangle', 'fill'], [[], []])).toBe(false);
  });
  it('formats lines, links and page breaks', () => {
    const pages = [[{text:'world',x:40,y:10,w:20,h:10},{text:'Hello',x:0,y:10,w:30,h:10,url:'https://example.org'}], []];
    expect(formatTextDocument(pages, false)).toBe('Hello world\n\f\n');
    expect(formatTextDocument(pages, true)).toContain('[Hello](https://example.org) world\n\n---');
  });
});

it('computes rotated text bounds from a generated PDF', async () => {
  const { PDFDocument, degrees } = await import('pdf-lib');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { textRunBounds } = await import('./textConversion');
  const pdf = await PDFDocument.create(); const page = pdf.addPage([300,300]);
  page.drawText('rotated', {x:100,y:100,rotate:degrees(90)});
  const task = pdfjs.getDocument({data: await pdf.save(),useSystemFonts:true});
  try {
    const pg = await (await task.promise).getPage(1); const content = await pg.getTextContent();
    const item = content.items.find(item => 'str' in item && item.str === 'rotated');
    expect(item && 'str' in item).toBe(true);
    if (!item || !('str' in item)) throw new Error('Missing text');
    const bounds = textRunBounds(item.transform,item.width,pg.getViewport({scale:1}));
    expect(bounds.h).toBeGreaterThan(bounds.w * 2);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
  } finally { await task.destroy(); }
});

it('orders a generated two-column PDF by its gutter', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { textRunBounds, formatTextPage } = await import('./textConversion');
  const pdf = await PDFDocument.create(); const page = pdf.addPage([400,400]);
  for (let i = 0; i < 3; i++) { page.drawText(`Left${i}`, {x:20,y:350-i*20}); page.drawText(`Right${i}`, {x:220,y:350-i*20}); }
  const task = pdfjs.getDocument({data:await pdf.save(),useSystemFonts:true});
  try {
    const pg = await (await task.promise).getPage(1); const vp = pg.getViewport({scale:1});
    const content = await pg.getTextContent();
    const items = content.items.flatMap(item => 'str' in item && item.str.trim() ? [{text:item.str,...textRunBounds(item.transform,item.width,vp)}] : []);
    const text = formatTextPage(items,false);
    expect(text.indexOf('Left2')).toBeLessThan(text.indexOf('Right0'));
    const markdown = formatTextPage(items,true); expect(markdown.indexOf('Left2')).toBeLessThan(markdown.indexOf('Right0')); expect(markdown).not.toContain('|');
  } finally { await task.destroy(); }
});

it('preserves rotated baseline order and keeps prose columns in Markdown', async () => {
  const { formatTextPage } = await import('./textConversion');
  const rotated = [{text:'First',x:10,y:80,w:10,h:20,dx:0,dy:-1},{text:'Second',x:10,y:50,w:10,h:25,dx:0,dy:-1}];
  expect(formatTextPage(rotated,false)).toBe('First Second');
  const columns = [0,1,2].flatMap(i => [{text:`Left${i}`,x:10,y:i*15,w:30,h:10},{text:`Right${i}`,x:150,y:i*15,w:30,h:10}]);
  const md = formatTextPage(columns,true); expect(md.indexOf('Left2')).toBeLessThan(md.indexOf('Right0')); expect(md).not.toContain('|');
});
it('keeps a ruled table between surrounding paragraphs', async () => {
  const { formatTextPage } = await import('./textConversion');
  const rules = [{x1:0,y1:20,x2:100,y2:20},{x1:0,y1:60,x2:100,y2:60},{x1:0,y1:20,x2:0,y2:60},{x1:50,y1:20,x2:50,y2:60},{x1:100,y1:20,x2:100,y2:60}];
  const f = (text:string,x:number,y:number) => ({text,x,y,w:10,h:8});
  const md = formatTextPage([{...f('intro',0,0),rules},f('A',5,25),f('B',70,25),f('C',20,45),f('D',80,45),f('end',0,80)],true);
  expect(md.indexOf('intro')).toBeLessThan(md.indexOf('| A')); expect(md.indexOf('| C')).toBeLessThan(md.indexOf('end'));
});

it('orders three columns after a spanning heading', async () => {
  const { formatTextPage } = await import('./textConversion');
  const page = [{text:'Heading',x:0,y:0,w:300,h:16}, ...[0,1,2].flatMap(i => [0,1,2].map(c => ({text:`col${c}line${i}`,x:c*120,y:30+i*15,w:40,h:10})))];
  const text=formatTextPage(page,false);
  expect(text.indexOf('Heading')).toBeLessThan(text.indexOf('col0line0'));
  expect(text.indexOf('col0line2')).toBeLessThan(text.indexOf('col1line0'));
  expect(text.indexOf('col1line2')).toBeLessThan(text.indexOf('col2line0'));
});
