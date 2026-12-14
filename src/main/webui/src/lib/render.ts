import { pageGeom } from './geometry';
import { createLru } from './lru';
import type { PageRef, Sources } from './types';
import { limiter, mkCanvas } from './util';

export const renderQueue = limiter(3);

export { boundedScale } from './rasterBudget';
import { boundedScale } from './rasterBudget';

/** Desenha uma página (com a rotação total) num canvas, à escala pedida (px por ponto). */
export async function renderPage(page: PageRef, sources: Sources, scale: number, signal?: AbortSignal): Promise<HTMLCanvasElement> {
  signal?.throwIfAborted();
  const g = pageGeom(page, sources);
  scale = boundedScale(g.width, g.height, scale, page.src === null ? 1 : sources.get(page.src)?.pages[page.index]?.userUnit ?? 1);
  if (page.crop) {
    const full = await renderPage({ ...page, crop: undefined }, sources, scale, signal);
    const g = pageGeom(page, sources);
    const sx = full.width / g.width, sy = full.height / g.height;
    const c = mkCanvas(page.crop.w * sx, page.crop.h * sy);
    c.getContext('2d')!.drawImage(full, page.crop.x * sx, page.crop.y * sy, page.crop.w * sx, page.crop.h * sy, 0, 0, c.width, c.height);
    return c;
  }
  if (page.src === null) {
    const c = mkCanvas(g.width * scale, g.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    return c;
  }
  const src = sources.get(page.src)!;
  const pdfPage = await src.pdf!.getPage(page.index + 1);
  signal?.throwIfAborted();
  const vp = pdfPage.getViewport({ scale, rotation: g.rotation });
  const c = mkCanvas(vp.width, vp.height);
  const task = pdfPage.render({ canvas: c, viewport: vp });
  const cancel = () => task.cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  try { signal?.throwIfAborted(); await task.promise; signal?.throwIfAborted(); } finally { signal?.removeEventListener('abort', cancel); }
  return c;
}

const THUMB_LIMIT = 500;
/** Miniaturas em cache (object URLs), geradas no máximo 3 de cada vez; LRU limita a memória numa sessão longa. */
const pins = new Map<string, number>();
const pendingRevocation = new Map<string, Promise<string>[]>();
function evictThumb(key: string, value: Promise<string>) {
  if (pins.get(key)) pendingRevocation.set(key, [...(pendingRevocation.get(key) ?? []), value]);
  else void value.then(url => URL.revokeObjectURL(url), () => {});
}
const thumbs = createLru<string, Promise<string>>(THUMB_LIMIT, evictThumb);
export function retainThumb(key: string): () => void {
  pins.set(key, (pins.get(key) ?? 0) + 1);
  return () => {
    const count = (pins.get(key) ?? 1) - 1;
    if (count) pins.set(key, count);
    else {
      pins.delete(key);
      for (const value of pendingRevocation.get(key) ?? []) void value.then(url => URL.revokeObjectURL(url), () => {});
      pendingRevocation.delete(key);
    }
  };
}

export function thumbKey(page: PageRef, rotation: number) {
  const crop = JSON.stringify(page.crop ?? null);
  return page.src === null ? `blank:${page.w}x${page.h}:${rotation}:${crop}` : `${page.src}:${page.index}:${rotation}:${crop}`;
}

/** Miniatura em cache (object URL). */
export function getThumb(page: PageRef, sources: Sources, size = 150): Promise<string> {
  const g = pageGeom(page, sources);
  const key = thumbKey(page, g.rotation);
  const cached = thumbs.get(key);
  if (cached) return cached;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const p = renderQueue(async () => {
    const c = await renderPage(page, sources, (size * dpr) / Math.max(page.crop?.w ?? g.width, page.crop?.h ?? g.height));
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw new Error('Falha na miniatura');
    return URL.createObjectURL(blob);
  });
  p.catch(() => { if (thumbs.get(key) === p) thumbs.delete(key); });
  thumbs.set(key, p);
  return p;
}

/**
 * P15: revoga os object URLs das miniaturas em cache e esvazia-a.
 * Deve ser chamado quando o documento é fechado (nenhuma imagem está montada);
 * as promessas ainda pendentes não são revogadas — quem as pediu continua a recebê-las.
 */
export function releaseThumbs(revoke: (url: string) => void = (u) => URL.revokeObjectURL(u)) {
  const entries = thumbs.entries();
  thumbs.clear();
  for (const [key, p] of entries) {
    if (pins.get(key)) pendingRevocation.set(key, [...(pendingRevocation.get(key) ?? []), p]);
    else void p.then(revoke, () => {});
  }
}
