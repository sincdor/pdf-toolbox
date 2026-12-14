import { PDFDocument } from 'pdf-lib';
import { A4 } from './geometry';
import { parseWidgets, type RawAnnotation } from './forms';
import { pdfjs, sharedWorker } from './pdfjs';
import type { Box, FormField, Source } from './types';
import type { SourceOutlineItem } from './outlineTree';
import { canvasBytes, mkCanvas } from './util';
import { uid } from './workspace';
import { boundedDimensions } from './rasterBudget';
import { validateImageBudget } from './imageBudget';
import { AppError } from './errors';
import { inputFingerprint } from './compareSafety';
import { decodeHeif, inspectHeif, isHeifFile, sequenceHasPrimary } from './heif';
import { heifFirstFrame } from './heifFrame';

const PALETTE = ['#2b59c3', '#d9480f', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#e64980', '#5c940d'];
let colorIdx = 0;

export const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isImageFile = (f: File) => f.type.startsWith('image/') || isHeifFile(f);

export type PasswordPrompt = (name: string, incorrect: boolean) => Promise<string | null>;

export type HeifOptions = { signal?: AbortSignal; choose?: () => Promise<boolean | null>; notice?: (firstFrame: boolean) => void };
export async function loadSourceFromFile(file: File, prompt?: PasswordPrompt, heif?: HeifOptions): Promise<Source> {
  if (isHeifFile(file)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const info = inspectHeif(bytes);
    if ((info.sequence && !heif?.notice) || (!info.sequence && info.items.length > 1 && !heif?.choose)) throw new AppError(t => t.heif.useMain);
    const all = !info.sequence && info.items.length > 1 ? await heif!.choose!() : false;
    if (all === null) throw new DOMException('Aborted', 'AbortError');
    let images: ImageData[];
    let firstFrame = false;
    if (info.sequence) {
      const hasPrimary = sequenceHasPrimary(info);
      if (hasPrimary) images = await decodeHeif(bytes, false, heif?.signal, true);
      else { firstFrame = true; images = await decodeHeif(heifFirstFrame(bytes), false, heif?.signal, true); }
    } else images = await decodeHeif(bytes, !!all, heif?.signal);
    const doc = await PDFDocument.create();
    for (const image of images) {
      const canvas = mkCanvas(image.width, image.height);
      canvas.getContext('2d')!.putImageData(image, 0, 0);
      const img = await doc.embedJpg(await canvasBytes(canvas, 'image/jpeg', 0.92));
      const [W, H] = img.width > img.height ? [A4[1], A4[0]] : A4;
      const scale = Math.min(W / img.width, H / img.height);
      const w = img.width * scale, h = img.height * scale;
      doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
    }
    const source = await loadSource(await doc.save(), file.name);
    if (info.sequence) heif?.notice?.(firstFrame);
    return { ...source, originalSize: file.size, originalFingerprint: await inputFingerprint(bytes) };
  }
  if (isPdfFile(file)) return { ...await loadSource(new Uint8Array(await file.arrayBuffer()), file.name, prompt), originalSize: file.size };
  if (isImageFile(file)) { const originalFingerprint = await inputFingerprint(new Uint8Array(await file.arrayBuffer())); return { ...await loadSource(await imageToPdf(file), file.name), originalSize: file.size, originalFingerprint }; }
  throw new AppError((t) => t.errors.unsupported(file.name));
}

/** Reads the bookmarks of a PDF as page indices. Unresolvable or excessive entries are skipped. */
export async function readSourceOutline(pdf: import('pdfjs-dist').PDFDocumentProxy): Promise<SourceOutlineItem[]> {
  let budget = 5000;
  type Raw = { title?: string; dest?: unknown; items?: Raw[] };
  const resolve = async (dest: unknown): Promise<number | null> => {
    try {
      const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      if (!Array.isArray(d) || d[0] === null || d[0] === undefined) return null;
      const index = typeof d[0] === 'number' ? d[0] : await pdf.getPageIndex(d[0] as never);
      return Number.isInteger(index) && index >= 0 && index < pdf.numPages ? index : null;
    } catch { return null; }
  };
  const walk = async (items: Raw[] | undefined, depth: number): Promise<SourceOutlineItem[]> => {
    const out: SourceOutlineItem[] = [];
    for (const it of items ?? []) {
      if (budget-- <= 0 || depth > 32) break;
      const children = await walk(it.items, depth + 1);
      const pageIndex = await resolve(it.dest);
      const title = typeof it.title === 'string' ? it.title.replace(/\s+/g, ' ').trim().slice(0, 1000) : '';
      if (pageIndex !== null && title) out.push({ title, pageIndex, children });
      else out.push(...children);
    }
    return out;
  };
  try { return await walk((await pdf.getOutline()) as Raw[] | null ?? undefined, 0); } catch { return []; }
}

export async function loadSource(bytes: Uint8Array, name: string, prompt?: PasswordPrompt): Promise<Source> {
  let pdf;
  let prompted = false;
  let cancelled = false;
  const task = pdfjs.getDocument({ data: bytes.slice(), worker: sharedWorker, verbosity: 0 });
  task.onPassword = (update: (password: string | Error) => void, reason: number) => {
    prompted = true;
    if (!prompt) { update(new Error('Password required')); return; }
    void prompt(name, reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((password) => {
      if (password === null) { cancelled = true; update(new Error('Password cancelled')); }
      else update(password);
    });
  };
  try {
    pdf = await task.promise;
    // Ownership transfers only after all page metadata has been read.
    const encrypted = prompted || await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }).then((d) => d.isEncrypted).catch(() => true);
    const pages = [];
    const fields: FormField[][] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i);
      pages.push({ view: [...pg.view] as Box, rotate: pg.rotate, userUnit: pg.userUnit || 1 });
      try {
        fields.push(parseWidgets((await pg.getAnnotations()) as RawAnnotation[]).map((f) => encrypted ? { ...f, readOnly: true } : f));
      } catch {
        fields.push([]);
      }
    }
    const hasFields = fields.some((f) => f.length > 0);
    const outline = await readSourceOutline(pdf);
    return { id: uid(), name, bytes, pdf, destroy: () => task.destroy(), pages, encrypted, color: PALETTE[colorIdx++ % PALETTE.length], fields: hasFields ? fields : undefined, outline: outline.length ? outline : undefined };
  } catch (e) {
    await task.destroy().catch(() => {});
    if (cancelled) throw new AppError((t) => t.errors.passwordCancelled);
    if (prompted || (e as Error)?.name === 'PasswordException') throw new AppError((t) => t.errors.passwordProtected(name));
    throw new AppError((t) => t.errors.cantOpen(name));
  }
}

/**
 * Imagem → PDF de uma página A4 (orientação conforme a imagem), com a imagem ajustada à página.
 * Fotografias passam por um canvas para respeitar a orientação EXIF do telemóvel.
 */
async function imageToPdf(file: File): Promise<Uint8Array> {
  await validateImageBudget(file);
  const doc = await PDFDocument.create();
  let img;
  if (file.type === 'image/png') {
    img = await doc.embedPng(new Uint8Array(await file.arrayBuffer()));
  } else {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const [width, height] = boundedDimensions(bmp.width, bmp.height);
    const c = mkCanvas(width, height);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    img = await doc.embedJpg(await canvasBytes(c, 'image/jpeg', 0.92));
  }
  const [W, H] = img.width > img.height ? [A4[1], A4[0]] : A4;
  const s = Math.min(W / img.width, H / img.height);
  const w = img.width * s, h = img.height * s;
  doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  return doc.save();
}
