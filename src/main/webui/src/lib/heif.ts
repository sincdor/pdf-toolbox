import { AppError } from './errors';
import { validateHevcConfigurations, validateHevcItemData } from './hevcPreflight';
import { parseHeif, type HeifInfo } from './heifParser';
import { MAX_PIXELS, MAX_SIDE_PX } from './rasterBudget';
import libraryUrl from '../../node_modules/libheif-js/libheif-wasm/libheif.js?url';
import wasmUrl from '../../node_modules/libheif-js/libheif-wasm/libheif.wasm?url';

export const isHeifFile = (file: Pick<File, 'name' | 'type'>) => /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf](?:-sequence)?$/i.test(file.type);

export const sequenceHasPrimary = (info: HeifInfo): boolean => info.primary !== undefined && info.items.some(item => item.id === info.primary);

/** Reject unknown dimensions before libheif allocates decoded pixels. */
export function inspectHeif(bytes: Uint8Array): HeifInfo {
  let info: HeifInfo;
  try { info = parseHeif(bytes); } catch { throw new AppError(t => t.heif.failed); }
  if (info.brands.includes('heis')) throw new AppError(t => t.heif.failed);
  if (!info.items.length && !info.sequence) throw new AppError(t => t.heif.failed);
  for (const item of info.inspectedItems) {
    if (!item.width || !item.height) throw new AppError(t => t.heif.failed);
    if (item.width > MAX_SIDE_PX || item.height > MAX_SIDE_PX || item.width * item.height > MAX_PIXELS) throw new AppError(t => t.errors.imageTooLarge);
  }
  return info;
}

export function decodeHeif(bytes: Uint8Array, all: boolean, signal?: AbortSignal, requirePrimary = false): Promise<ImageData[]> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    let info: HeifInfo;
    try { info = inspectHeif(bytes); } catch (e) { reject(e); return; }
    try { validateHevcConfigurations(bytes); if (info.inspectedItems.some(item => !['hvc1', 'hev1', 'grid', 'iden'].includes(item.type))) throw Error('Unsupported codec'); validateHevcItemData(bytes, info.inspectedItems.filter(item => ['hvc1', 'hev1', 'grid'].includes(item.type))); } catch { reject(new AppError(t => t.heif.failed)); return; }
    let worker: Worker;
    try { worker = new Worker(new URL('./heif-decoder.worker.js', import.meta.url)); } catch { reject(new AppError(t => t.heif.failed)); return; }
    const timer = setTimeout(() => fail(), 60_000);
    const finish = () => { clearTimeout(timer); worker.terminate(); signal?.removeEventListener('abort', abort); };
    const fail = () => { finish(); reject(new AppError(t => t.heif.failed)); };
    const abort = () => { finish(); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<{ images?: ImageData[]; error?: string }>) => {
      finish(); if (data.error || !data.images?.length) reject(new AppError(t => t.heif.failed)); else resolve(data.images);
    };
    worker.addEventListener('error', event => { event.preventDefault(); fail(); });
    worker.addEventListener('messageerror', fail);
    try { worker.postMessage({ buffer: bytes.slice().buffer, all, primary: info.primary, expectedIds: info.items.map(item => item.id), requirePrimary, libraryUrl, wasmUrl }); } catch { fail(); }
  });
}
