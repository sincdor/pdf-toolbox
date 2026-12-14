import { isSafeComparisonSource } from './compareSafety';
import { requiresComposedOcr } from './textConversion';
import { sourceHasFields } from './forms';
import { pageGeom } from './geometry';
import { pdfjs } from './pdfjs';
import type { Doc, Sources } from './types';

export interface DocxImage { bytes: Uint8Array; format: 'png' | 'jpg'; width: number; height: number }

/** Keep only pixels whose final appearance depends on the image operation. */
export function visibleImagePixels(full: Uint8ClampedArray, without: Uint8ClampedArray, width: number, height: number): { x: number; y: number; width: number; height: number; pixels: Uint8ClampedArray } | undefined {
  let left=width, top=height, right=-1, bottom=-1;
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const i=(y*width+x)*4;
    if (full[i]!==without[i] || full[i+1]!==without[i+1] || full[i+2]!==without[i+2] || full[i+3]!==without[i+3]) {
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
    }
  }
  if (right<left) return undefined;
  const w=right-left+1, h=bottom-top+1, pixels=new Uint8ClampedArray(w*h*4);
  for (let y=top;y<=bottom;y++) for (let x=left;x<=right;x++) {
    const i=(y*width+x)*4, j=((y-top)*w+x-left)*4;
    if (full[i]!==without[i] || full[i+1]!==without[i+1] || full[i+2]!==without[i+2] || full[i+3]!==without[i+3]) pixels.set(full.subarray(i,i+4),j);
  }
  return {x:left,y:top,width:w,height:h,pixels};
}

/** Compare final page rendering with each image operation suppressed. PDF.js applies
 * the original clipping, forms, grouped/repeated draws and subsequent painting. */
export async function docxPageImages(doc: Doc, sources: Sources, indices: number[], signal: AbortSignal): Promise<DocxImage[][]> {
  const result: DocxImage[][] = [];
  for (const index of indices) {
    signal.throwIfAborted(); const page=doc.pages[index], source=page.src === null ? undefined : sources.get(page.src);
    if (page.src === null || !source?.pdf || sourceHasFields(source) || requiresComposedOcr(doc,page) || !isSafeComparisonSource(source,doc,sources)) { result.push([]); continue; }
    const pg=await source.pdf.getPage(page.index+1), vp=pg.getViewport({scale:1,rotation:pageGeom(page,sources).rotation});
    if ((await pg.getAnnotations()).some(a=>a.subtype !== 'Link')) { result.push([]); continue; }
    const ops=await pg.getOperatorList(); signal.throwIfAborted();
    const names=new Map(Object.entries(pdfjs.OPS).map(([name,value])=>[value,name]));
    const imageOps=ops.fnArray.flatMap((op,i) => /^paint(?:InlineImageXObject|ImageXObject|JpegXObject|ImageMaskXObject)/.test(names.get(op) ?? '') ? [i] : []);
    if (!imageOps.length) { result.push([]); continue; }
    const width=Math.ceil(vp.width), height=Math.ceil(vp.height);
    const render=async (omit?: number) => {
      const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height;
      const context=canvas.getContext('2d'); if (!context) throw new Error('Canvas unavailable');
      await pg.render({canvas,canvasContext:context,viewport:vp, operationsFilter: omit === undefined ? undefined : (i:number) => i !== omit} as Parameters<typeof pg.render>[0]).promise;
      signal.throwIfAborted(); return context.getImageData(0,0,width,height).data;
    };
    const full=await render(), images:DocxImage[]=[];
    for (const op of imageOps) {
      const visible=visibleImagePixels(full,await render(op),width,height); if (!visible) continue;
      const crop=document.createElement('canvas'); crop.width=visible.width; crop.height=visible.height;
      const ctx=crop.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable');
      const data=ctx.createImageData(visible.width,visible.height); data.data.set(visible.pixels); ctx.putImageData(data,0,0);
      const blob=await new Promise<Blob | null>(resolve=>crop.toBlob(resolve,'image/png')); signal.throwIfAborted();
      if (blob) images.push({bytes:new Uint8Array(await blob.arrayBuffer()),format:'png',width:visible.width,height:visible.height});
    }
    result.push(images);
  }
  return result;
}
