import { AppError } from './errors';
import { verifyTranslationHash } from './translation';

export type Direction = 'pten' | 'enpt';
export const TRANSLATION_CACHE = 'translation-packs-v1';
const shared = '2326a27577b5ffa0b822c55fe850986961728097521de35fcc186f7d6dce72d4';
export const packs = {
  pten: [ ['model.pten.intgemm.alphas.bin', 'b4a1fd101f59ca258bfb051a3a4e5762497b9f91d7e74f28b7a2d68dc075f8fa', 17140899], ['lex.50.50.pten.s2t.bin', '702d9b09fbc020168998bb81afc927e74262f5a1455e9b443608a5d8efa4b52d', 4801740], ['vocab.pten.spm', shared, 817234] ],
  enpt: [ ['model.enpt.intgemm.alphas.bin', '8fb05a27509bea3f67d2f59506485584d5cdbdcafa82b251576c27e91bd7011e', 17140899], ['lex.50.50.enpt.s2t.bin', 'dd0e64865277f0a1cf15a26a5b50e9e0570235afd8dab7c5e0249ad7057531d6', 4345620], ['vocab.enpt.spm', shared, 817234] ],
} as const;
export function packKey(direction: Direction, name: string, base: string): string {
  if (!packs[direction].some(file => file[0] === name)) throw new Error('Invalid pack file');
  return new URL(`translation-models/${direction}/${name}`, base).href;
}
const base = () => new URL(import.meta.env.BASE_URL, location.origin).href;
const failure = () => new AppError(t => t.translation.failure);
export async function packInstalled(direction: Direction): Promise<boolean> {
  const cache = await caches.open(TRANSLATION_CACHE);
  return (await Promise.all(packs[direction].map(([name]) => cache.match(packKey(direction, name, base()))))).every(Boolean);
}
const activeDownloads = new Map<Direction, Set<{ controller: AbortController; finished: Promise<void> }>>();
const deletions = new Map<Direction, Promise<void>>();
const listeners = new Set<() => void>();
export function onPacksChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const notify = () => { for (const listener of listeners) listener(); };
const aborted = () => new DOMException('Aborted', 'AbortError');
async function clearPack(direction: Direction): Promise<void> {
  const cache = await caches.open(TRANSLATION_CACHE);
  await Promise.all(packs[direction].map(([name]) => cache.delete(packKey(direction, name, base()))));
}
export function deletePack(direction: Direction): Promise<void> {
  const existing = deletions.get(direction);
  if (existing) return existing;
  const downloads = [...(activeDownloads.get(direction) ?? [])];
  for (const download of downloads) download.controller.abort();
  const deletion = (async () => {
    await Promise.all(downloads.map(download => download.finished));
    await clearPack(direction);
  })().finally(() => { deletions.delete(direction); notify(); });
  deletions.set(direction, deletion);
  return deletion;
}
export async function downloadPack(direction: Direction, signal: AbortSignal, progress: (fraction: number) => void): Promise<void> {
  if (signal.aborted || deletions.has(direction)) throw aborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  let finish!: () => void;
  const entry = { controller, finished: new Promise<void>(resolve => { finish = resolve; }) };
  const active = activeDownloads.get(direction) ?? new Set();
  active.add(entry); activeDownloads.set(direction, active);
  try {
    await performDownload(direction, controller.signal, progress);
  } finally {
    signal.removeEventListener('abort', cancel);
    active.delete(entry); if (!active.size) activeDownloads.delete(direction);
    finish(); notify();
  }
}
async function performDownload(direction: Direction, signal: AbortSignal, progress: (fraction: number) => void): Promise<void> {
  const files = packs[direction]; const total = files.reduce((sum, file) => sum + file[2], 0); let done = 0;
  const responses: { key: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  try {
    for (const [name, hash] of files) {
      if (signal.aborted) throw aborted();
      const key = packKey(direction, name, base());
      const response = await fetch(key, { signal });
      if (!response.ok || !response.body) throw failure();
      const reader = response.body.getReader(); const parts: Uint8Array[] = []; let length = 0;
      while (true) { const { done: end, value } = await reader.read(); if (signal.aborted) throw aborted(); if (end) break; parts.push(value); length += value.length; progress(Math.min(1, (done + length) / total)); }
      const bytes = new Uint8Array(length); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
      if (!await verifyTranslationHash(bytes, hash)) throw failure();
      responses.push({ key, bytes }); done += length;
    }
    if (signal.aborted) throw aborted();
    const cache = await caches.open(TRANSLATION_CACHE);
    try { for (const file of responses) { if (signal.aborted) throw aborted(); await cache.put(file.key, new Response(file.bytes)); } if (signal.aborted) throw aborted(); }
    catch (e) { await clearPack(direction); throw e; }
    progress(1);
    if (signal.aborted) throw aborted();
  } catch (e) { if (signal.aborted) throw aborted(); throw failure(); }
}
export async function loadPack(direction: Direction): Promise<ArrayBuffer[]> {
  try {
    const cache = await caches.open(TRANSLATION_CACHE);
    return await Promise.all(packs[direction].map(async ([name, hash]) => {
      const response = await cache.match(packKey(direction, name, base())); if (!response) throw failure();
      const bytes = await response.arrayBuffer(); if (!await verifyTranslationHash(bytes, hash)) throw failure(); return bytes;
    }));
  } catch { throw failure(); }
}
