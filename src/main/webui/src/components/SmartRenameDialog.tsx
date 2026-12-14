import { Button, Input, Checkbox, Select } from './DesignSystem';
import { PasswordDialog } from './PasswordDialog';
import { openPdfWithPassword } from '../lib/pdfPassword';
import { forEachCooperative } from '../lib/cooperative';
import { abortable } from '../lib/abortable';
import { formatBytes } from '../lib/compress';
import { boundedScale } from '../lib/render';
import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { downloadBytes, zipFilesCooperative } from '../lib/download';
import { AppError, errorText } from '../lib/errors';
import { isPdfFile } from '../lib/sources';
import { isSafeComparisonSource } from '../lib/compareSafety';
import type { Doc, Sources } from '../lib/types';
import { startOcrWorker } from '../lib/ocrWorker';
import { detectRenameFields, needsRenameOcr, planRenames, type ConflictPolicy, type RenameFields } from '../lib/smartRename';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';

const PRESETS = ['{tipo}_{data}_{numero}', '{data}_{tipo}_{numero}', '{ano}-{mes}-{dia} {titulo}', '{data}_{original}', '{seq}_{tipo}_{data}'];
type Result = { file: File; bytes: Uint8Array; fields: RenameFields };
export default function SmartRenameDialog({ doc, sources, onClose }: { doc: Doc; sources: Sources; onClose: () => void }) {
  const { t, lang } = useI18n(); const x = t.smartRename;
  const [files, setFiles] = useState<File[]>([]); const [results, setResults] = useState<Result[] | null>(null);
  const [forceOcr, setForceOcr] = useState(false);
  const [template, setTemplate] = useState('{tipo}_{data}_{numero}'); const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<ConflictPolicy>('number'); const [edits, setEdits] = useState<(string | undefined)[]>([]);
  const [passwordRequest, setPasswordRequest] = useState<{ name: string; incorrect: boolean; resolve: (password: string | null) => void } | null>(null);
  const [progress, setProgress] = useState(''); const [error, setError] = useState('');
  const [wasCancelled, setWasCancelled] = useState(false);
  const [fileResult, setFileResult] = useState<{ bytes: Uint8Array; name: string; mime: string } | null>(null);
  const controller = useRef(new AbortController());
  const cancelled = useRef(false); const worker = useRef<import('tesseract.js').Worker | null>(null);
  const startup = useRef<{ cancel(): void } | null>(null);
  const stop = () => { cancelled.current = true; passwordRequest?.resolve(null); setPasswordRequest(null); controller.current.abort(); startup.current?.cancel(); void worker.current?.terminate(); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; stop(); onClose(); };
  const run = async () => {
    cancelled.current = false; controller.current = new AbortController(); setWasCancelled(false); setBusy(true); setError(''); setResults(null); setEdits([]);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      controller.current.signal.throwIfAborted();
      const out: Result[] = [];
      for (const [i, file] of files.entries()) {
        if (cancelled.current || controller.current.signal.aborted) return;
        if (!isPdfFile(file)) throw new AppError(t => t.errors.unsupported(file.name));
        setProgress(x.progress(i + 1, files.length));
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (cancelled.current || controller.current.signal.aborted) return;
        if (!isSafeComparisonSource({ id: '', bytes }, doc, sources)) throw new AppError(t => t.compare.sensitive);
        const opened = await openPdfWithPassword(bytes, file.name, (name, incorrect) => new Promise(resolve => setPasswordRequest({ name, incorrect, resolve })));
        setPasswordRequest(null);
        const task = opened.task;
        try {
          const pdf = opened.pdf;
          const texts: string[] = [];
          for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
            if (cancelled.current || controller.current.signal.aborted) return;
            const page = await pdf.getPage(pageNo);
            const content = await page.getTextContent();
            let text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
            if (forceOcr || needsRenameOcr(text)) {
              if (!worker.current) {
                const { createWorker } = await import('tesseract.js'); if (cancelled.current || controller.current.signal.aborted) return;
                const base = new URL('ocr/', document.baseURI).href;
                const s = startOcrWorker<import('tesseract.js').Worker>((onWorkerCreated, errorHandler) => createWorker(lang === 'pt' ? 'por' : 'eng', 1, { workerPath: `${base}worker.min.js`, corePath: `${base}tesseract-core-lstm.wasm.js`, langPath: base, gzip: true, workerBlobURL: false, cacheMethod: 'none', onWorkerCreated, errorHandler } as Parameters<typeof createWorker>[2]));
                startup.current = s; worker.current = await s.startup; startup.current = null;
              }
              if (cancelled.current || controller.current.signal.aborted) return;
              const baseViewport = page.getViewport({ scale: 1 });
              const viewport = page.getViewport({ scale: boundedScale(baseViewport.width, baseViewport.height, 1.5) }); const canvas = document.createElement('canvas');
              canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
              try {
                await page.render({ canvas, viewport }).promise;
                if (cancelled.current || controller.current.signal.aborted) return;
                const ocrText = (await abortable(worker.current.recognize(canvas), controller.current.signal)).data.text;
                text = ocrText.trim() ? ocrText + '\n' + text : text;
              } finally { canvas.width = 0; canvas.height = 0; }
            }
            texts.push(text); page.cleanup();
          }
          out.push({ file, bytes, fields: detectRenameFields(texts.join('\n')) });
        } finally { await task.destroy(); }
      }
      if (!cancelled.current) { setResults(out); setProgress(''); }
    } catch (e) { if (!cancelled.current) setError(errorText(e instanceof AppError ? e : new AppError(t => t.smartRename.failed), t)); }
    finally { startup.current = null; if (worker.current) { void worker.current.terminate(); worker.current = null; } setBusy(false); if (cancelled.current) setWasCancelled(true); }
  };
  const plan = results ? planRenames(results.map(r => r.fields), results.map(r => r.file.name), template, policy, edits) : [];
  const names = plan.map(item => item.name);
  const download = async () => {
    cancelled.current = false; controller.current = new AbortController(); setWasCancelled(false); setBusy(true); setError('');
    const signal = controller.current.signal;
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      const output: { name: string; bytes: Uint8Array }[] = [];
      await forEachCooperative(results!, signal, (r, i) => {
        if (!isSafeComparisonSource({ id: '', bytes: r.bytes }, doc, sources)) throw new AppError(t => t.compare.sensitive);
        if (names[i] !== null) output.push({ name: names[i]!, bytes: r.bytes });
        setProgress(x.progress(i + 1, results!.length));
      });
      if (!output.length) throw new AppError(t => t.smartRename.nothing);
      const result = output.length === 1 ? { ...output[0], mime: 'application/pdf' } : { bytes: await zipFilesCooperative(output, signal, (n, total) => setProgress(x.progress(n, total))), name: 'pdfs.zip', mime: 'application/zip' };
      signal.throwIfAborted(); setFileResult(result);
    } catch (e) { if (!signal.aborted) setError(errorText(e instanceof AppError ? e : new AppError(t => t.smartRename.failed), t)); }
    finally { setBusy(false); setProgress(''); if (signal.aborted) setWasCancelled(true); }
  };
  const busyPhase = useWorkflowBusy(busy);
  if (fileResult) return <WorkflowShell title={t.workflow.completed} state="completed" onClose={onClose} footer={<><Button onClick={() => { setFileResult(null); setResults(null); }}>{t.workflow.another}</Button><Button className="primary" onClick={() => downloadBytes(fileResult.bytes, fileResult.name, fileResult.mime)}>{t.workflow.download}</Button></>}><p>{fileResult.name} · {formatBytes(fileResult.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={x.title} selected={files.length > 0} state={busy ? busyPhase : wasCancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} footer={<><Button onClick={busy ? stop : close}>{busy ? t.common.cancel : t.common.close}</Button><Button disabled={busy || !files.length} onClick={() => void run()}>{x.analyze}</Button><Button className="primary" disabled={busy || !results?.length} onClick={() => void download()}>{x.download}</Button></>}>
    <p>{x.description}</p><label>{x.files} <Input type="file" accept=".pdf,application/pdf" multiple disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setResults(null); setEdits([]); setError(''); }} /></label>
    <p><label><Checkbox checked={forceOcr} disabled={busy} onChange={e => setForceOcr(e.target.checked)} /> {x.forceOcr}</label></p>
    <p><label>{x.preset} <Select disabled={busy} value={PRESETS.includes(template) ? template : ''} onChange={e => { if (e.target.value) setTemplate(e.target.value); }}><option value="">{x.custom}</option>{PRESETS.map(p => <option key={p} value={p}>{p}</option>)}</Select></label></p>
    <p><label>{x.template} <Input value={template} disabled={busy} onChange={e => setTemplate(e.target.value)} /></label></p><p>{x.tokens}</p>
    <p><label>{x.conflicts} <Select disabled={busy} value={policy} onChange={e => setPolicy(e.target.value as ConflictPolicy)}><option value="number">{x.policyNumber}</option><option value="original">{x.policyOriginal}</option><option value="skip">{x.policySkip}</option></Select></label></p>
    <p role="status">{wasCancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
    {results && <><h3>{x.preview}</h3><ul className="rename-preview">{results.map((r, i) => <li key={i}><span>{r.file.name} →</span> <Input aria-label={x.nameFor(r.file.name)} value={edits[i] || (names[i]?.replace(/\.pdf$/i, '') ?? '')} disabled={busy || names[i] === null} onChange={e => setEdits(old => { const next = old.slice(); next[i] = e.target.value; return next; })} />{names[i] === null ? <strong role="status"> {x.skipped}</strong> : plan[i].conflict ? <em role="status"> {x.conflicted(names[i]!)}</em> : plan[i].fallback ? <em> {x.fallback}</em> : null}</li>)}</ul></>}
    {passwordRequest && <PasswordDialog key={`${passwordRequest.name}:${passwordRequest.incorrect}`} name={passwordRequest.name} incorrect={passwordRequest.incorrect} onSubmit={password => { passwordRequest.resolve(password); setPasswordRequest(null); }} />}
  </WorkflowShell>;
}
