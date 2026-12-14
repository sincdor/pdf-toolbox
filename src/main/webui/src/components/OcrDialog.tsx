import { Button, Select } from './DesignSystem';
import { useEffect, useReducer, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { pageGeom } from '../lib/geometry';
import { ocrKey, ocrResults } from '../lib/ocr';
import { startOcrWorker } from '../lib/ocrWorker';
import { exportRasterPageIds } from '../lib/redact';
import { renderPage } from '../lib/render';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { workflowTransition } from '../lib/workflow';
import { buildPdf } from '../lib/build';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';
import type { Signature } from '../lib/signatures';
import { loadSource } from '../lib/sources';

export function OcrDialog({ doc, sources, sigs, selection, onClose }: { doc: Doc; sources: Sources; sigs: Signature[]; selection: Set<string>; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [language, setLanguage] = useState(() => lang === 'pt' ? 'por' : 'eng');
  const [scope, setScope] = useState(selection.size ? 'selected' : 'all');
  const [state, dispatch] = useReducer(workflowTransition, 'idle');
  const running = state === 'preparing' || state === 'processing';
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Uint8Array | null>(null);
  const controller = useRef<AbortController | null>(null);
  const workerRef = useRef<import('tesseract.js').Worker | null>(null);
  const startupRef = useRef<{ cancel(): void } | null>(null);
  const cancelRun = () => { controller.current?.abort(); startupRef.current?.cancel(); void workerRef.current?.terminate(); dispatch('cancel'); };
  useEffect(() => () => { controller.current?.abort(); startupRef.current?.cancel(); void workerRef.current?.terminate(); }, []);
  const close = () => { if (running && !window.confirm(t.workflow.confirmCancel)) return; if (running) cancelRun(); onClose(); };
  const run = async () => {
    const current = new AbortController(); controller.current = current; const { signal } = current; dispatch('start'); setError(''); setProgress('');
    const unsafe = exportRasterPageIds(doc, doc.pages, sources);
    const pages = doc.pages.filter(p => p.src !== null && !unsafe.has(p.id) && (scope === 'all' || selection.has(p.id)));
    if (!pages.length) { setError(t.ocr.noPages); dispatch('fail'); return; }
    try {
      const { createWorker } = await import('tesseract.js');
      signal.throwIfAborted();
      const base = new URL('ocr/', document.baseURI).href;
      const startup = startOcrWorker<import('tesseract.js').Worker>((onWorkerCreated, errorHandler) => createWorker(language, 1, { workerPath: `${base}worker.min.js`, corePath: `${base}tesseract-core-lstm.wasm.js`, langPath: base, gzip: true, workerBlobURL: false, cacheMethod: 'none', onWorkerCreated, errorHandler } as Parameters<typeof createWorker>[2]));
      startupRef.current = startup;
      const worker = await startup.startup;
      if (controller.current === current) startupRef.current = null;
      if (signal.aborted) { void worker.terminate(); signal.throwIfAborted(); }
      workerRef.current = worker;
      signal.throwIfAborted();
      dispatch('process');
      const composedDoc = { ...doc, pages: doc.pages.map(p => ({ ...p, crop: undefined, fitA4: false })) };
      const composed = await loadSource(await buildPdf(composedDoc, null, sources, { mode: 'vector', sigs, lang, signal, ocr: new Map() }), 'ocr.pdf');
      try {
      for (const [i, page] of pages.entries()) {
        setProgress(t.ocr.progress(i + 1, pages.length));
        signal.throwIfAborted();
        const canvas = await renderPage({ id: page.id, src: composed.id, index: doc.pages.indexOf(page), rot: 0 }, new Map([[composed.id, composed]]), 2, signal);
        signal.throwIfAborted();
        const result = await worker.recognize(canvas, {}, { blocks: true });
        signal.throwIfAborted();
        const g = pageGeom(page, sources), sx = g.width / canvas.width, sy = g.height / canvas.height;
        const words = (result.data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))).map(w => ({ text: w.text, x: w.bbox.x0 * sx, y: w.bbox.y0 * sy, w: (w.bbox.x1 - w.bbox.x0) * sx, h: (w.bbox.y1 - w.bbox.y0) * sy }));
        ocrResults.set(ocrKey(page, doc)!, words);
      }
      } finally { await composed.destroy?.(); }
      await worker.terminate(); if (controller.current === current) workerRef.current = null;
      signal.throwIfAborted();
      const bytes = await buildPdf(doc, null, sources, { mode: 'vector', sigs, lang, signal });
      signal.throwIfAborted(); setResult(bytes); setProgress(t.ocr.complete(pages.length)); dispatch('complete');
    } catch (e) { if (!signal.aborted) { setError(errorText(e instanceof AppError ? e : new AppError(t => t.ocr.failed), t)); dispatch('fail'); } }
    finally { if (controller.current === current) { startupRef.current = null; if (workerRef.current) { void workerRef.current.terminate(); workerRef.current = null; } } }
  };
  if (result) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<><Button onClick={() => { setResult(null); dispatch('reset'); }}>{t.workflow.another}</Button><Button className="primary" onClick={() => downloadBytes(result, t.workflow.ocrFilename)}>{t.workflow.download}</Button></>}>
    <p>{t.workflow.ocrFilename} · {formatBytes(result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p role="status">{progress}</p><p>{t.workflow.nextAction}</p>
  </WorkflowShell>;
  return <WorkflowShell state={state} title={t.ocr.title} onClose={close} footer={<><Button onClick={running ? cancelRun : close}>{running ? t.common.cancel : t.common.close}</Button><Button className="primary" disabled={running} onClick={() => void run()}>{t.ocr.start}</Button></>}>
    <p>{t.ocr.description}</p><p>{t.ocr.offline}</p>
    <label>{t.ocr.language} <Select disabled={running} value={language} onChange={e => setLanguage(e.target.value)}><option value="por">{t.ocr.portuguese}</option><option value="eng">{t.ocr.english}</option><option value="por+eng">{t.ocr.both}</option></Select></label>
    <p><label>{t.ocr.scope} <Select disabled={running} value={scope} onChange={e => setScope(e.target.value)}><option value="all">{t.ocr.all}</option><option value="selected" disabled={!selection.size}>{t.ocr.selected}</option></Select></label></p>
    <p role="status">{state === 'cancelled' ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
  </WorkflowShell>;
}
