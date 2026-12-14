import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox } from './DesignSystem';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { extractDocumentText } from '../lib/extractDocumentText';
import { findingsForPage } from '../lib/personalDataBoxes';
import { redactFindings, type PageFinding } from '../lib/personalDataRedact';
import type { Commit } from '../lib/history';
import type { Signature } from '../lib/signatures';
import type { ToastFn } from '../App';
import type { Doc, Sources } from '../lib/types';

/** Detections default to selected unless they are weak signals (a bare postal code or date). */
const DEFAULT_SELECT_SCORE = 0.5;

export default function PersonalDataDialog({ doc, sources, sigs, commit, undo, toast, onClose }: { doc: Doc; sources: Sources; sigs: Signature[]; commit: Commit; undo: () => void; toast: ToastFn; onClose: () => void }) {
  const { t, lang } = useI18n(); const x = t.personalData;
  const [findings, setFindings] = useState<PageFinding[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [error, setError] = useState('');
  const [wasCancelled, setWasCancelled] = useState(false);
  const controller = useRef<AbortController | null>(null), cancelled = useRef(false);
  const cancel = () => { cancelled.current = true; controller.current?.abort(); };
  useEffect(() => () => { cancelled.current = true; controller.current?.abort(); }, []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const run = async () => {
    cancelled.current = false; const abort = new AbortController(); controller.current = abort;
    setWasCancelled(false); setBusy(true); setError(''); setFindings(null); setProgress('');
    try {
      const indices = doc.pages.map((_, i) => i);
      const pages = await extractDocumentText(doc, sources, sigs, indices, lang, abort, (n, total) => setProgress(x.progress(n, total)), true);
      abort.signal.throwIfAborted();
      const all: PageFinding[] = pages.flatMap((fragments, i) => findingsForPage(fragments, i).map(f => ({ ...f, pageId: doc.pages[indices[i]].id })));
      setFindings(all); setSelected(new Set(all.filter(f => f.score >= DEFAULT_SELECT_SCORE).map(f => f.id))); setProgress('');
    } catch (e) { if (!cancelled.current) setError(errorText(e instanceof AppError ? e : new AppError(t => t.personalData.failed), t)); }
    finally { setBusy(false); if (cancelled.current) setWasCancelled(true); }
  };
  const toggle = (id: string, on: boolean) => setSelected(old => { const next = new Set(old); if (on) next.add(id); else next.delete(id); return next; });
  const redact = () => {
    if (!findings) return;
    const result = redactFindings(doc, sources, findings, selected);
    if (!result.boxes) { setError(errorText(new AppError(t => t.personalData.nothing), t)); return; }
    commit(d => redactFindings(d, sources, findings, selected).doc);
    toast(x.done(result.boxes, result.pages), { label: t.toast.undo, run: undo });
    onClose();
  };
  const busyPhase = useWorkflowBusy(busy);
  const pageNo = (id: string) => doc.pages.findIndex(p => p.id === id) + 1;
  return <WorkflowShell wide title={x.title} state={busy ? busyPhase : wasCancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close}
    footer={<><Button onClick={busy ? cancel : close}>{busy ? t.common.cancel : t.common.close}</Button><Button disabled={busy} onClick={() => void run()}>{findings ? x.again : x.analyze}</Button><Button className="primary" disabled={busy || !selected.size} onClick={redact}>{x.redact(selected.size)}</Button></>}>
    <p>{x.description}</p>
    <p className="notice" role="note">{x.limits}</p>
    <p role="status">{wasCancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
    {findings && (findings.length === 0 ? <p role="status">{x.none}</p> : <>
      <p role="status">{x.found(findings.length)}</p>
      <p><Button onClick={() => setSelected(new Set(findings.map(f => f.id)))}>{x.selectAll}</Button> <Button onClick={() => setSelected(new Set(findings.filter(f => f.confidence === 'confirmed').map(f => f.id)))}>{x.selectValidated}</Button> <Button onClick={() => setSelected(new Set())}>{x.selectNone}</Button></p>
      <ul className="pd-list" style={{ listStyle: 'none', padding: 0, maxHeight: '45vh', overflow: 'auto' }}>
        {findings.map(f => <li key={f.id}><label><Checkbox checked={selected.has(f.id)} onChange={e => toggle(f.id, e.target.checked)} /> <strong>{x.categories[f.category]}</strong> <code>{f.value.replace(/\s+/g, ' ')}</code> · {x.page(pageNo(f.pageId))} · {f.confidence === 'confirmed' ? x.validated : x.uncertain} ({Math.round(f.score * 100)}%)</label></li>)}
      </ul>
      <p>{x.afterNote}</p></>)}
  </WorkflowShell>;
}
