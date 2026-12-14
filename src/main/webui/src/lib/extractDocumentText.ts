import { safeTableOperators, rulingLines } from './tableConversion';
import { abortable } from './abortable';
import { pdfjs } from './pdfjs';
import { isSafeComparisonSource } from './compareSafety';
import { sourceHasFields } from './forms';
import { pageGeom, pdfRectToDisplay } from './geometry';
import { startOcrWorker } from './ocrWorker';
import { createRasterizer } from './raster';
import { safeSourceText, textRunBounds, type TextFragment } from './textConversion';
import type { Doc, Sources } from './types';
import type { Signature } from './signatures';

export async function extractDocumentText(doc: Doc, sources: Sources, sigs: Signature[], indices: number[], lang: 'pt' | 'en' | 'both', abort: AbortController, onProgress: (page: number, total: number) => void, normalize = false): Promise<TextFragment[][]> {
  let release = () => {};
  const worker: { current: import('tesseract.js').Worker | null } = { current: null };
  const startup: { current: { cancel(): void } | null } = { current: null };
  const cancel = () => { startup.current?.cancel(); void worker.current?.terminate(); };
  abort.signal.addEventListener('abort', cancel);
  try {
      const pages = indices.map(i => doc.pages[i]);
      const raster = await createRasterizer(doc, pages, sources, { sigs, lang: lang === 'both' ? 'en' : lang, dpi: 180, quality: 1, format: 'png', signal: abort.signal }); release = raster.release;
      const output: TextFragment[][] = [];
      for (const [i, page] of pages.entries()) {
        abort.signal.throwIfAborted();
        onProgress(i + 1, pages.length);
        let fragments: TextFragment[] = [];
        if (page.src !== null && !sourceHasFields(sources.get(page.src)) && !!sources.get(page.src) && isSafeComparisonSource(sources.get(page.src)!, doc, sources)) {
          fragments = await safeSourceText(doc, page, async () => {
          const pg = await sources.get(page.src)!.pdf!.getPage(page.index + 1);
          const g = pageGeom(page, sources); const vp = pg.getViewport({ scale: 1, rotation: g.rotation });
          // With `normalize`, coordinates are converted to display points (the placement space), whatever /UserUnit says.
          const unit = normalize && vp.width > 0 ? g.width / vp.width : 1;
          const annotations = await pg.getAnnotations();
          const operators = await pg.getOperatorList();
          const names = new Map(Object.entries(pdfjs.OPS).map(([name, value]) => [value, name]));
          if (annotations.some(a => a.subtype !== 'Link') || !safeTableOperators(operators.fnArray.map(op => names.get(op) ?? ''), operators.argsArray as unknown[][], [pdfjs.OPS.stroke, pdfjs.OPS.closeStroke])) return [];
          const content = await pg.getTextContent();
          const links = annotations.flatMap(a => a.subtype === 'Link' && typeof a.url === 'string' && Array.isArray(a.rect) ? [{ ...pdfRectToDisplay(a.rect as [number,number,number,number], g.box, g.rotation), url: a.url }] : []);
          const extracted: TextFragment[] = content.items.flatMap(item => {
            if (!('str' in item) || !item.str.trim()) return [];
            const bounds = textRunBounds(item.transform, Math.abs(item.width), vp);
            const { x: px, y, w, h, dx, dy } = bounds;
            if (px < 0 || y < 0 || px + w > vp.width || y + h > vp.height) return [];
            const link = links.find(l => px >= l.x && px <= l.x + l.w && y + h >= l.y && y + h <= l.y + l.h);
            const font = (pg.commonObjs.has(item.fontName) ? pg.commonObjs.get(item.fontName) : undefined) as { name?: string; bold?: boolean; italic?: boolean; flags?: number } | undefined;
            return [{ text: item.str, x: px * unit, y: y * unit, w: w * unit, h: h * unit, dx, dy, url: link?.url, fontName: font?.name ?? content.styles[item.fontName]?.fontFamily, bold: font?.bold || !!(font?.flags && (font.flags & 262144)), italic: font?.italic || !!(font?.flags && (font.flags & 64)) }];
          });
          if (extracted.length) extracted[0].rules = rulingLines(operators.fnArray.map(op => names.get(op) ?? ''), operators.argsArray as unknown[][], vp);
          // Overlapping glyph runs may conceal one another; recognize the rendered page instead.
          if (extracted.some((a, i) => extracted.slice(i + 1).some(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))) return [];
          return extracted;
          });
        }
        if (!fragments.length) {
          if (!worker.current) {
            const { createWorker } = await import('tesseract.js'); abort.signal.throwIfAborted();
            const base = new URL('ocr/', document.baseURI).href;
            const s = startOcrWorker<import('tesseract.js').Worker>((onWorkerCreated, errorHandler) => createWorker(lang === 'both' ? 'por+eng' : lang === 'pt' ? 'por' : 'eng', 1, { workerPath: `${base}worker.min.js`, corePath: `${base}tesseract-core-lstm.wasm.js`, langPath: base, gzip: true, workerBlobURL: false, cacheMethod: 'none', onWorkerCreated, errorHandler } as Parameters<typeof createWorker>[2]));
            startup.current = s; worker.current = await s.startup; startup.current = null;
          }
          abort.signal.throwIfAborted();
          const image = await raster.raster(page, i, pages.length);
          abort.signal.throwIfAborted();
          const data = await abortable(worker.current.recognize(new Blob([new Uint8Array(image.bytes)], { type: 'image/png' }), {}, { blocks: true }), abort.signal);
          // Recognised pixels -> display points of the uncropped page: the image holds the (possibly cropped) page.
          let k = 1, ox = 0, oy = 0;
          if (normalize) {
            const g = pageGeom(page, sources); const imgW = new DataView(image.bytes.buffer, image.bytes.byteOffset).getUint32(16);
            k = (page.crop?.w ?? g.width) / imgW; ox = page.crop?.x ?? 0; oy = page.crop?.y ?? 0;
          }
          fragments = (data.data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))).map(w => ({ text: w.text, x: w.bbox.x0 * k + ox, y: w.bbox.y0 * k + oy, w: (w.bbox.x1-w.bbox.x0) * k, h: (w.bbox.y1-w.bbox.y0) * k }));
        }
        output.push(fragments);
      }
    abort.signal.throwIfAborted();
    return output;
  } finally {
    abort.signal.removeEventListener('abort', cancel);
    release(); startup.current?.cancel(); if (worker.current) void worker.current.terminate();
  }
}
