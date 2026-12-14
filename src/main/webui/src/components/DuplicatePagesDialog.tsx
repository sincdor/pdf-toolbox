import { Button, Input, Checkbox } from './DesignSystem';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { suggestedDuplicates } from '../lib/duplicatePages';
import { AppError, errorText } from '../lib/errors';
import { renderBlankPagePreview, reviewMarkedPageIds } from '../lib/blankPagePreview';
import { duplicateContent } from '../lib/duplicateContent';
import { duplicateSourceText } from '../lib/duplicateText';
import { filledSources } from '../lib/raster';
import type { Doc, Sources } from '../lib/types';
import { Modal } from './Modal';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { useReviewExport } from './useReviewExport';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';
import type { Signature } from '../lib/signatures';

type Page = { id: string; width: number; height: number; marked: boolean };
type Group = { pages: Page[]; exact: boolean; confidence: 'identical' | 'verySimilar' | 'similar' };
type Analysis = { doc: Doc; sources: Sources; groups: Group[]; previews: Record<string, string> };
export default function DuplicatePagesDialog({ doc, sources, sigs, onClose, onRemove }: { doc: Doc; sources: Sources; sigs: Signature[]; onClose: () => void; onRemove: (ids: Set<string>) => void }) {
  const { t, lang } = useI18n(), m = t.duplicatePages;
  const [analysis, setAnalysis] = useState<Analysis | null>(null), [progress, setProgress] = useState(0), [error, setError] = useState<unknown>(null);
  const [sensitivity, setSensitivity] = useState(0.5), [selected, setSelected] = useState<Set<string>>(new Set()), [confirm, setConfirm] = useState(false), [confirmRemoval, setConfirmRemoval] = useState(false);
  const workerRef = useRef<Worker | null>(null), revision = useRef(0), sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const current = analysis?.doc === doc && analysis.sources === sources ? analysis : null;
  const output = useReviewExport(doc, sources, sigs);
  const [started, setStarted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!started) return;
    const controller = new AbortController(); abortRef.current = controller;
    let active = true, release = () => {};
    setAnalysis(null); setProgress(0); setError(null); setSelected(new Set()); setConfirm(false);
    const worker = new Worker(new URL('../lib/duplicatePages.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    const previews: Record<string, string> = {};
    worker.onerror = () => { if (active && !controller.signal.aborted) setError(new AppError(x => x.duplicatePages.failed)); };
    worker.onmessage = event => {
      if (!active || controller.signal.aborted) return;
      const data = event.data;
      if (data.type === 'progress') setProgress(doc.pages.length + data.count);
      if (data.type === 'ready') worker.postMessage({ type: 'group', sensitivity: sensitivityRef.current, revision: ++revision.current });
      if (data.type === 'groups' && data.revision === revision.current) {
        setAnalysis({ doc, sources, groups: data.groups, previews });
        setSelected(suggestedDuplicates(data.groups));
      }
    };
    void (async () => {
      try {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        controller.signal.throwIfAborted();
        const prepared = await filledSources(doc, doc.pages, sources, undefined, controller.signal); release = prepared.release;
        const marked = reviewMarkedPageIds(doc);
        const contentCache = new Map();
        const inputs: { id: string; width: number; height: number; pixels: Uint8ClampedArray; marked: boolean; text?: string; content?: string }[] = [];
        for (const page of doc.pages) {
          if (!active || controller.signal.aborted) return;
          const canvas = await renderBlankPagePreview(page, doc, prepared.sources, { sigs, lang });
          try {
            if (!active || controller.signal.aborted) return;
            const ctx = canvas.getContext('2d'); if (!ctx) throw new Error();
            const text = await duplicateSourceText(doc, page, sources);
            const content = await duplicateContent(doc, page, sources, contentCache);
            if (!active || controller.signal.aborted) return;
            previews[page.id] = canvas.toDataURL('image/png');
            inputs.push({ id: page.id, width: canvas.width, height: canvas.height, pixels: ctx.getImageData(0, 0, canvas.width, canvas.height).data, marked: marked.has(page.id), text, content });
            setProgress(inputs.length);
          } finally { canvas.width = 0; canvas.height = 0; }
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        if (active && !controller.signal.aborted) worker.postMessage({ type: 'analyze', pages: inputs }, inputs.map(p => p.pixels.buffer));
      } catch { if (active && !controller.signal.aborted) setError(new AppError(x => x.duplicatePages.failed)); }
      finally { release(); }
    })();
    return () => { controller.abort(); active = false; worker.terminate(); if (workerRef.current === worker) workerRef.current = null; };
  }, [doc, sources, sigs, lang, attempt, started]);
  const changeSensitivity = (value: number) => {
    setSensitivity(value); setAnalysis(null); setSelected(new Set()); setConfirm(false);
    workerRef.current?.postMessage({ type: 'group', sensitivity: value, revision: ++revision.current });
  };
  const busy = output.busy || (started && !current && !error && !cancelled);
  const cancel = () => { abortRef.current?.abort(); workerRef.current?.terminate(); output.cancel(); setCancelled(true); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const restart = () => { output.reset(); setStarted(false); setAnalysis(null); setSelected(new Set()); setCancelled(false); setAttempt(n => n + 1); };
  const busyPhase = useWorkflowBusy(busy);
  if (output.result) return <WorkflowShell title={t.workflow.completed} state="completed" onClose={close} footer={<><Button onClick={restart}>{t.workflow.another}</Button>{selected.size > 0 && <Button onClick={() => onRemove(selected)}>{t.workflow.useResult}</Button>}<Button className="primary" onClick={() => downloadBytes(output.result!, t.workflow.reviewFilename)}>{t.workflow.download}</Button></>}><p>{t.workflow.reviewFilename} · {formatBytes(output.result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={m.title} selected={true} state={busy ? busyPhase : cancelled || output.cancelled ? 'cancelled' : error || output.error ? 'failed' : 'idle'} onClose={close} wide footer={<>
    <Button onClick={busy ? cancel : close}>{t.common.cancel}</Button>{!started && <Button className="primary" onClick={() => { setCancelled(false); setStarted(true); }}>{t.workflow.process}</Button>}{(!busy && (cancelled || output.cancelled || error || output.error)) && <Button onClick={restart}>{t.workflow.another}</Button>}
    <Button disabled={!current || busy || cancelled || selected.size === 0 || selected.size >= doc.pages.length} onClick={() => setConfirmRemoval(true)}>{t.workflow.removeFromWorkspace}</Button>
    <Button className="primary" disabled={!started || busy || cancelled || !current || !!error || selected.size >= doc.pages.length} onClick={() => setConfirm(true)}>{t.workflow.createPdf}</Button>
  </>}>
    {!started ? <p>{t.workflow.reviewReady}</p> : output.error ? <p role="alert">{errorText(output.error, t)}</p> : !busy && (cancelled || output.cancelled) ? <p role="status">{t.workflow.cancelled}</p> : error ? <p role="alert">{errorText(error, t)}</p> : output.busy || !current ? <div role="status"><p>{m.progress(Math.min(progress, doc.pages.length * 2), doc.pages.length * 2)}</p><progress value={progress} max={doc.pages.length * 2} /></div> : <>
      <p>{m.hint}</p>{selected.size >= doc.pages.length && <p>{t.workflow.keepPage}</p>}
      <label>{m.sensitivity} <Input type="range" min="0" max="1" step="0.1" value={sensitivity} onChange={e => changeSensitivity(Number(e.target.value))} /></label>
      <p className="muted">{m.sliderHint}</p>
      {!current.groups.length && <p>{m.none}</p>}
      {current.groups.map(group => <section key={group.pages[0].id}><h4>{group.confidence === 'identical' ? m.identical : group.confidence === 'verySimilar' ? m.verySimilar : m.similar}</h4><div className="blank-review">
        {group.pages.map((page, index) => { const number = doc.pages.findIndex(p => p.id === page.id) + 1; return <label className="blank-review-item" key={page.id}>
          <div className="thumb-box"><div className="thumb" style={{ aspectRatio: `${page.width} / ${page.height}`, [page.width >= page.height ? 'width' : 'height']: '100%' }}><img src={current.previews[page.id]} alt="" /></div></div>
          <span><Checkbox checked={selected.has(page.id)} onChange={e => setSelected(current => { const next = new Set(current); if (e.target.checked) next.add(page.id); else next.delete(page.id); return next; })} /> {m.page(number)}</span>
          {index === 0 && <small>{m.keep}</small>}{page.marked && <small>{m.marked}</small>}
        </label>; })}
      </div></section>)}
    </>}
    {confirmRemoval && current && <Modal title={m.confirmTitle} onClose={() => setConfirmRemoval(false)} footer={<><Button onClick={() => setConfirmRemoval(false)}>{t.common.cancel}</Button><Button className="primary" onClick={() => onRemove(selected)}>{t.workflow.removeFromWorkspace}</Button></>}><p>{m.confirm(selected.size)}</p></Modal>}
    {confirm && current && <Modal title={m.confirmTitle} onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>{t.common.cancel}</Button><Button className="primary" onClick={() => { setConfirm(false); void output.run(selected); }}>{t.workflow.createPdf}</Button></>}><p>{t.workflow.confirmReview(selected.size)}</p></Modal>}
  </WorkflowShell>;
}
