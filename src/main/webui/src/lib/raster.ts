import { editedSource } from './existingText';
import { forEachCooperative } from './cooperative';
import { drawDecorationsCanvas } from './decodraw';
import { fillAndFlatten, sourceHasFields, type FormWarning } from './forms';
import { pageGeom, placementAngle } from './geometry';
import { isRedact, isWhiteout } from './marks';
import { overlayScale, type PageRasterizer } from './redact';
import { renderPage } from './render';
import { renderPlacementInk, type Signature } from './signatures';
import type { Doc, PageRef, Sources } from './types';
import { canvasBytes } from './util';

/** Folga (px) das caixas pretas para o anti-aliasing nunca deixar passar uma linha de pixels. */
const REDACT_BLEED = 1;

/**
 * Desenha por cima de uma página já renderizada tudo o que o documento lhe acrescenta:
 * numeração/marca d'água, tinta, e os retângulos (preto sólido nas ocultações, branco no corretor), pela ordem das marcas.
 */
export async function paintPageOverlays(ctx: CanvasRenderingContext2D, page: PageRef, sources: Sources, doc: Doc, sigs: Signature[], s: number, index: number, count: number, lang: 'pt' | 'en') {
  const g = pageGeom(page, sources);
  drawDecorationsCanvas(ctx, g.width, g.height, s, index, count, doc.decorations, lang);
  for (const p of doc.placements.filter((x) => x.pageId === page.id)) {
    if (isRedact(p) || isWhiteout(p)) {
      const bleed = isRedact(p) ? REDACT_BLEED : 0;
      ctx.save();
      ctx.fillStyle = isRedact(p) ? '#000' : '#fff';
      ctx.translate((p.x + p.w / 2) * s, (p.y + p.h / 2) * s);
      ctx.rotate((placementAngle(p) * Math.PI) / 180);
      ctx.fillRect((-p.w * s) / 2 - bleed, (-p.h * s) / 2 - bleed, p.w * s + bleed * 2, p.h * s + bleed * 2);
      ctx.restore();
      continue;
    }
    const ink = await renderPlacementInk(p, sigs, s);
    if (!ink) continue;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate((p.x + p.w / 2) * s, (p.y + p.h / 2) * s);
    ctx.rotate((placementAngle(p) * Math.PI) / 180);
    ctx.drawImage(ink, (-p.w * s) / 2, (-p.h * s) / 2, p.w * s, p.h * s);
    ctx.restore();
  }
}

export interface RasterizerOptions {
  sigs: Signature[];
  lang: 'pt' | 'en';
  dpi: number;
  /** qualidade do JPEG, 0..1 */
  quality: number;
  /** formato de saída; omissão = jpg */
  format?: 'jpg' | 'png';
  /** passo final sobre o canvas (efeito de digitalização); ausente = nenhum */
  effect?: (c: HTMLCanvasElement) => HTMLCanvasElement;
  warnings?: FormWarning[];
  signal?: AbortSignal;
}

/**
 * Rasteriza páginas do documento (pdf.js + marcas + decorações). Partilhado pelo modo digitalizado e pelas ocultações.
 * As origens com formulário são preenchidas e fixadas primeiro, para as páginas mostrarem os valores.
 * `release` fecha os documentos pdf.js abertos para isso.
 */
export async function createRasterizer(doc: Doc, pages: PageRef[], sources: Sources, o: RasterizerOptions): Promise<{ raster: PageRasterizer; release: () => void }> {
  o.signal?.throwIfAborted();
  const { sources: shown, release } = await filledSources(doc, pages, sources, o.warnings, o.signal);
  if (o.signal?.aborted) { release(); o.signal.throwIfAborted(); }
  const raster: PageRasterizer = async (page, index, count, dpi) => {
    o.signal?.throwIfAborted();
    const s = (dpi ?? o.dpi) / 72;
    const edits = (doc.contentEdits ?? []).filter(e => e.pageId === page.id);
    let pageSources = shown, releaseEdited = () => {};
    if (page.src && edits.length) {
      const original = sources.get(page.src)!;
      const result = await editedSource(original, page.index, edits, doc.formValues?.[page.src]);
      pageSources = new Map(shown); pageSources.set(page.src, result.source); releaseEdited = result.release;
    }
    let c: HTMLCanvasElement;
    try { c = await renderPage({ ...page, crop: undefined }, pageSources, s, o.signal); } finally { releaseEdited(); }
    o.signal?.throwIfAborted();
    // /UserUnit: o canvas pode ter mais pixels que dpi/72 × largura; as sobreposições usam a escala real
    const k = overlayScale(c.width, pageGeom(page, sources).width);
    await paintPageOverlays(c.getContext('2d')!, page, sources, doc, o.sigs, k, index, count, o.lang);
    o.signal?.throwIfAborted();
    let cropped = c;
    if (page.crop) {
      const sy = c.height / pageGeom(page, sources).height;
      cropped = document.createElement('canvas');
      cropped.width = Math.max(1, Math.round(page.crop.w * k)); cropped.height = Math.max(1, Math.round(page.crop.h * sy));
      cropped.getContext('2d')!.drawImage(c, page.crop.x * k, page.crop.y * sy, page.crop.w * k, page.crop.h * sy, 0, 0, cropped.width, cropped.height);
    }
    const final = o.effect ? o.effect(cropped) : cropped;
    const png = o.format === 'png';
    return { bytes: png ? await canvasBytes(final, 'image/png') : await canvasBytes(final, 'image/jpeg', o.quality), format: png ? 'png' : 'jpg' };
  };
  return { raster, release };
}

export async function filledSources(doc: Doc, pages: PageRef[], sources: Sources, warnings?: FormWarning[], signal?: AbortSignal) {
  signal?.throwIfAborted();
  const used = new Set(pages.flatMap((p) => (p.src !== null && !sources.get(p.src)?.encrypted && sourceHasFields(sources.get(p.src)) ? [p.src] : [])));
  if (!used.size) return { sources, release: () => {} };
  const { pdfjs, sharedWorker } = await import('./pdfjs');
  const map: Sources = new Map(sources);
  const opened: { destroy(): unknown }[] = [];
  const release = () => opened.forEach((d) => void d.destroy());
  try {
    await forEachCooperative(used, signal, async (id) => {
      const src = sources.get(id)!;
      const filled = await fillAndFlatten(src.bytes, doc.formValues?.[id]);
      signal?.throwIfAborted();
      warnings?.push(...filled.warnings);
      const task = pdfjs.getDocument({ data: filled.bytes, worker: sharedWorker, verbosity: 0 });
      opened.push(task);
      const pdf = await task.promise;
      signal?.throwIfAborted();
      map.set(id, { ...src, pdf });
    });
  } catch (e) {
    release();
    throw e;
  }
  return { sources: map, release };
}
