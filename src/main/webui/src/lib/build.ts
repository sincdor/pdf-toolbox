import { decodePageContent } from './contentStreams';
import { applyContentEdits } from './existingText';
import { hasSignatureDictionary } from './contentSafety';
import { addNewFormFields, normalizeFields } from './createForms';
import { flattenPrintableAnnotations } from './flattenAnnotations';
import { BlendMode, degrees, PDFDocument, rgb, pushGraphicsState, popGraphicsState, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { anchorToPdf, centeredBox, numberAnchor, pageNumberLabel, watermarkAnchor } from './decorations';
import { watermarkImage } from './decodraw';
import { fillAndFlattenDoc, sourceHasFields, type FormWarning } from './forms';
import { INK_COLORS } from './ink';
import { BASELINE, isEncodable, isRedact, isTypedText, isWhiteout, layoutText, sanitizeText } from './marks';
import { displayToPdf, norm, pageGeom, placementAngle, placementBottomLeft } from './geometry';
import { createRasterizer } from './raster';
import { stripLinksToOtherPages } from './links';
import { exportRasterPageIds, pageUserUnit, rasterPageSize, REDACT_DEFAULT_DPI, REDACT_JPEG_QUALITY, type PageRasterizer } from './redact';
import { scanEffect, type ScanOptions } from './scan';
import { renderPlacementInk, type Signature } from './signatures';
import type { Doc, PageRef, Placement, Sources } from './types';
import { canvasBytes, mulberry32 } from './util';
import { AppError } from './errors';
import { applyOutputMetadata } from './metadata';
import { cropToPdf, fitA4 } from './pageLayout';
import { sourceOutlineTree, toOutlineItems } from './outlineTree';
import { writeOutline } from './outlines';
import { drawOcrLayer, wordsForPage, type OcrResults } from './ocr';

export interface BuildOptions {
  mode: 'vector' | 'scan';
  signal?: AbortSignal;
  ocr?: OcrResults;
  scan?: ScanOptions;
  sigs: Signature[];
  /** recebe os avisos de campos de formulário que não foi possível preencher/fixar */
  warnings?: FormWarning[];
  /** idioma do texto da numeração ("Página 3" / "Page 3"); por omissão português */
  lang?: 'pt' | 'en';
  /** resolução (dpi) das páginas com zonas ocultadas no modo normal; por omissão 200 */
  redactDpi?: number;
  /** substitui a rasterização por canvas (testes); recebe cada página que sai como imagem */
  rasterizer?: PageRasterizer;
}

/** Gera um PDF novo com as páginas indicadas (por omissão, todas), pela ordem do documento. */
export async function buildPdf(doc: Doc, pageIds: string[] | null, sources: Sources, opts: BuildOptions): Promise<Uint8Array> {
  opts.signal?.throwIfAborted();
  const byId = new Map(doc.pages.map(p => [p.id, p]));
  const pages = pageIds ? pageIds.flatMap(id => { const page = byId.get(id); return page ? [page] : []; }) : doc.pages;
  if (!pages.length) throw new AppError((t) => t.errors.noPages);
  return opts.mode === 'scan' ? buildScan(doc, pages, sources, opts) : buildVector(doc, pages, sources, opts);
}

async function buildVector(doc: Doc, pages: PageRef[], sources: Sources, opts: BuildOptions) {
  const out = await PDFDocument.create();
  // Páginas com zonas ocultadas, e todas as da mesma origem, saem como imagem: nunca se copiam do original
  // (ligações internas e recursos partilhados arrastariam o conteúdo ocultado).
  const redacted = exportRasterPageIds(doc, pages, sources);
  const libs = new Map<string, PDFDocument>();
  const contentOffsets = new Map<string, number>();
  const lib = async (id: string) => {
    let l = libs.get(id);
    if (!l) {
      const src = sources.get(id)!;
      l = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
      if (l.isEncrypted) throw new AppError((t) => t.errors.encrypted(src.name));
      const sourceEdits = pages.filter(p => p.src === id).flatMap(p => (doc.contentEdits ?? []).filter(e => e.pageId === p.id));
      if (sourceEdits.length && hasSignatureDictionary(l.getPage(0)) && sourceEdits.some(e => !e.signedConfirmed)) throw new AppError(t => t.existingText.signed);
      // as páginas copiadas não conservam campos que funcionem: preenche e fixa-os no conteúdo antes de copiar
      if (sourceHasFields(src)) {
        const editedIndices = new Set(pages.flatMap(p => p.src !== null && p.src === id && doc.contentEdits?.some(e => e.pageId === p.id) ? [p.index] : []));
        const originals = l.getPages().map((p, i) => editedIndices.has(i) ? decodePageContent(p) : undefined);
        const w = fillAndFlattenDoc(l, doc.formValues?.[id]);
        if (editedIndices.size) l = await PDFDocument.load(await l.save(), { ignoreEncryption: true });
        l.getPages().forEach((p, index) => {
          const before = originals[index];
          if (!before) return;
          const after = decodePageContent(p);
          // Flattening may wrap the original streams in graphics-state operators.
          // Locate the unchanged original bytes uniquely before adjusting edit offsets.
          let match = -1;
          for (let i = 0; i <= after.length - before.length; i++) {
            if (before.every((b, j) => after[i + j] === b)) { if (match !== -1) { match = -1; break; } match = i; }
          }
          contentOffsets.set(`${id}:${index}`, match);
        }); // chamar sempre: `warnings` é opcional
        opts.warnings?.push(...w);
      }
      // defesa em profundidade: ligações para páginas que não saem fariam o copyPages arrastá-las para o ficheiro
      stripLinksToOtherPages(l, new Set(pages.flatMap((p) => (p.src === id && !redacted.has(p.id) ? [p.index] : []))));
      libs.set(id, l);
    }
    return l;
  };

  // Copia as páginas de cada origem numa só chamada, para os recursos partilhados (fontes) não serem duplicados.
  const firstCopy = new Map<string, PDFPage>();
  const bySource = new Map<string, number[]>();
  for (const p of pages) {
    if (p.src === null || redacted.has(p.id)) continue;
    const list = bySource.get(p.src) ?? [];
    if (!list.includes(p.index)) list.push(p.index);
    bySource.set(p.src, list);
  }
  for (const [srcId, indices] of bySource) {
    if (opts.signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
    opts.signal?.throwIfAborted();
    const copied = await out.copyPages(await lib(srcId), indices);
    indices.forEach((idx, k) => firstCopy.set(`${srcId}:${idx}`, copied[k]));
  }

  let font: PDFFont | undefined;
  let allowed: Set<number> | undefined;
  let rasterizer = opts.rasterizer;
  let release = () => {};
  if (redacted.size && !rasterizer) {
    const rw: FormWarning[] = [];
    ({ raster: rasterizer, release } = await createRasterizer(doc, pages.filter((p) => redacted.has(p.id)), sources, {
      signal: opts.signal, sigs: opts.sigs, lang: opts.lang ?? 'pt', dpi: opts.redactDpi ?? REDACT_DEFAULT_DPI, quality: REDACT_JPEG_QUALITY, warnings: rw,
    }));
    for (const w of rw) if (!opts.warnings?.some((x) => x.field === w.field && x.kind === w.kind)) opts.warnings?.push(w);
  }
  try {
  // A numeração conta as páginas exportadas (uma seleção ou um ficheiro dividido é numerado 1..k), não o documento inteiro.
  for (const [pageIndex, page] of pages.entries()) {
    if (opts.signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
    opts.signal?.throwIfAborted();
    const g = pageGeom(page, sources);
    if (redacted.has(page.id)) {
      await addRasterPage(out, g, await rasterizer!(page, pageIndex, pages.length), pageUserUnit(page, sources), page);
      continue;
    }
    let pdfPage: PDFPage;
    if (page.src !== null) {
      const key = `${page.src}:${page.index}`;
      const first = firstCopy.get(key);
      if (first) {
        pdfPage = first;
        firstCopy.delete(key);
      } else {
        [pdfPage] = await out.copyPages(await lib(page.src), [page.index]); // página duplicada
      }
      out.addPage(pdfPage);
    } else {
      pdfPage = out.addPage([page.w, page.h]);
    }
    const edits = (doc.contentEdits ?? []).filter(e => e.pageId === page.id);
    const offset = page.src ? contentOffsets.get(`${page.src}:${page.index}`) ?? 0 : 0;
    try { if (edits.length && offset < 0) throw new Error('Original content not found'); applyContentEdits(pdfPage, edits.map(e => ({ ...e, start: e.formPath?.length ? e.start : e.start + offset, formPath: e.formPath?.length ? [e.formPath[0] + offset, ...e.formPath.slice(1)] : e.formPath })), true); } catch (error) { if (error instanceof AppError) throw error; throw new AppError(t => t.existingText.failed); }
    pdfPage.setRotation(degrees(g.rotation));
    if (page.crop) {
      const [x0, y0, x1, y1] = cropToPdf(page.crop, g.box, g.rotation);
      pdfPage.setMediaBox(x0, y0, x1 - x0, y1 - y0);
      pdfPage.setCropBox(x0, y0, x1 - x0, y1 - y0);
    }

    const words = doc.contentEdits?.some(e => e.pageId === page.id) ? undefined : wordsForPage(page, sources, opts.ocr, doc);
    if (words?.length) { font ??= await out.embedFont(StandardFonts.Helvetica); drawOcrLayer(pdfPage, font, words, g); }
    await drawDecorationsVector(out, pdfPage, g, pageIndex, pages.length, doc.decorations, opts.lang ?? 'pt');

    for (const p of doc.placements.filter((x) => x.pageId === page.id)) {
      if (isRedact(p)) continue; // só existe em páginas rasterizadas
      if (isWhiteout(p)) { drawWhiteout(pdfPage, p, g); continue; }
      if (isTypedText(p)) {
        font ??= await out.embedFont(StandardFonts.Helvetica);
        allowed ??= new Set(font.getCharacterSet());
        if (isEncodable(p.text ?? '', allowed)) { drawTypedText(pdfPage, font, p, g); continue; }
        // caracteres fora do WinAnsi: segue como imagem (mesmo aspeto sem irregularidades), para nada se perder
      }
      const pxPerPt = Math.min(4.2, 2400 / p.w); // ~300 dpi
      const ink = await renderPlacementInk(p, opts.sigs, pxPerPt);
      if (!ink) continue;
      const png = await out.embedPng(await canvasBytes(ink, 'image/png'));
      const [bx, by] = placementBottomLeft(p);
      const [x, y] = displayToPdf(bx, by, g.box, g.rotation);
      pdfPage.drawImage(png, {
        x, y, width: p.w, height: p.h,
        rotate: degrees(norm(g.rotation - placementAngle(p))),
        blendMode: BlendMode.Multiply,
      });
    }
  }
  } finally {
    release();
  }
  opts.signal?.throwIfAborted();
  applyOutputMetadata(out, doc.outputMeta, exportRasterPageIds(doc, pages, sources).size > 0);
  return finishPages(out, pages, doc, sources, false, opts.signal);
}

async function addRasterPage(out: PDFDocument, g: ReturnType<typeof pageGeom>, img: { bytes: Uint8Array; format: 'jpg' | 'png' }, userUnit = 1, page?: PageRef) {
  const image = img.format === 'png' ? await out.embedPng(img.bytes) : await out.embedJpg(img.bytes);
  const [w, h] = rasterPageSize(page?.crop?.w ?? g.width, page?.crop?.h ?? g.height, userUnit); // tamanho físico preservado (/UserUnit)
  out.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
}

/** Retângulo branco opaco (corretor), na posição/rotação da marca. Só esconde visualmente: o que está por baixo continua no PDF. */
export function drawWhiteout(pdfPage: PDFPage, p: Placement, g: ReturnType<typeof pageGeom>) {
  const [bx, by] = placementBottomLeft(p);
  const [x, y] = displayToPdf(bx, by, g.box, g.rotation);
  pdfPage.drawRectangle({ x, y, width: p.w, height: p.h, color: rgb(1, 1, 1), borderWidth: 0, rotate: degrees(norm(g.rotation - placementAngle(p))) });
}

function hexRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x808080;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const fontCache = new WeakMap<PDFDocument, Map<StandardFonts, PDFFont>>();
async function stdFont(out: PDFDocument, name: StandardFonts) {
  let m = fontCache.get(out);
  if (!m) fontCache.set(out, (m = new Map()));
  let f = m.get(name);
  if (!f) m.set(name, (f = await out.embedFont(name)));
  return f;
}

/**
 * Marca d'água e numeração de uma página, na posição da página MOSTRADA (depois de rodada).
 * Texto que a Helvetica não codifica vai como imagem, para nada se perder.
 */
export async function drawDecorationsVector(out: PDFDocument, pdfPage: PDFPage, g: ReturnType<typeof pageGeom>, index: number, count: number, deco: Doc['decorations'], lang: 'pt' | 'en') {
  const wm = deco?.watermark;
  if (wm?.enabled && wm.text.trim()) {
    const text = wm.text.replace(/\s+/g, ' ').trim().normalize('NFC'); // isEncodable normaliza; medir e desenhar tem de usar o mesmo texto
    const font = await stdFont(out, StandardFonts.HelveticaBold);
    const opacity = Math.min(1, Math.max(0, wm.opacity));
    if (isEncodable(text, new Set(font.getCharacterSet()))) {
      const a = watermarkAnchor(g.width, g.height, wm.fontSize, font.widthOfTextAtSize(text, wm.fontSize), wm.angle);
      const q = anchorToPdf(a, g.box, g.rotation);
      pdfPage.drawText(text, { x: q.x, y: q.y, size: wm.fontSize, font, color: hexRgb(wm.color), opacity, rotate: degrees(q.rotate) });
    } else {
      const img = watermarkImage(text, wm.fontSize, wm.color, Math.min(4, 2400 / Math.max(1, wm.fontSize * text.length * 0.6)));
      const png = await out.embedPng(await canvasBytes(img.canvas, 'image/png'));
      const bl = centeredBox(g.width / 2, g.height / 2, img.wPt, img.hPt, wm.angle);
      const q = anchorToPdf({ ...bl, angle: wm.angle }, g.box, g.rotation);
      pdfPage.drawImage(png, { x: q.x, y: q.y, width: img.wPt, height: img.hPt, rotate: degrees(q.rotate), opacity });
    }
  }
  const pn = deco?.pageNumbers;
  const label = pn?.enabled ? pageNumberLabel(index, count, pn, lang) : null;
  if (pn && label) {
    const font = await stdFont(out, StandardFonts.Helvetica);
    const a = numberAnchor(pn.position, g.width, g.height, pn.fontSize, font.widthOfTextAtSize(label, pn.fontSize));
    const q = anchorToPdf(a, g.box, g.rotation);
    pdfPage.drawText(label, { x: q.x, y: q.y, size: pn.fontSize, font, color: rgb(0.2, 0.2, 0.2), rotate: degrees(q.rotate) });
  }
}

/** Texto impresso como texto verdadeiro do PDF (Helvetica), na mesma posição/rotação que uma imagem. */
export function drawTypedText(pdfPage: PDFPage, font: PDFFont, p: Placement, g: ReturnType<typeof pageGeom>) {
  const allowed = new Set(font.getCharacterSet());
  const fs = p.fontSize ?? 14;
  const lay = layoutText(sanitizeText(p.text ?? '', allowed), fs, () => 0);
  const [bx, by] = placementBottomLeft(p);
  const [x, y] = displayToPdf(bx, by, g.box, g.rotation);
  const deg = norm(g.rotation - placementAngle(p));
  const th = (deg * Math.PI) / 180;
  const [R, G, B] = (INK_COLORS[p.color] ?? INK_COLORS.blue).rgb;
  lay.lines.forEach((line, i) => {
    if (!line.trim()) return;
    // posição local (a partir do canto inferior esquerdo da caixa, y para cima), rodada como a imagem
    const dx = lay.pad;
    const dy = p.h - lay.pad - i * lay.lh - BASELINE * fs;
    pdfPage.drawText(line, {
      x: x + dx * Math.cos(th) - dy * Math.sin(th),
      y: y + dx * Math.sin(th) + dy * Math.cos(th),
      size: fs, font, color: rgb(R / 255, G / 255, B / 255), rotate: degrees(deg),
    });
  });
}

async function buildScan(doc: Doc, pages: PageRef[], sources: Sources, opts: BuildOptions) {
  const scan = opts.scan ?? { dpi: 200, gray: false, intensity: 50 };
  const out = await PDFDocument.create();
  const rnd = mulberry32((Math.random() * 1e9) | 0);
  const s = scan.dpi / 72;
  let rasterizer = opts.rasterizer;
  let release = () => {};
  if (!rasterizer) {
    ({ raster: rasterizer, release } = await createRasterizer(doc, pages, sources, {
      signal: opts.signal, sigs: opts.sigs, lang: opts.lang ?? 'pt', dpi: scan.dpi, quality: 0.8, warnings: opts.warnings,
      effect: (c) => scanEffect(c, { gray: scan.gray, k: scan.intensity / 100, rnd, s }),
    }));
  }
  const unsafe = exportRasterPageIds(doc, pages, sources);
  let ocrFont: PDFFont | undefined;
  try {
    for (const [pageIndex, page] of pages.entries()) {
    if (opts.signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
    opts.signal?.throwIfAborted();
      const g = pageGeom(page, sources);
      await addRasterPage(out, g, await rasterizer(page, pageIndex, pages.length), pageUserUnit(page, sources), page);
      const words = unsafe.has(page.id) || doc.contentEdits?.some(e => e.pageId === page.id) ? undefined : wordsForPage(page, sources, opts.ocr, doc);
      if (words?.length) {
        ocrFont ??= await out.embedFont(StandardFonts.Helvetica);
        const unit = pageUserUnit(page, sources), crop = page.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
        const mapped = words.map(w => ({ ...w, x: (w.x - crop.x) * unit, y: (w.y - crop.y) * unit, w: w.w * unit, h: w.h * unit }));
        drawOcrLayer(out.getPage(out.getPageCount() - 1), ocrFont, mapped, { box: [0, 0, crop.w * unit, crop.h * unit], rotation: 0, width: crop.w * unit, height: crop.h * unit });
      }
    }
  } finally {
    release();
  }
  opts.signal?.throwIfAborted();
  applyOutputMetadata(out, doc.outputMeta, exportRasterPageIds(doc, pages, sources).size > 0);
  return finishPages(out, pages, doc, sources, true, opts.signal);
}

/** Embed composed pages so content and annotations receive exactly the same A4 transform. */
async function finishPages(intermediate: PDFDocument, pages: PageRef[], doc: Doc, sources: Sources, scan: boolean, signal?: AbortSignal) {
  const rasterIds = exportRasterPageIds(doc, pages, sources);
  signal?.throwIfAborted();
  const needsFit = pages.some((p) => p.fitA4);
  const fresh = !scan && !!doc.contentEdits?.some(e => pages.some(p => p.id === e.pageId));
  const final = needsFit || fresh ? await PDFDocument.create() : intermediate;
  if (fresh && !needsFit) {
    const copies = await final.copyPages(intermediate, pages.map((_, i) => i));
    copies.forEach(page => final.addPage(page));
  }
  if (needsFit) for (let i = 0; i < pages.length; i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    const ref = pages[i], original = intermediate.getPage(i);
    if (!ref.fitA4) { const [copy] = await final.copyPages(intermediate, [i]); final.addPage(copy); continue; }
    flattenPrintableAnnotations(intermediate, [original]);
    const box = original.getCropBox();
    const rotation = norm(original.getRotation().angle);
    const swap = rotation % 180 !== 0;
    const width = swap ? box.height : box.width, height = swap ? box.width : box.height;
    const fit = fitA4(width, height);
    original.pushOperators(pushGraphicsState(), popGraphicsState()); // blank pages also need a content stream
    const embedded = await final.embedPage(original, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const offsets: Record<number, [number, number]> = { 0: [0, 0], 90: [0, height], 180: [width, height], 270: [width, 0] };
    const [dx, dy] = offsets[rotation] ?? offsets[0];
    final.addPage([fit.width, fit.height]).drawPage(embedded, { x: fit.x + dx * fit.scale, y: fit.y + dy * fit.scale, width: box.width * fit.scale, height: box.height * fit.scale, rotate: degrees(-rotation) });
  }
  applyOutputMetadata(final, doc.outputMeta, rasterIds.size > 0);
  const newFields = normalizeFields(doc.newFields ?? []);
  for (const field of newFields) for (const w of field.widgets) {
    const ref = pages.find(p => p.id === w.pageId); if (!ref) continue;
    const g = pageGeom(ref, sources), crop = ref.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
    if (w.x < crop.x || w.y < crop.y || w.x + w.w > crop.x + crop.w || w.y + w.h > crop.y + crop.h) throw new AppError(t => t.createForms.invalid);
  }
  const usedFieldNames = new Set(newFields.map(f => f.name));
  const occurrenceName = (name: string, i: number) => { if (i === 0) return name; let candidate = `${name}__page_${i + 1}`; while (usedFieldNames.has(candidate)) candidate += '_'; usedFieldNames.add(candidate); return candidate; };
  const fields = newFields.flatMap(f => Array.from({ length: Math.max(0, ...f.widgets.map(w => pages.filter(p => p.id === w.pageId).length)) }, (_, occurrence) => ({ ...f, name: occurrenceName(f.name, occurrence), widgets: f.widgets.flatMap(w => {
    const i = pages.flatMap((p, index) => p.id === w.pageId ? [index] : [])[occurrence];
    if (i === undefined) return [];
    const ref = pages[i], g = pageGeom(ref, sources);
    w = { ...w, pageId: String(i) };
    const crop = ref.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
    const unit = (scan || rasterIds.has(ref.id)) ? pageUserUnit(ref, sources) : 1;
    if (ref.fitA4) { const fit = fitA4(crop.w * unit, crop.h * unit); return [{ ...w, x: fit.x + (w.x - crop.x) * unit * fit.scale, y: fit.y + (w.y - crop.y) * unit * fit.scale, w: w.w * unit * fit.scale, h: w.h * unit * fit.scale }]; }
    if (unit !== 1 || scan || rasterIds.has(ref.id)) return [{ ...w, x: (w.x - crop.x) * unit, y: (w.y - crop.y) * unit, w: w.w * unit, h: w.h * unit }];
    return [w];
  }) })).filter(f => f.widgets.length));
  const targets = new Map(pages.map((p, i) => {
    const pg = final.getPage(i), g = pageGeom(p, sources), raster = scan || rasterIds.has(p.id);
    const box = pg.getCropBox();
    return [String(i), { page: pg, box: (p.fitA4 || raster ? [box.x, box.y, box.x + box.width, box.y + box.height] : g.box) as import('./types').Box, rotation: p.fitA4 || raster ? 0 : g.rotation }] as const;
  }));
  try { if (fields.length) addNewFormFields(final, fields, targets, { flatten: doc.flattenNewFields }); } catch { throw new AppError(t => t.createForms.invalid); }
  try {
    // Bookmarks of files whose pages were rasterized for redaction are not carried over: titles could repeat hidden text.
    // Edited outlines drop the same titles: file bookmarks and headings detected in those files' text.
    const hidden = [...(doc.sensitiveSources ?? []), ...pages.flatMap(p => p.src !== null && rasterIds.has(p.id) ? [p.src] : [])];
    const tree = doc.outline ?? sourceOutlineTree({ pages: doc.pages, sensitiveSources: hidden }, sources);
    writeOutline(final, toOutlineItems(tree, pages.map(p => p.id), new Set(hidden)));
  } catch { throw new AppError(t => t.outline.invalid); }
  return final.save();
}
