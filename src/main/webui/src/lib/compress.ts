import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { boundedScale } from './rasterBudget';
import { canvasBytes, mkCanvas } from './util';

export type CompressLevel = 'light' | 'balanced' | 'strong';

/** Resolução máxima (em relação à maior página) e qualidade JPEG por nível. */
export const PRESETS: Record<CompressLevel, { dpi: number; quality: number }> = {
  light: { dpi: 200, quality: 0.82 },
  balanced: { dpi: 150, quality: 0.7 },
  strong: { dpi: 96, quality: 0.55 },
};

export interface RecodedImage { bytes: Uint8Array; width: number; height: number }

/** Descodifica um JPEG, reduz para `maxPx` no lado maior e volta a codificar. */
export type JpegRecoder = (jpeg: Uint8Array, maxPx: number, quality: number) => Promise<RecodedImage | null>;

export interface CompressResult {
  bytes: Uint8Array;
  originalSize: number;
  resultSize: number;
  imagesRecompressed: number;
  /** o resultado não era mais pequeno: devolve o original */
  keptOriginal: boolean;
}

const name = (n: string) => PDFName.of(n);

function filterNames(dict: PDFDict): string[] {
  const f = dict.lookup(name('Filter'));
  if (f instanceof PDFName) return [f.asString()];
  if (f instanceof PDFArray) return f.asArray().map((x) => (x instanceof PDFName ? x.asString() : '?'));
  return [];
}

/** Só imagens RGB ou em tons de cinzento de 8 bits: CMYK e cores indexadas ficam como estão. */
function colorSpaceKind(dict: PDFDict): 'rgb' | 'gray' | 'other' {
  const cs = dict.lookup(name('ColorSpace'));
  if (cs instanceof PDFName) {
    if (cs.asString() === '/DeviceRGB') return 'rgb';
    if (cs.asString() === '/DeviceGray') return 'gray';
    return 'other';
  }
  if (cs instanceof PDFArray && cs.size() >= 2) {
    const kind = cs.lookup(0);
    const stream = cs.lookup(1);
    if (kind instanceof PDFName && kind.asString() === '/ICCBased' && stream instanceof PDFRawStream) {
      const n = stream.dict.lookup(name('N'));
      if (n instanceof PDFNumber) return n.asNumber() === 3 ? 'rgb' : n.asNumber() === 1 ? 'gray' : 'other';
    }
  }
  return 'other';
}

/**
 * Comprime um PDF no browser: recomprime as imagens JPEG (as que mais pesam em digitalizações e fotografias),
 * reduzindo-as para a resolução do nível escolhido. O texto e os vetores ficam intactos.
 * Se o resultado não for mais pequeno, devolve o original.
 */
export async function compressPdf(bytes: Uint8Array, level: CompressLevel, recode: JpegRecoder = browserRecoder,
  onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<CompressResult> {
  signal?.throwIfAborted();
  const { dpi, quality } = PRESETS[level];
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const maxPagePt = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())), 842);
  const maxPx = Math.round((maxPagePt / 72) * dpi);

  const candidates: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.lookup(name('Subtype')) !== name('Image')) continue;
    const filters = filterNames(d);
    if (filters.length !== 1 || filters[0] !== '/DCTDecode') continue;
    const bpc = d.lookup(name('BitsPerComponent'));
    if (bpc instanceof PDFNumber && bpc.asNumber() !== 8) continue;
    if (d.lookup(name('Decode'))) continue;
    if (colorSpaceKind(d) === 'other') continue;
    candidates.push([ref, obj]);
  }

  let changed = 0;
  for (let i = 0; i < candidates.length; i++) {
    signal?.throwIfAborted();
    onProgress?.(i, candidates.length);
    const [ref, stream] = candidates[i];
    const original = stream.getContents();
    let recoded: RecodedImage | null = null;
    try {
      recoded = await recode(original, maxPx, quality);
    } catch {
      recoded = null; // imagem que o browser não consegue ler: fica como está
    }
    signal?.throwIfAborted();
    if (!recoded || recoded.bytes.length >= original.length * 0.9) continue;
    const dict = stream.dict.clone(doc.context);
    dict.set(name('Width'), PDFNumber.of(recoded.width));
    dict.set(name('Height'), PDFNumber.of(recoded.height));
    dict.set(name('BitsPerComponent'), PDFNumber.of(8));
    dict.set(name('Filter'), name('DCTDecode'));
    dict.delete(name('DecodeParms'));
    // o browser codifica sempre JPEG a cores
    if (colorSpaceKind(stream.dict) === 'gray') dict.set(name('ColorSpace'), name('DeviceRGB'));
    doc.context.assign(ref, PDFRawStream.of(dict, recoded.bytes));
    changed++;
  }
  onProgress?.(candidates.length, candidates.length);

  signal?.throwIfAborted();
  const out = await doc.save({ useObjectStreams: true });
  signal?.throwIfAborted();
  const keptOriginal = out.length >= bytes.length;
  return {
    bytes: keptOriginal ? bytes : out,
    originalSize: bytes.length,
    resultSize: keptOriginal ? bytes.length : out.length,
    imagesRecompressed: keptOriginal ? 0 : changed,
    keptOriginal,
  };
}

/** Implementação do browser: createImageBitmap + canvas. */
export const browserRecoder: JpegRecoder = async (jpeg, maxPx, quality) => {
  const bmp = await createImageBitmap(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
  try {
    const s = boundedScale(bmp.width, bmp.height, Math.min(1, maxPx / Math.max(bmp.width, bmp.height)));
    const c = mkCanvas(bmp.width * s, bmp.height * s);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return { bytes: await canvasBytes(c, 'image/jpeg', quality), width: c.width, height: c.height };
  } finally {
    bmp.close();
  }
};

/** "2,4 MB" / "610 KB", no formato do idioma. */
export function formatBytes(n: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 }).format(v)} ${units[i]}`;
}
