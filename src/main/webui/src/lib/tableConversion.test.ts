import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { csv, detectTables, tableRows, xlsx } from './tableConversion';
import type { TextFragment } from './textConversion';
const f=(text:string,x:number,y:number):TextFragment=>({text,x,y,w:10,h:10});
describe('table conversion',()=>{
  it('detects aligned rows, separates tables and applies edited boundaries',()=>{
    const tables=detectTables([f('A',10,10),f('B',100,10),f('1',10,25),f('2',100,25),f('C',10,100),f('D',100,100),f('3',10,115),f('4',100,115)],2);
    expect(tables).toHaveLength(2); expect(tables[0].page).toBe(2); expect(tableRows(tables[0])).toEqual([['A','B'],['1','2']]);
    expect(tableRows({...tables[0],boundaries:[110]})).toEqual([['A B',''],['1 2','']]);
    expect(detectTables([f('one',1,1)],1)).toEqual([]);
  });
  it('quotes CSV and neutralizes spreadsheet formulas',()=>{expect(csv([[['=1+1','a,"b"','-2']]])).toBe('\ufeff"\'=1+1","a,""b""","\'-2"');});
  it('creates separate sheets with typed numbers and dates and safe inline strings',()=>{
    const files=unzipSync(xlsx([[['12.5','2024-02-29','=SUM(A1)','001','<x>']],[['other']]]));
    const sheet=strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<c r="A1"><v>12.5</v></c>'); expect(sheet).toContain('<c r="B1" s="1"><v>45351</v></c>'); expect(sheet).toContain('t="inlineStr"'); expect(sheet).toContain('=SUM(A1)'); expect(sheet).toContain('&lt;x&gt;'); expect(files['xl/worksheets/sheet2.xml']).toBeDefined();
    expect(()=>xlsx([])).toThrow();
  });
});

import { safeTableOperators, safeTableSourceText } from './tableConversion';
import type { Doc, Source } from './types';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

describe('safe table extraction', () => {
  it('never reads an identical reupload of a redacted source', async () => {
    const a = {id:'a',bytes:new Uint8Array([1,2,3])} as Source;
    const b = {id:'b',bytes:new Uint8Array([1,2,3])} as Source;
    const page = {id:'p',src:'a',index:0,rot:0} as const;
    const copy = {id:'q',src:'b',index:0,rot:0} as const;
    const doc = {pages:[page,copy],placements:[{id:'r',pageId:'p',kind:'redact'}]} as Doc;
    let read = false;
    expect(await safeTableSourceText(doc,copy,new Map([['a',a],['b',b]]),async()=>{read=true;return ['secret'];})).toEqual([]);
    expect(read).toBe(false);
  });
  it('accepts pdf-lib black text and prior ruled lines, while rejecting covering graphics', async () => {
    const pdf = await PDFDocument.create(); const page = pdf.addPage();
    page.drawLine({start:{x:10,y:500},end:{x:200,y:500}});
    page.drawText('Name', {x:10,y:480}); page.drawText('Qty', {x:100,y:480});
    const task = pdfjs.getDocument({data:await pdf.save(),useSystemFonts:true}); const loaded = await task.promise;
    const ops = await (await loaded.getPage(1)).getOperatorList();
    const names = new Map(Object.entries(pdfjs.OPS).map(([name,value])=>[value,name]));
    const convert = ops.fnArray.map(op=>names.get(op)??'');
    expect(safeTableOperators(convert,ops.argsArray as unknown[][],[pdfjs.OPS.stroke,pdfjs.OPS.closeStroke])).toBe(true);
    expect(safeTableOperators(['setFillRGBColor'],[['#ffffff']],[])).toBe(false);
    expect(safeTableOperators(['showText','constructPath'],[[],[pdfjs.OPS.stroke]],[pdfjs.OPS.stroke])).toBe(false);
    expect(safeTableOperators(['constructPath'],[[pdfjs.OPS.fill]],[pdfjs.OPS.stroke])).toBe(false);
    await task.destroy();
  });
  it('finds gutters for right-aligned values and permits adding and removing separators', () => {
    const fragments = [f('Name',10,10),f('Qty',100,10),{...f('Total',190,10),w:30},f('Apple',10,25),f('2',100,25),{...f('123.45',170,25),w:50}];
    const table = detectTables(fragments,1)[0];
    expect(table.boundaries).toHaveLength(2);
    expect(tableRows(table)).toEqual([['Name','Qty','Total'],['Apple','2','123.45']]);
    const merged = {...table,boundaries:[table.boundaries[0]]};
    expect(tableRows(merged)[1]).toEqual(['Apple','2 123.45']);
    expect(tableRows({...merged,boundaries:[...merged.boundaries,150]})[1]).toEqual(['Apple','2','123.45']);
  });
});

it('types Portuguese and English values and writes inferred header merges', async () => {
  const { typed } = await import('./tableConversion');
  const { headerMerges } = await import('./tableLayout');
  expect(typed('1.234,50', 'pt').value).toBe('1234.50');
  expect(typed('1,234.50', 'en').value).toBe('1234.50');
  expect(typed('31/12/2024', 'pt').numeric).toBe(true);
  expect(typed('12/31/2024', 'en').numeric).toBe(true);
  expect(typed('31/02/2024', 'pt').numeric).toBe(false);
  const table = {page: 1, boundaries: [50], fragments: [{...f('Header', 10, 0), w: 80}, f('A',10,15), f('B',70,15)]};
  const merges = headerMerges(table);
  expect(merges).toEqual(['A1:B1']);
  expect(strFromU8(unzipSync(xlsx([tableRows(table)], 'pt', [merges]))['xl/worksheets/sheet1.xml'])).toContain('<mergeCell ref="A1:B1"/>');
});

it('retains a spanning header through detected XLSX output', async () => {
  const { headerMerges } = await import('./tableLayout');
  const table = detectTables([{...f('Heading',10,0),w:100},f('A',10,15),f('B',100,15),f('C',10,30),f('D',100,30)],1)[0];
  expect(tableRows(table)[0][0]).toBe('Heading');
  const xml = strFromU8(unzipSync(xlsx([tableRows(table)],'en',[headerMerges(table)]))['xl/worksheets/sheet1.xml']);
  expect(xml).toContain('Heading'); expect(xml).toContain('A1:B1');
});
it('detects transformed generated ruling lines and sparse cells', async () => {
  const { rulingLines } = await import('./tableConversion');
  const { textRunBounds } = await import('./textConversion');
  const pdf = await PDFDocument.create(); const page = pdf.addPage([300,300]);
  for (const y of [100,140,180]) page.drawLine({start:{x:20,y},end:{x:220,y}});
  for (const x of [20,120,220]) page.drawLine({start:{x,y:100},end:{x,y:180}});
  page.drawText('Alpha',{x:30,y:155}); page.drawText('Beta',{x:155,y:115});
  const task=pdfjs.getDocument({data:await pdf.save(),useSystemFonts:true});
  try { const pg=await (await task.promise).getPage(1), vp=pg.getViewport({scale:1}), ops=await pg.getOperatorList(), content=await pg.getTextContent();
    const names=new Map(Object.entries(pdfjs.OPS).map(([k,v])=>[v,k])); const rules=rulingLines(ops.fnArray.map(o=>names.get(o)??''),ops.argsArray as unknown[][],vp);
    const fragments=content.items.flatMap(i=>'str' in i && i.str.trim() ? [{text:i.str,...textRunBounds(i.transform,i.width,vp)}] : []);
    const table=detectTables(fragments,1,rules)[0]; expect(tableRows(table)).toEqual([['Alpha',''],['','Beta']]);
  } finally {await task.destroy();}
});

it('separates ruled grids and detects a structurally merged short header', async () => {
  const { headerMerges } = await import('./tableLayout');
  const grid = (offset:number) => [
    ...[0,20,40].map(y=>({x1:offset,y1:y,x2:offset+100,y2:y})),
    ...[0,100].map(x=>({x1:offset+x,y1:0,x2:offset+x,y2:40})),
    {x1:offset+50,y1:20,x2:offset+50,y2:40}
  ];
  const fragments=[f('Title',45,5),f('A',10,25),f('B',70,25),f('Other',245,5),f('C',210,25),f('D',270,25)];
  const tables=detectTables(fragments,0,[...grid(0),...grid(200)]);
  expect(tables).toHaveLength(2); expect(headerMerges(tables[0])).toEqual(['A1:B1']);
  expect(tableRows(tables[0])[0]).toEqual(['Title','']);
  expect(unzipSync(xlsx(tables.map(tableRows),'en',tables.map(headerMerges)))['xl/worksheets/sheet2.xml']).toBeDefined();
});
it('extracts each segment from a single packed stroked path', async () => {
  const { rulingLines } = await import('./tableConversion');
  const rules = rulingLines(['constructPath'], [[20, [[0,0,0,1,100,0,0,0,20,1,100,20,0,0,0,1,0,20,0,100,0,1,100,20]], [0,0,100,20]]], {convertToViewportPoint:(x,y)=>[x,y]});
  expect(rules).toHaveLength(4);
});

it('shares mixed ruled and aligned tables across Markdown and DOCX and localizes sheets', async () => {
  const { formatTextPage } = await import('./textConversion');
  const { createDocx } = await import('./docxConversion');
  const rules = [0,50,100].map(x=>({x1:x,y1:0,x2:x,y2:40})).concat([0,20,40].map(y=>({x1:0,y1:y,x2:100,y2:y})));
  const page=[{...f('Name',5,5),rules},f('Qty',55,5),f('Pear',5,25),f('4',55,25),f('Product',5,100),f('Amount',55,100),f('Apple',5,115),f('12',55,115),f('Berry',5,130),f('24',55,130)];
  const tables=detectTables(page,0,rules); expect(tables).toHaveLength(2);
  expect(formatTextPage(page,true)).toContain('| Product | Amount |');
  const xml=strFromU8(unzipSync(await createDocx([page]))['word/document.xml']);
  expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
  expect(strFromU8(unzipSync(xlsx(tables.map(tableRows),'pt'))['xl/workbook.xml'])).toContain('name="Tabela 1"');
});
