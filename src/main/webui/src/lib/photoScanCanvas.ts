import { cooperate } from './cooperate';
import { PDFDocument } from 'pdf-lib';
import { A4 } from './geometry';
import { homography, mapPoint, validCorners, type Quad } from './idCopy';
import { adaptiveThreshold, fitOnPage, landscape, paperAspect, photoPaperSize } from './photoScan';
import { canvasBytes, mkCanvas } from './util';

export type ScanMode = 'color' | 'gray' | 'bw';
export type PaperSize = 'a4' | 'letter' | 'auto';
export async function makePhotoScan(canvas: HTMLCanvasElement, corners: Quad, mode: ScanMode, rotation: number, paper: PaperSize, signal?: AbortSignal): Promise<Uint8Array> {
  if (!validCorners(corners)) throw new Error('Invalid corners');
  const wide = landscape(corners, canvas.width, canvas.height);
  const portraitAspect = paper === 'letter' ? 8.5 / 11 : A4[0] / A4[1];
  const aspect = paper === 'auto' ? paperAspect(corners, canvas.width, canvas.height) : wide ? 1 / portraitAspect : portraitAspect;
  const w = Math.max(1, Math.round(aspect >= 1 ? 2100 : 2100 * aspect)), h = Math.max(1, Math.round(aspect >= 1 ? 2100 / aspect : 2100));
  const out = mkCanvas(w, h), ctx = out.getContext('2d')!, image = ctx.createImageData(w, h), src = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  const transform = homography([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}], corners);
  for (let y = 0; y < h; y++) {
    if (y % 32 === 0) await cooperate(signal);
    for (let x = 0; x < w; x++) {
    const p = mapPoint(transform, {x:(x + 2)/(w + 3), y:(y + 2)/(h + 3)}), sx = Math.max(0, Math.min(canvas.width-1, p.x*(canvas.width-1))), sy = Math.max(0, Math.min(canvas.height-1, p.y*(canvas.height-1))), x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0+1,canvas.width-1), y1 = Math.min(y0+1,canvas.height-1), dx = sx-x0, dy = sy-y0, dst = (y*w+x)*4;
    for (let c = 0; c < 3; c++) image.data[dst+c] = (src[(y0*canvas.width+x0)*4+c]*(1-dx)+src[(y0*canvas.width+x1)*4+c]*dx)*(1-dy)+(src[(y1*canvas.width+x0)*4+c]*(1-dx)+src[(y1*canvas.width+x1)*4+c]*dx)*dy;
    image.data[dst+3] = 255;
    }
  }
  await cooperate(signal);
  if (mode === 'bw') adaptiveThreshold(image.data, w, h, 25);
  if (mode === 'gray') for (let i = 0; i < image.data.length; i += 4) image.data[i] = image.data[i+1] = image.data[i+2] = .299*image.data[i]+.587*image.data[i+1]+.114*image.data[i+2];
  ctx.putImageData(image, 0, 0);
  const turns = ((rotation % 4) + 4) % 4, rotated = mkCanvas(turns % 2 ? h : w, turns % 2 ? w : h), rc = rotated.getContext('2d')!;
  rc.translate(rotated.width/2, rotated.height/2); rc.rotate(turns*Math.PI/2); rc.drawImage(out,-w/2,-h/2);
  const pdf = await PDFDocument.create(), isWide = rotated.width > rotated.height, size = photoPaperSize(paper, isWide);
  const bytes = await canvasBytes(rotated, mode === 'bw' ? 'image/png' : 'image/jpeg', .92), img = mode === 'bw' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  await cooperate(signal);
  pdf.addPage(size).drawImage(img, fitOnPage(rotated.width / rotated.height, size[0], size[1])); return pdf.save();
}
