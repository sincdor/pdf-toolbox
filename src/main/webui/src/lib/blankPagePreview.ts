import { editedSource } from './existingText';
import { pageGeom } from './geometry';
import { pageNumberLabel } from './decorations';
import { isRedact } from './marks';
import { paintPageOverlays } from './raster';
import { renderPage } from './render';
import type { Doc, PageRef, Sources } from './types';
import type { Signature } from './signatures';

/** Render the filled page and cover redactions before returning any preview pixels. */
export async function renderBlankPagePreview(page: PageRef, doc: Doc, sources: Sources, options?: { sigs: Signature[]; lang: 'pt' | 'en' }): Promise<HTMLCanvasElement> {
  const g = pageGeom(page, sources);
  const scale = 400 / Math.max(page.crop?.w ?? g.width, page.crop?.h ?? g.height);
  const edits = (doc.contentEdits ?? []).filter(edit => edit.pageId === page.id);
  let shown = sources, release = () => {};
  if (page.src && edits.length) {
    const original = sources.get(page.src);
    if (!original) throw new Error('Missing source');
    const edited = await editedSource(original, page.index, edits, doc.formValues?.[page.src]);
    shown = new Map(sources); shown.set(page.src, edited.source); release = edited.release;
  }
  let canvas: HTMLCanvasElement;
  try { canvas = await renderPage({ ...page, crop: undefined }, shown, scale); } finally { release(); }
  const redactions = doc.placements.filter((p) => p.pageId === page.id && (options || isRedact(p)));
  if (redactions.length || doc.decorations) {
    await paintPageOverlays(canvas.getContext('2d')!, page, sources, { pages: doc.pages, placements: redactions, decorations: doc.decorations }, options?.sigs ?? [], canvas.width / g.width, doc.pages.findIndex(p => p.id === page.id), doc.pages.length, options?.lang ?? 'en');
  }
  const ctx = canvas.getContext('2d')!;
  const sx = canvas.width / g.width, sy = canvas.height / g.height;
  if (doc.newFields?.length) {
    ctx.save(); ctx.strokeStyle = '#333'; ctx.lineWidth = Math.max(1, sx);
    for (const field of doc.newFields) for (const w of field.widgets) if (w.pageId === page.id) ctx.strokeRect(w.x * sx, w.y * sy, w.w * sx, w.h * sy);
    ctx.restore();
  }
  if (!page.crop) return canvas;
  const cropped = document.createElement('canvas');
  cropped.width = Math.max(1, Math.round(page.crop.w * sx));
  cropped.height = Math.max(1, Math.round(page.crop.h * sy));
  cropped.getContext('2d')!.drawImage(canvas, page.crop.x * sx, page.crop.y * sy, page.crop.w * sx, page.crop.h * sy, 0, 0, cropped.width, cropped.height);
  canvas.width = 0; canvas.height = 0;
  return cropped;
}

/** A visible decoration is deliberate content even when its ink falls below the blankness threshold. */
export function hasVisibleDecoration(page: PageRef, doc: Doc, lang: 'pt' | 'en'): boolean {
  const d = doc.decorations;
  const watermark = d?.watermark;
  if (watermark?.enabled && watermark.opacity > 0 && watermark.text.trim()) return true;
  const numbers = d?.pageNumbers;
  const index = doc.pages.findIndex(p => p.id === page.id);
  return !!(numbers?.enabled && index >= 0 && pageNumberLabel(index, doc.pages.length, numbers, lang));
}

/** Pages with deliberate workspace changes require explicit review before removal. */
export function reviewMarkedPageIds(doc: Doc): Set<string> {
  return new Set([...doc.placements.map(p => p.pageId), ...(doc.newFields ?? []).flatMap(f => f.widgets.map(w => w.pageId)), ...(doc.contentEdits ?? []).map(e => e.pageId)]);
}
