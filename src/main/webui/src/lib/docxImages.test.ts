import { it, expect, vi } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unzipSync } from 'fflate';
import { docxPageImages, visibleImagePixels } from './docxImages';
import { createDocx } from './docxConversion';
import type { Doc, Source } from './types';

it('embeds a drawn image from a generated page and rejects redacted pages', async () => {
  const pdf=await PDFDocument.create(), c=pdf.context, p=pdf.addPage([200,200]);
  const image=c.register(c.flateStream(Uint8Array.of(255,0,0),{Type:'XObject',Subtype:'Image',Width:1,Height:1,ColorSpace:'DeviceRGB',BitsPerComponent:8}));
  p.node.set(PDFName.of('Resources'),c.obj({XObject:{Im:image}}));
  p.node.set(PDFName.of('Contents'),c.register(c.flateStream('q 40 0 0 40 20 20 cm /Im Do Q q 30 0 0 30 100 100 cm /Im Do Q')));
  const bytes=await pdf.save(), task=pdfjs.getDocument({data:bytes.slice(),useSystemFonts:true});
  const proxy=await task.promise; const page={id:'p',src:'s',index:0,rot:0} as const;
  const doc:Doc={pages:[page],placements:[]};
  const sources=new Map([['s',{id:'s',name:'a.pdf',bytes,pdf:proxy,pages:[{view:[0,0,200,200],rotate:0}]} as unknown as Source]]);
  const renderedPage = await proxy.getPage(1); vi.spyOn(renderedPage, 'render').mockImplementation((params) => { const ctx = params.canvasContext as unknown as { pixels: Uint8ClampedArray }; if (!(params as unknown as {operationsFilter?: unknown}).operationsFilter) ctx.pixels[0] = 255; return {promise:Promise.resolve()} as ReturnType<typeof renderedPage.render>; });
  vi.stubGlobal('document',{createElement:()=>{ const ctx={pixels:new Uint8ClampedArray(200*200*4),getImageData(){return {data:this.pixels};},createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:()=>{}}; return {getContext:()=>ctx,toBlob:(fn:(v:Blob)=>void)=>fn(new Blob([Uint8Array.of(137,80,78,71)]))}; }});
  try {
    const images=await docxPageImages(doc,sources,[0],new AbortController().signal);
    expect(images[0]).toHaveLength(2);
    expect(Object.keys(unzipSync(await createDocx([[]],images))).some(n=>n.startsWith('word/media/'))).toBe(true);
    const redacted={...doc,placements:[{id:'r',pageId:'p',kind:'redact'}]} as Doc;
    expect(await docxPageImages(redacted,sources,[0],new AbortController().signal)).toEqual([[]]);
  } finally { vi.unstubAllGlobals(); await task.destroy(); }
});

it('excludes fully covered pixels and makes unchanged pixels transparent', () => {
  const full = Uint8ClampedArray.from([10,20,30,255, 5,5,5,255, 40,50,60,255]);
  const without = Uint8ClampedArray.from([0,0,0,255, 5,5,5,255, 0,0,0,255]);
  expect(visibleImagePixels(full,full,3,1)).toBeUndefined();
  const result=visibleImagePixels(full,without,3,1)!;
  expect(result.width).toBe(3); expect([...result.pixels.slice(4,8)]).toEqual([0,0,0,0]);
});

it('renders clipped and covered draws using a real canvas', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const pdf=await PDFDocument.create(), c=pdf.context, p=pdf.addPage([100,100]);
  const image=c.register(c.flateStream(Uint8Array.of(255,0,0),{Type:'XObject',Subtype:'Image',Width:1,Height:1,ColorSpace:'DeviceRGB',BitsPerComponent:8}));
  p.node.set(PDFName.of('Resources'),c.obj({XObject:{Im:image}}));
  p.node.set(PDFName.of('Contents'),c.register(c.flateStream('q 0 0 10 20 re W n 20 0 0 20 0 0 cm /Im Do Q q 20 0 0 20 30 0 cm /Im Do Q 1 1 1 rg 30 0 20 20 re f q 0 0 1 1 re W n 20 0 0 20 70 0 cm /Im Do Q')));
  const bytes=await pdf.save(), task=pdfjs.getDocument({data:bytes.slice(),useSystemFonts:true});
  const proxy=await task.promise, page={id:'p',src:'s',index:0,rot:0} as const;
  const sources=new Map([['s',{id:'s',name:'a.pdf',bytes,pdf:proxy,pages:[{view:[0,0,100,100],rotate:0}]} as unknown as Source]]);
  vi.stubGlobal('document',{createElement:()=>{const canvas=createCanvas(1,1); return Object.assign(canvas,{toBlob:(fn:(v:Blob)=>void)=>fn(new Blob([new Uint8Array(canvas.toBuffer('image/png'))]))});}});
  try {
    const images=await docxPageImages({pages:[page],placements:[]},sources,[0],new AbortController().signal);
    expect(images[0]).toHaveLength(1); expect(images[0][0].width).toBe(10); expect(images[0][0].height).toBe(20);
  } finally {vi.unstubAllGlobals();await task.destroy();}
});
