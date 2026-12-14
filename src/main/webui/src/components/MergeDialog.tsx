import { useHeifImport } from './useHeifImport';
import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { buildPdf } from '../lib/build';
import { formatBytes } from '../lib/compress';
import { downloadBytes } from '../lib/download';
import { loadSourceFromFile, isPdfFile, isImageFile } from '../lib/sources';
import { emptyDoc, uid } from '../lib/workspace';
import type { Doc, PageRef, Sources } from '../lib/types';
import { Button, Input } from './DesignSystem';
import { PasswordDialog } from './PasswordDialog';
import { isSafeInput } from '../lib/compareSafety';
import { ResultApplication } from '../lib/resultApplication';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';

export function MergeDialog({ onClose, onEdit, doc, workspaceSources }: { onClose: () => void; onEdit: (bytes: Uint8Array, signal: AbortSignal) => Promise<void>; doc: Doc; workspaceSources: Sources }) {
  const { t, lang } = useI18n();
  const heif = useHeifImport();
  const [files, setFiles] = useState<File[]>([]), [result, setResult] = useState<Uint8Array | null>(null);
  const [busy, setBusy] = useState(false), [cancelled, setCancelled] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState('');
  const [password, setPassword] = useState<{ name: string; incorrect: boolean; resolve: (value: string | null) => void } | null>(null);
  const application = useRef(new ResultApplication()).current;
  const [applying, setApplying] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const cancel = () => { controller.current?.abort(); heif.cancel(); password?.resolve(null); setPassword(null); };
  const close = () => { if ((busy || application.pending) && !window.confirm(t.workflow.confirmCancel)) return; application.cancel(); cancel(); onClose(); };
  const run = async () => {
    const task = new AbortController(); controller.current = task;
    setBusy(true); setCancelled(false); setError(''); heif.clear();
    const sources: Sources = new Map(); const pages: PageRef[] = [];
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      task.signal.throwIfAborted();
      for (const [i, file] of files.entries()) {
        task.signal.throwIfAborted();
        setProgress(t.receipts.progress(i + 1, files.length));
        if (!isPdfFile(file) && !isImageFile(file)) throw new AppError(t => t.errors.unsupported(file.name));
        const original = new Uint8Array(await file.arrayBuffer());
        task.signal.throwIfAborted();
        if (!await isSafeInput(original, isImageFile(file), doc, workspaceSources)) throw new AppError(t => t.compare.sensitive);
        const source = await loadSourceFromFile(file, (name, incorrect) => task.signal.aborted ? Promise.resolve(null) : new Promise(resolve => setPassword({ name, incorrect, resolve })), heif.options(file.name, task.signal));
        sources.set(source.id, source);
        task.signal.throwIfAborted();
        pages.push(...source.pages.map((_, index) => ({ id: uid(), src: source.id, index, rot: 0 as const })));
      }
      const bytes = await buildPdf({ ...emptyDoc, pages }, null, sources, { mode: 'vector', sigs: [], lang, signal: task.signal });
      task.signal.throwIfAborted(); setResult(bytes);
    } catch (e) { if (!task.signal.aborted) setError(errorText(e, t)); }
    finally { for (const source of sources.values()) await source.destroy?.(); setBusy(false); setProgress(''); if (task.signal.aborted) setCancelled(true); }
  };
  const busyPhase = useWorkflowBusy(busy);
  const apply = async (bytes: Uint8Array) => {
    if (application.pending) return;
    setApplying(true); setError('');
    try { await application.run(signal => onEdit(bytes, signal)); }
    catch (e) { setError(errorText(e, t)); }
    finally { setApplying(false); }
  };
  if (result) return <WorkflowShell title={t.workflow.completed} state={applying ? 'processing' : 'completed'} onClose={close} onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); }} footer={<><Button disabled={applying} onClick={() => setResult(null)}>{t.workflow.another}</Button><Button disabled={applying} onClick={() => void apply(result)}>{t.workflow.useResult}</Button><Button disabled={applying} className="primary" onClick={() => downloadBytes(result, t.mergeWorkflow.filename)}>{t.workflow.download}</Button></>}><p>{t.mergeWorkflow.filename} · {formatBytes(result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p>{heif.ui}{error && <p role="alert">{error}</p>}</WorkflowShell>;
  return <><WorkflowShell title={t.mergeWorkflow.title} selected={files.length > 0} state={busy ? busyPhase : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); if (!busy) { setFiles(Array.from(e.dataTransfer.files)); setError(''); setCancelled(false); } }} footer={<><Button onClick={busy ? cancel : close}>{busy ? t.common.cancel : t.common.close}</Button><Button className="primary" disabled={busy || files.length < 2} onClick={() => void run()}>{t.workflow.process}</Button></>}>
    <p>{t.mergeWorkflow.description}</p><label>{t.receipts.files} <Input type="file" accept=".pdf,application/pdf,image/*,.heic,.heif,image/heic,image/heif" multiple disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setError(''); setCancelled(false); }} /></label>
    <ol>{files.map((file, i) => <li key={i}>{file.name} <Button disabled={busy || i === 0} aria-label={t.mergeWorkflow.moveUp(file.name)} onClick={() => setFiles(old => { const next = [...old]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; return next; })}>↑</Button> <Button disabled={busy || i === files.length - 1} aria-label={t.mergeWorkflow.moveDown(file.name)} onClick={() => setFiles(old => { const next = [...old]; [next[i], next[i + 1]] = [next[i + 1], next[i]]; return next; })}>↓</Button></li>)}</ol><p role="status">{cancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
  </WorkflowShell>{heif.ui}{password && <PasswordDialog name={password.name} incorrect={password.incorrect} onSubmit={value => { password.resolve(value); setPassword(null); }} />}</>;
}
