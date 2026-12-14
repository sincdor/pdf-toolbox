import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { createDocx, reconstructPage } from './docxConversion';

describe('DOCX conversion', () => {
  it('creates an editable document with escaped text and page breaks, without embedding source pages', async () => {
    const bytes = await createDocx([[{ text: 'Hello & <world>', x: 0, y: 0, w: 90, h: 10 }], [{ text: 'Second', x: 0, y: 0, w: 40, h: 10 }]]);
    const files = unzipSync(bytes);
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('Hello &amp; &lt;world&gt;');
    expect(xml).toContain('Second');
    expect(xml).toContain('w:pageBreakBefore');
    expect(Object.keys(files).some(name => name.startsWith('word/media/'))).toBe(false);
  });
  it('supports empty pages', async () => {
    const files = unzipSync(await createDocx([[], []]));
    expect(strFromU8(files['word/document.xml'])).toContain('w:pageBreakBefore');
  });
});


describe('layout reconstruction', () => {
  const f = (text: string, x: number, y: number, h = 10, fontName?: string) => ({ text, x, y, w: 30, h, fontName });
  it('joins wrapped lines but separates indented and widely spaced paragraphs', () => {
    const blocks = reconstructPage([f('first', 0, 0), f('continued', 0, 12), f('indented', 30, 24), f('later', 0, 60)]);
    expect(blocks.map(b => b.type === 'paragraph' ? b.lines.length : 0)).toEqual([2, 1, 1]);
  });
  it('detects a multi-fragment heading and preserves bold and italic runs', async () => {
    const page = [f('Annual', 0, 0, 18, 'Example-Bold'), f('Report', 40, 0, 18, 'Example-Italic'), f('body', 0, 30), f('more', 0, 42), f('text', 0, 54)];
    const xml = strFromU8(unzipSync(await createDocx([page]))['word/document.xml']);
    expect(xml).toContain('Heading2'); expect(xml).toContain('<w:b/>'); expect(xml).toContain('<w:i/>');
  });
  it('reads aligned two-column prose in column order', async () => {
    const page = [0, 12, 24].flatMap((y, i) => [f(`left${i}`, 0, y), f(`right${i}`, 80, y)]);
    const xml = strFromU8(unzipSync(await createDocx([page]))['word/document.xml']);
    expect(xml).not.toContain('<w:tbl>'); expect(xml.indexOf('left2')).toBeLessThan(xml.indexOf('right0'));
    expect(reconstructPage(page.slice(0, 4)).some(b => b.type === 'table')).toBe(false);
  });
});

it('preserves each table cell emphasis and embeds supplied visible images', async () => {
  const f = (text:string,x:number,y:number,fontName?:string) => ({text,x,y,w:20,h:10,fontName});
  const page=[0,15,30].flatMap((y,i)=>[f(`a${i}`,0,y),f(`b${i}`,80,y,'BoldItalic')]);
  page[0] = {...page[0], rules: [0,50,100].map(x=>({x1:x,y1:-5,x2:x,y2:45})).concat([-5,10,25,45].map(y=>({x1:0,y1:y,x2:100,y2:y})))} as typeof page[0];
  const files=unzipSync(await createDocx([page],[[{bytes:Uint8Array.of(137,80,78,71),format:'png',width:20,height:20}]]));
  const xml=strFromU8(files['word/document.xml']);
  expect(xml).toMatch(/<w:tbl>/); expect(xml).toMatch(/<w:b\/>.*<w:i\/>/); expect(Object.keys(files).some(n=>n.startsWith('word/media/'))).toBe(true);
});

it('orders rotated runs and emits real numbered lists and font flags', async () => {
  const rotated = [{text:'Second',x:10,y:10,w:10,h:30,dx:0,dy:-1},{text:'First',x:10,y:50,w:10,h:30,dx:0,dy:-1}];
  const xml = strFromU8(unzipSync(await createDocx([rotated,[{text:'1. Item',x:0,y:0,w:40,h:10,bold:true,italic:true}]]))['word/document.xml']);
  expect(xml.indexOf('First')).toBeLessThan(xml.indexOf('Second'));
  expect(xml).toContain('<w:numPr>'); expect(xml).toContain('<w:b/>'); expect(xml).toContain('<w:i/>');
});

it('reconstructs generated PDF columns and rotated text in DOCX order', async () => {
  const { PDFDocument, degrees } = await import('pdf-lib');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { textRunBounds } = await import('./textConversion');
  const pdf = await PDFDocument.create(); const p = pdf.addPage([400,400]);
  for (let i=0;i<3;i++) { p.drawText(`Left${i}`,{x:20,y:350-i*20}); p.drawText(`Right${i}`,{x:240,y:350-i*20}); }
  const rotated = pdf.addPage([400,400]); rotated.drawText('First',{x:100,y:100,rotate:degrees(90)}); rotated.drawText('Second',{x:100,y:160,rotate:degrees(90)});
  const task=pdfjs.getDocument({data:await pdf.save(),useSystemFonts:true});
  try { const loaded=await task.promise; const pages=[];
    for(let i=1;i<=2;i++) { const pg=await loaded.getPage(i), vp=pg.getViewport({scale:1}), content=await pg.getTextContent(); pages.push(content.items.flatMap(item=>'str' in item && item.str.trim() ? [{text:item.str,...textRunBounds(item.transform,item.width,vp)}] : [])); }
    const xml=strFromU8(unzipSync(await createDocx(pages))['word/document.xml']);
    expect(xml.indexOf('Left2')).toBeLessThan(xml.indexOf('Right0')); expect(xml.indexOf('First')).toBeLessThan(xml.indexOf('Second'));
  } finally {await task.destroy();}
});

it('can cancel reconstruction between pages', async () => {
  const controller=new AbortController();
  const promise=createDocx([[],[],[]],[],controller.signal);
  setTimeout(()=>controller.abort(),0);
  await expect(promise).rejects.toMatchObject({name:'AbortError'});
});
