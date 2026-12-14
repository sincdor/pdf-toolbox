import { isRedact, isWhiteout } from './marks';
import { hasRedaction, type PageRasterizer } from './redact';
import type { Doc, PageRef } from './types';
import type { FormWarning } from './forms';

export type ImageFormat = 'png' | 'jpg';
export const IMAGE_DPIS = [72, 150, 300] as const;
import { MAX_SIDE_PX, MAX_PIXELS } from './rasterBudget';
export { MAX_SIDE_PX, MAX_PIXELS } from './rasterBudget';
/** Página A4 em pontos, para a estimativa mostrada na janela. */
const A4_PT: [number, number] = [595.28, 841.89];

/** `<base>_p<N>.<ext>` com N preenchido com zeros até à largura do número total de páginas (mínimo 2). */
export function imageFileName(base: string, n: number, total: number, ext: ImageFormat): string {
  const width = Math.max(2, String(total).length);
  return `${base}_p${String(n).padStart(width, '0')}.${ext}`;
}

/** Nome base: neutro quando há ocultações / origens sensíveis, senão o nome do documento (sem caracteres inválidos). */
export function imageBaseName(doc: Pick<Doc, 'placements' | 'sensitiveSources'>, preferred: string, neutral: string): string {
  if (hasRedaction(doc)) return neutral;
  return preferred.trim().replace(/\.[a-z0-9]{1,4}$/i, '').replace(/[\\/:*?"<>|]+/g, '_') || neutral;
}

export function zipName(base: string, suffix: string) {
  return `${base}_${suffix}.zip`;
}

/** Tamanho em píxeis (largura × altura) de uma página de `wPt × hPt` pontos a `dpi`. */
export function pixelSize(wPt: number, hPt: number, dpi: number): [number, number] {
  return [Math.max(1, Math.round((wPt * dpi) / 72)), Math.max(1, Math.round((hPt * dpi) / 72))];
}

export const a4PixelSize = (dpi: number) => pixelSize(A4_PT[0], A4_PT[1], dpi);

/**
 * Limita a resolução para o canvas caber nos limites dos browsers: nenhum lado acima de 8192 px e no máximo 16 MP.
 * Devolve a resolução efetiva e se foi reduzida.
 */
export function clampDpi(wPt: number, hPt: number, dpi: number): { dpi: number; clamped: boolean } {
  if (!(wPt > 0 && hPt > 0)) return { dpi, clamped: false };
  const fits = (d: number) => {
    const [w, h] = pixelSize(wPt, hPt, d);
    return w <= MAX_SIDE_PX && h <= MAX_SIDE_PX && w * h <= MAX_PIXELS;
  };
  if (fits(dpi)) return { dpi, clamped: false };
  // Procura a maior resolução cujas dimensões arredondadas respeitam ambos os limites.
  let low = 0;
  let high = Math.min(dpi, (MAX_SIDE_PX * 72) / Math.max(wPt, hPt));
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return { dpi: low, clamped: true };
}

/**
 * Documento a desenhar nas imagens. Sem "marcas", saem as decorações e as assinaturas/textos/datas/vistos, mas as
 * ocultações (e o corretor, que também tapa conteúdo) ficam SEMPRE, para nunca se exportar uma zona ocultada a descoberto.
 */
export function docForImages(doc: Doc, includeMarks: boolean): Doc {
  if (includeMarks) return doc;
  return { ...doc, decorations: undefined, placements: doc.placements.filter((p) => isRedact(p) || isWhiteout(p)) };
}

export interface ImageExportParams {
  doc: Doc;
  /** páginas a exportar, pela ordem do documento */
  pages: PageRef[];
  format: ImageFormat;
  dpi: number;
  includeMarks: boolean;
  base: string;
  zipSuffix: string;
  /** tamanho de cada página em pontos (já com /UserUnit) */
  pageSize: (page: PageRef) => [number, number];
  /** cria o rasterizador para o documento (já filtrado) e páginas dadas */
  createRaster: (doc: Doc, pages: PageRef[], warnings: FormWarning[]) => Promise<{ raster: PageRasterizer; release: () => void }>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

export interface ImageExportResult {
  files: { name: string; bytes: Uint8Array }[];
  /** páginas cuja resolução foi reduzida pelos limites do canvas */
  clamped: number;
  /** nome do ficheiro a descarregar (a imagem, ou o ZIP) */
  downloadName: string;
  zip: boolean;
  warnings: FormWarning[];
}

/** Gera uma imagem por página, uma de cada vez (memória). O ZIP é montado por quem chama (`zip` indica se é preciso). */
export async function exportImages(p: ImageExportParams): Promise<ImageExportResult> {
  p.signal?.throwIfAborted();
  const total = p.pages.length;
  const warnings: FormWarning[] = [];
  const { raster, release } = await p.createRaster(docForImages(p.doc, p.includeMarks), p.pages, warnings);
  const files: ImageExportResult['files'] = [];
  let clamped = 0;
  try {
    p.signal?.throwIfAborted();
    p.onProgress?.(0, total);
    for (let i = 0; i < total; i++) {
      p.signal?.throwIfAborted();
      const page = p.pages[i];
      const [w, h] = p.pageSize(page);
      const eff = clampDpi(w, h, p.dpi);
      if (eff.clamped) clamped++;
      const img = await raster(page, i, total, eff.dpi);
      p.signal?.throwIfAborted();
      files.push({ name: imageFileName(p.base, i + 1, total, p.format), bytes: img.bytes });
      p.onProgress?.(i + 1, total);
    }
  } finally {
    release();
  }
  const zip = files.length > 1;
  return { files, clamped, zip, warnings, downloadName: zip ? zipName(p.base, p.zipSuffix) : files[0]?.name ?? '' };
}
