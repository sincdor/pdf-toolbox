import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { buildPdf } from '../lib/build';
import { AppError } from '../lib/errors';
import { remainingPageIds } from '../lib/reviewResult';
import type { Signature } from '../lib/signatures';
import type { Doc, Sources } from '../lib/types';

export function useReviewExport(doc: Doc, sources: Sources, sigs: Signature[]) {
  const { lang } = useI18n();
  const [result, setResult] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cancelled, setCancelled] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const run = async (selected: Set<string>) => {
    const task = new AbortController(); controller.current = task;
    setBusy(true); setError(null); setCancelled(false);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      task.signal.throwIfAborted();
      const ids = remainingPageIds(doc.pages, selected);
      const bytes = await buildPdf(doc, ids, sources, { mode: 'vector', sigs, lang, signal: task.signal });
      task.signal.throwIfAborted(); setResult(bytes);
    } catch (e) {
      if (task.signal.aborted) setCancelled(true);
      else setError(e instanceof AppError ? e : new AppError(t => t.errors.generic));
    } finally { setBusy(false); }
  };
  const reset = () => { setResult(null); setError(null); setCancelled(false); };
  return { result, busy, error, cancelled, run, reset, cancel: () => controller.current?.abort() };
}
