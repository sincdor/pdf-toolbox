import { PDFDocument, degrees, rgb, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import { A4, norm } from './geometry';
import { flattenPrintableAnnotations } from './flattenAnnotations';

export type Imposition = '2' | '4' | 'booklet';
export function bookletOrder(count: number): (number | null)[] {
  const n = Math.ceil(count / 4) * 4, result: (number | null)[] = [];
  for (let i = 0; i < n / 4; i++) for (const p of [n - 2 * i, 1 + 2 * i, 2 + 2 * i, n - 1 - 2 * i]) result.push(p <= count ? p - 1 : null);
  return result;
}
export function sheetSlots(mode: Imposition, margin = 18, landscape = mode !== '4') {
  const [width, height] = landscape ? [A4[1], A4[0]] : A4;
  const cols = 2, rows = mode === '4' ? 2 : 1;
  const w = (width - margin * 2) / cols, h = (height - margin * 2) / rows;
  return { width, height, slots: Array.from({ length: cols * rows }, (_, i) => ({ x: margin + (i % cols) * w, y: height - margin - (Math.floor(i / cols) + 1) * h, w, h })) };
}
export async function imposePdf(bytes: Uint8Array, mode: Imposition, borders: boolean, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const input = await PDFDocument.load(bytes, { updateMetadata: false });
  const output = await PDFDocument.create();
  const title = input.getTitle(), author = input.getAuthor(), subject = input.getSubject(), keywords = input.getKeywords(), creator = input.getCreator(), producer = input.getProducer();
  if (title) output.setTitle(title); if (author) output.setAuthor(author); if (subject) output.setSubject(subject);
  if (keywords) output.setKeywords([keywords]); if (creator) output.setCreator(creator); if (producer) output.setProducer(producer);
  const pages = input.getPages();
  flattenPrintableAnnotations(input);
  for (const page of pages) page.pushOperators(pushGraphicsState(), popGraphicsState());
  const embeddedPages = await output.embedPages(pages, pages.map(page => {
    const box = page.getCropBox();
    return { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
  }));
  const order = mode === 'booklet' ? bookletOrder(pages.length) : pages.map((_, i) => i);
  // Choose the sheet orientation that gives the source pages the most room.
  const score = (landscape: boolean) => {
    const slot = sheetSlots(mode, 18, landscape).slots[0];
    return pages.reduce((sum, page) => { const box = page.getCropBox(), swap = norm(page.getRotation().angle) % 180 !== 0; const w = swap ? box.height : box.width, h = swap ? box.width : box.height; return sum + Math.min(slot.w / w, slot.h / h); }, 0);
  };
  const layout = sheetSlots(mode, 18, mode === 'booklet' || score(true) >= score(false));
  for (let start = 0; start < order.length; start += layout.slots.length) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    const sheet = output.addPage([layout.width, layout.height]);
    for (let j = 0; j < layout.slots.length; j++) {
      const slot = layout.slots[j], index = order[start + j];
      if (index == null) continue;
      const page = pages[index], box = page.getCropBox(), rotation = norm(page.getRotation().angle);
      const swap = rotation % 180 !== 0, w = swap ? box.height : box.width, h = swap ? box.width : box.height;
      const scale = Math.min(slot.w / w, slot.h / h), x = slot.x + (slot.w - w * scale) / 2, y = slot.y + (slot.h - h * scale) / 2;
      const embedded = embeddedPages[index];
      const offsets: Record<number, [number, number]> = { 0: [0, 0], 90: [0, h], 180: [w, h], 270: [w, 0] };
      const [dx, dy] = offsets[rotation] ?? offsets[0];
      sheet.drawPage(embedded, { x: x + dx * scale, y: y + dy * scale, width: box.width * scale, height: box.height * scale, rotate: degrees(-rotation) });
      if (borders) sheet.drawRectangle({ x, y, width: w * scale, height: h * scale, borderColor: rgb(.5, .5, .5), borderWidth: .4 });
    }
  }
  signal?.throwIfAborted();
  return output.save();
}
