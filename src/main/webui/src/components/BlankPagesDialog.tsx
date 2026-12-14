import { Button, Input, Checkbox } from './DesignSystem';
import { Modal } from './Modal';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { blankCandidates, blanknessScore, forEachBlankPage, type BlankPageScore } from '../lib/blankPages';
import { AppError, errorText } from '../lib/errors';
import { pageGeom } from '../lib/geometry';
import { renderBlankPagePreview, reviewMarkedPageIds } from '../lib/blankPagePreview';
import { filledSources } from '../lib/raster';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { useReviewExport } from './useReviewExport';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';
import type { Signature } from '../lib/signatures';

export function BlankPagesDialog({ doc, sources, sigs, onClose, onRemove }: { doc: Doc; sources: Sources; sigs: Signature[]; onClose: () => void; onRemove: (ids: Set<string>) => void }) {
  const { t, lang } = useI18n();
  const b = t.blankPages;
  const [scores, setScores] = useState<(BlankPageScore & { preview: string })[]>([]);
  const [analyzedDoc, setAnalyzedDoc] = useState(doc);
  const [analyzedSources, setAnalyzedSources] = useState(sources);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sensitivity, setSensitivity] = useState(0.002);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmRemoval, setConfirmRemoval] = useState(false);

  const output = useReviewExport(doc, sources, sigs);
  const [started, setStarted] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!started) return;
    const controller = new AbortController(); abortRef.current = controller;
    let active = true;
    const run = async () => {
      const results: (BlankPageScore & { preview: string })[] = [];
      setAnalyzedDoc(doc); setAnalyzedSources(sources); setScores([]); setDone(false); setError(null); setSelected(new Set());
      const marked = reviewMarkedPageIds(doc);
      let release = () => {};
      try {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        controller.signal.throwIfAborted();
        const prepared = await filledSources(doc, doc.pages, sources, undefined, controller.signal);
        release = prepared.release;
        await forEachBlankPage(doc.pages, controller.signal, async (page) => {
          if (!active || controller.signal.aborted) return;
          const canvas = await renderBlankPagePreview(page, doc, prepared.sources);
          if (!active || controller.signal.aborted) { canvas.width = 0; canvas.height = 0; return; }
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error();
          results.push({ id: page.id, score: blanknessScore(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height), hasPlacements: marked.has(page.id), preview: canvas.toDataURL('image/png') });
          canvas.width = 0; canvas.height = 0;
          setScores([...results]);
        });
        if (active && !controller.signal.aborted) { setSelected(blankCandidates(results, 0.002)); setDone(true); }
      } catch {
        if (active && !controller.signal.aborted) setError(new AppError((m) => m.blankPages.failed));
      } finally { release(); }
    };
    void run();
    return () => { controller.abort(); active = false; };
  }, [doc, sources, attempt, started]);

  const busy = output.busy || (started && !done && !error && !cancelled);
  const cancel = () => { abortRef.current?.abort(); output.cancel(); setCancelled(true); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const restart = () => { output.reset(); setStarted(false); setDone(false); setScores([]); setSelected(new Set()); setCancelled(false); setAttempt(n => n + 1); };
  const busyPhase = useWorkflowBusy(busy);
  if (output.result) return <WorkflowShell title={t.workflow.completed} state="completed" onClose={close} footer={<><Button onClick={restart}>{t.workflow.another}</Button>{selected.size > 0 && <Button onClick={() => onRemove(selected)}>{t.workflow.useResult}</Button>}<Button className="primary" onClick={() => downloadBytes(output.result!, t.workflow.reviewFilename)}>{t.workflow.download}</Button></>}><p>{t.workflow.reviewFilename} · {formatBytes(output.result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={b.title} selected={true} state={busy ? busyPhase : cancelled || output.cancelled ? 'cancelled' : error || output.error ? 'failed' : 'idle'} onClose={close} wide footer={<>
    <Button onClick={busy ? cancel : close}>{t.common.cancel}</Button>{!started && <Button className="primary" onClick={() => { setCancelled(false); setStarted(true); }}>{t.workflow.process}</Button>}{(!busy && (cancelled || output.cancelled || error || output.error)) && <Button onClick={restart}>{t.workflow.another}</Button>}
    <Button disabled={!done || busy || cancelled || analyzedDoc !== doc || analyzedSources !== sources || selected.size === 0 || selected.size >= doc.pages.length} onClick={() => setConfirmRemoval(true)}>{t.workflow.removeFromWorkspace}</Button>
    <Button className="primary" disabled={!started || busy || cancelled || !done || analyzedDoc !== doc || analyzedSources !== sources || selected.size >= doc.pages.length} onClick={() => void output.run(selected)}>{t.workflow.createPdf}</Button>
  </>}>
    {!started ? <p>{t.workflow.reviewReady}</p> : output.error ? <p role="alert">{errorText(output.error, t)}</p> : !busy && (cancelled || output.cancelled) ? <p role="status">{t.workflow.cancelled}</p> : error ? <p role="alert">{errorText(error, t)}</p> : (output.busy || !done || analyzedDoc !== doc || analyzedSources !== sources) ? <div role="status"><p>{b.progress(scores.length, doc.pages.length)}</p><progress value={scores.length} max={doc.pages.length} /></div> : <>
      <p>{b.hint}</p>{selected.size >= doc.pages.length && <p>{t.workflow.keepPage}</p>}
      <label>{b.sensitivity} <Input type="range" min="0" max="0.02" step="0.0005" value={sensitivity} onChange={(e) => { const value = Number(e.target.value); setSensitivity(value); setSelected(blankCandidates(scores, value)); }} /> {new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 2 }).format(sensitivity)}</label>
      <p className="muted">{b.sliderHint}</p>
      <div className="blank-review">
        {doc.pages.map((page, i) => {
          const result = scores[i];
          const g = pageGeom(page, sources);
          const width = page.crop?.w ?? g.width, height = page.crop?.h ?? g.height;
          return <label className="blank-review-item" key={page.id}>
            <div className="thumb-box"><div className="thumb" style={{ aspectRatio: `${width} / ${height}`, [width >= height ? 'width' : 'height']: '100%' }}><img src={result.preview} alt="" draggable={false} /></div></div>
            <span><Checkbox checked={selected.has(page.id)} onChange={(e) => setSelected((current) => { const next = new Set(current); if (e.target.checked) next.add(page.id); else next.delete(page.id); return next; })} /> {b.page(i + 1)}</span>
            <small>{b.score(new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 2 }).format(result.score))}</small>
            {result.hasPlacements && <small>{b.marked}</small>}
          </label>;
        })}
      </div>
    </>}
    {confirmRemoval && <Modal title={t.duplicatePages.confirmTitle} onClose={() => setConfirmRemoval(false)} footer={<><Button onClick={() => setConfirmRemoval(false)}>{t.common.cancel}</Button><Button className="primary" onClick={() => onRemove(selected)}>{t.workflow.removeFromWorkspace}</Button></>}><p>{t.duplicatePages.confirm(selected.size)}</p></Modal>}
  </WorkflowShell>;
}
