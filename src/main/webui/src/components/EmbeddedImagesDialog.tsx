import { Button, Checkbox } from './DesignSystem';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { downloadBytes, zipFiles } from '../lib/download';
import type { EmbeddedImage } from '../lib/embeddedImages';
import { AppError, errorText } from '../lib/errors';
import { isSafeComparisonSource } from '../lib/compareSafety';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { formatBytes } from '../lib/compress';

export function EmbeddedImagesDialog({ doc, sources, onClose }: { doc: Doc; sources: Sources; onClose: () => void }) {
  const { t, lang } = useI18n(); const x = t.embeddedImages;
  const [items, setItems] = useState<EmbeddedImage[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState(0); const [error, setError] = useState('');
  const [urls, setUrls] = useState<string[]>([]);
  const blocked = doc.pages.some(p => p.src !== null && (!sources.get(p.src) || !isSafeComparisonSource(sources.get(p.src)!, doc, sources) || sources.get(p.src)?.encrypted));
  const [busy, setBusy] = useState(false); const [cancelled, setCancelled] = useState(false);
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; mime: string } | null>(null);
  const controller = useRef<AbortController | null>(null); const urlsRef = useRef<string[]>([]);
  useEffect(() => () => { controller.current?.abort(); urlsRef.current.forEach(url => { if (url) URL.revokeObjectURL(url); }); }, []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; controller.current?.abort(); onClose(); };
  const cancel = () => {
    controller.current?.abort();
    // Completion may already be queued while the Cancel button is still visible.
    // Discard that result and acknowledge the user's cancellation in either case.
    urlsRef.current.forEach(url => { if (url) URL.revokeObjectURL(url); });
    urlsRef.current = []; setUrls([]); setItems(null); setSelected(new Set()); setCancelled(true);
  };
  const run = () => {
    urlsRef.current.forEach(url => { if (url) URL.revokeObjectURL(url); }); urlsRef.current = [];
    const abort = new AbortController(); controller.current = abort; setBusy(true); setCancelled(false); setError(''); setItems(null); setProgress(0);
    const worker = new Worker(new URL('../lib/embeddedImages.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { worker.terminate(); setBusy(false); setCancelled(true); };
    abort.signal.addEventListener('abort', stop, { once: true });
    worker.onerror = () => { worker.terminate(); if (!abort.signal.aborted) { setError(errorText(new AppError(t => t.embeddedImages.failed), t)); setBusy(false); } };
    worker.onmessage = event => {
      if (abort.signal.aborted) return;
      const data = event.data;
      if (data.type === 'progress') setProgress(data.done);
      if (data.type === 'error') { worker.terminate(); setBusy(false); setError(errorText(new AppError(t => t.embeddedImages.failed), t)); }
      if (data.type === 'done') {
        worker.terminate(); setBusy(false);
        const found: EmbeddedImage[] = data.result;
        const made = found.map(item => item.bytes ? URL.createObjectURL(new Blob([item.bytes as BlobPart], { type: item.format === 'jpg' ? 'image/jpeg' : 'image/png' })) : '');
        urlsRef.current = made; setUrls(made); setItems(found); setSelected(new Set(found.flatMap((item, i) => item.bytes ? [i] : [])));
      }
    };
    const safeSources = [...sources.values()].filter(source => !source.encrypted && isSafeComparisonSource(source, doc, sources)).map(source => ({ id: source.id, bytes: source.bytes.slice() }));
    worker.postMessage({ doc, sources: safeSources });
  };
  const files = items?.flatMap((item, i) => selected.has(i) && item.bytes ? [{ name: `image-${item.page}-${i + 1}.${item.format}`, bytes: item.bytes }] : []) ?? [];
  const prepare = () => { if (files.length === 1) setResult({ bytes: files[0].bytes, name: files[0].name, mime: items![Array.from(selected)[0]].format === 'jpg' ? 'image/jpeg' : 'image/png' }); else if (files.length) setResult({ bytes: zipFiles(files), name: 'images.zip', mime: 'application/zip' }); };
  if (result) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<><Button onClick={() => { setResult(null); setItems(null); }}>{t.workflow.another}</Button><Button className="primary" onClick={() => downloadBytes(result.bytes, result.name, result.mime)}>{t.workflow.download}</Button></>}><p>{result.name} · {formatBytes(result.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={x.title} state={busy ? 'processing' : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} footer={<><Button onClick={busy ? cancel : close}>{busy ? t.common.cancel : t.common.close}</Button>{!items && <Button className="primary" disabled={busy} onClick={run}>{t.workflow.process}</Button>}{items && <Button className="primary" disabled={!files.length} onClick={prepare}>{t.common.export} ({files.length})</Button>}</>}>
    <p>{x.intro}</p>{blocked && <p className="notice">{x.blocked}</p>}
    {error && <p role="alert">{error}</p>}{busy && <p role="status">{x.progress(progress, doc.pages.length)}</p>}{cancelled && <p role="status">{t.workflow.cancelled}</p>}
    {items && !items.length && <p>{x.empty}</p>}
    <div className="embedded-gallery">{items?.map((item, i) => <label key={i} className="embedded-card">
      {item.bytes ? <><Checkbox checked={selected.has(i)} onChange={e => setSelected(old => { const next = new Set(old); if (e.target.checked) next.add(i); else next.delete(i); return next; })} /><img src={urls[i]} alt="" /></> : <span>{x.unsupported}</span>}
      <span>{x.item(item.page, item.name, item.width, item.height)}</span>
    </label>)}</div>
  </WorkflowShell>;
}
