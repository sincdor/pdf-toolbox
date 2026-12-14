import { AppError } from './errors';
import { translationChunks } from './translation';
import { loadPack, type Direction } from './translationPacks';

export async function translateParagraphs(direction: Direction, paragraphs: string[], options: { signal?: AbortSignal; onProgress?: (completed: number, total: number) => void } = {}): Promise<string[]> {
  const fail = () => new AppError(t => t.translation.failure);
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const buffers = await loadPack(direction);
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const worker = new Worker(new URL('translation-engine/worker.js', new URL(import.meta.env.BASE_URL, location.origin)));
  let id = 0;
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: unknown) => void }>();
  const abort = () => { worker.terminate(); for (const item of pending.values()) item.reject(new DOMException('Aborted', 'AbortError')); pending.clear(); };
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) { abort(); throw new DOMException('Aborted', 'AbortError'); }
  worker.onmessage = ({ data }) => { const item = pending.get(data.id); if (!item) return; pending.delete(data.id); data.error ? item.reject(fail()) : item.resolve(data.result); };
  worker.onerror = () => { for (const item of pending.values()) item.reject(fail()); pending.clear(); };
  const checkAbort = () => { if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
  const call = (name: string, args: unknown[]) => new Promise<any>((resolve, reject) => { if (options.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; } const next = ++id; pending.set(next, { resolve, reject }); worker.postMessage({ id: next, name, args }); });
  try {
    await call('initialize', [{}]);
    const pair = direction === 'pten' ? { from: 'pt', to: 'en' } : { from: 'en', to: 'pt' };
    await call('loadTranslationModel', [pair, { model: buffers[0], shortlist: buffers[1], vocabs: [buffers[2]] }]);
    const chunks = paragraphs.map(p => translationChunks(p)); const total = chunks.reduce((n, p) => n + p.length, 0); let completed = 0;
    const results: string[] = [];
    for (const paragraph of chunks) { let result = ''; for (const chunk of paragraph) { const translated = await call('translate', [{ models: [pair], texts: [{ text: chunk, html: false }] }]); result += translated[0].target.text; options.onProgress?.(++completed, total); checkAbort(); } results.push(result); }
    return results;
  } finally { options.signal?.removeEventListener('abort', abort); worker.terminate(); }
}
