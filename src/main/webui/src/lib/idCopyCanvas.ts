import { cooperate } from './cooperate';
import { PDFDocument } from 'pdf-lib';
import { cardLayout, homography, mapPoint, validCorners, type Quad } from './idCopy';
import { canvasBytes, mkCanvas } from './util';

export type CardImage = { canvas: HTMLCanvasElement; corners: Quad };
export async function makeIdCopy(cards: CardImage[], enhance: boolean, watermark: string, signal?: AbortSignal): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(), layout = cardLayout(), page = pdf.addPage([...layout.page]);
  for (let side = 0; side < 2; side++) {
    await cooperate(signal);
    const { canvas, corners } = cards[side];
    if (!validCorners(corners)) throw new Error('Invalid corners');
    const source = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const w = 1012, h = Math.round(w * 53.98 / 85.6), out = mkCanvas(w, h), ctx = out.getContext('2d')!, image = ctx.createImageData(w, h);
    const transform = homography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], corners);
    for (let y = 0; y < h; y++) {
    if (y % 32 === 0) await cooperate(signal);
    for (let x = 0; x < w; x++) {
      const p = mapPoint(transform, { x: x / (w - 1), y: y / (h - 1) });
      const sx = Math.max(0, Math.min(canvas.width - 1, p.x * (canvas.width - 1))), sy = Math.max(0, Math.min(canvas.height - 1, p.y * (canvas.height - 1)));
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(x0 + 1, canvas.width - 1), y1 = Math.min(y0 + 1, canvas.height - 1), dx = sx - x0, dy = sy - y0;
      const dst = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) image.data[dst + c] = (source.data[(y0 * canvas.width + x0) * 4 + c] * (1 - dx) + source.data[(y0 * canvas.width + x1) * 4 + c] * dx) * (1 - dy) + (source.data[(y1 * canvas.width + x0) * 4 + c] * (1 - dx) + source.data[(y1 * canvas.width + x1) * 4 + c] * dx) * dy;
      image.data[dst + 3] = 255;
    }
    }
    if (enhance) {
      const hist = new Uint32Array(256); for (let i = 0; i < image.data.length; i += 4) hist[Math.round(.299 * image.data[i] + .587 * image.data[i + 1] + .114 * image.data[i + 2])]++;
      const threshold = w * h * .01; let lo = 0, hi = 255, count = 0;
      while (lo < 254 && (count += hist[lo]) < threshold) lo++; count = 0;
      while (hi > lo + 1 && (count += hist[hi]) < threshold) hi--;
      if (hi - lo > 20) for (let i = 0; i < image.data.length; i += 4) for (let c = 0; c < 3; c++) image.data[i + c] = (image.data[i + c] - lo) * 255 / (hi - lo);
    }
    ctx.putImageData(image, 0, 0);
    if (watermark) {
      ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-Math.PI / 7); ctx.globalAlpha = .34; ctx.fillStyle = '#111'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center';
      for (let y = -h; y <= h; y += 100) for (let x = -w; x <= w; x += 850) ctx.fillText(watermark, x, y, 800);
      ctx.restore();
    }
    const img = await pdf.embedPng(await canvasBytes(out, 'image/png'));
    page.drawImage(img, { x: layout.x, y: layout.y[side], width: layout.width, height: layout.height });
  }
  await cooperate(signal);
  return pdf.save();
}
