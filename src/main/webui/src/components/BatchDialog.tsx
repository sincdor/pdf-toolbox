import { useHeifImport } from './useHeifImport';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { executeBatch, type BatchResult } from '../lib/batchExecutor';
import { makeBatchProcessor, type BatchFile, type BatchWarning } from '../lib/batchProcessor';
import { blanknessScore } from '../lib/blankPages';
import { hasVisibleDecoration, renderBlankPagePreview } from '../lib/blankPagePreview';
import { downloadBytes, zipFilesCooperative } from '../lib/download';
import { parseBatchRecipes, RECIPE_STORAGE_KEY } from '../lib/batchRecipeStorage';
import { duplicateBatchRecipe, isBatchRecipe, type Recipe } from '../lib/recipes';
import { isSafeInput } from '../lib/compareSafety';
import { isImageFile } from '../lib/sources';
import type { Doc, Sources } from '../lib/types';
import { Button, Input, Select, Textarea, Checkbox } from './DesignSystem';
import { WorkflowShell } from './WorkflowShell';

export function loadBatchRecipes(saving: boolean): Recipe[] { try { return saving ? parseBatchRecipes(localStorage.getItem(RECIPE_STORAGE_KEY)) : []; } catch { return []; } }
type Review = { name: string; pages: { id: string; number: number; image: string }[]; selected: Set<string>; resolve: (ids: Set<string>) => void };
export function BatchDialog({ onClose, custom, setCustom, doc, sources }: { onClose: () => void; custom: Recipe[]; setCustom: React.Dispatch<React.SetStateAction<Recipe[]>>; doc: Doc; sources: Sources }) {
  const { t, lang } = useI18n(); const b = t.batch;
  const heif = useHeifImport();
  const builtins: Recipe[] = [
    { version: 1, name: b.email, operations: [{ id: 'compress', params: { level: 'balanced' } }] },
    { version: 1, name: b.upload, operations: [{ id: 'compress', params: { level: 'balanced' } }, { id: 'rename', params: { pattern: 'document-{n}' } }] },
    { version: 1, name: b.blanks, operations: [{ id: 'removeBlank', params: { threshold: 0.002 } }] },
  ];
  const [choice, setChoice] = useState(0), [files, setFiles] = useState<File[]>([]), [editing, setEditing] = useState(false), [json, setJson] = useState(''), [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false), [cancelled, setCancelled] = useState(false), [error, setError] = useState(''), [index, setIndex] = useState(0), [part, setPart] = useState(0), [parts, setParts] = useState(1);
  const [results, setResults] = useState<BatchResult<File, BatchFile[], BatchWarning>[]>([]), [review, setReview] = useState<Review | null>(null);
  const busyRef = useRef(false); busyRef.current = busy;
  const importGeneration = useRef(0);
  const controller = useRef<AbortController | null>(null); const reviewRef = useRef<Review | null>(null); reviewRef.current = review;
  const recipes = [...builtins, ...custom], selected = recipes[choice] ?? builtins[0];
  const recipeKey = JSON.stringify(selected);
  useEffect(() => { if (busyRef.current) controller.current?.abort(); setResults([]); setCancelled(false); }, [recipeKey]);
  const cancel = () => { controller.current?.abort(); heif.cancel(); reviewRef.current?.resolve(new Set()); setReview(null); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const save = () => { try { const value: unknown = JSON.parse(json); if (!isBatchRecipe(value)) throw new Error(); setCustom(old => choice >= builtins.length ? old.map((r, i) => i === choice - builtins.length ? value : r) : [...old, value]); if (choice < builtins.length) setChoice(builtins.length + custom.length); setResults([]); setCancelled(false); setError(''); } catch { setError(errorText(new AppError(m => m.batch.invalid), t)); } };
  const run = async () => {
    heif.clear(); importGeneration.current++; busyRef.current = true;
    const task = new AbortController(); controller.current = task; setBusy(true); setCancelled(false); setResults([]); setError(''); setIndex(0); setPart(0);
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      const processor = makeBatchProcessor({ heif: (file, signal) => heif.options(file.name, signal), lang, password, operationCount: selected.operations.length, index: f => files.indexOf(f), progress: (n, total) => { setPart(n); setParts(total); }, review: async (state, threshold, signal) => {
        const pages: Review['pages'] = [];
        for (const [i, page] of state.doc.pages.entries()) { signal.throwIfAborted(); const canvas = await renderBlankPagePreview(page, state.doc, state.sources); const score = blanknessScore(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height); if (score <= threshold && !hasVisibleDecoration(page, state.doc, lang)) pages.push({ id: page.id, number: i + 1, image: canvas.toDataURL('image/png') }); canvas.width = 0; canvas.height = 0; await new Promise<void>(resolve => setTimeout(resolve, 0)); }
        signal.throwIfAborted(); if (!pages.length) return new Set<string>();
        return new Promise<Set<string>>(resolve => { const done = (ids: Set<string>) => { signal.removeEventListener('abort', abort); resolve(ids); }; const abort = () => done(new Set()); signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort(); else setReview({ name: state.file.name, pages, selected: new Set(pages.map(p => p.id)), resolve: done }); });
      } });
      const originalOpen = processor.open; processor.open = async (file, signal) => { const bytes = new Uint8Array(await file.arrayBuffer()); if (!await isSafeInput(bytes, isImageFile(file), doc, sources)) throw new AppError(m => m.compare.sensitive); return originalOpen(file, signal); };
      const result = await executeBatch(files, selected, processor, task.signal, i => { setIndex(i); setPart(0); setParts(1); });
      if (result.cancelled) setCancelled(true); else { setResults(result.results); setIndex(files.length); }
    } catch (e) { if (task.signal.aborted) setCancelled(true); else setError(errorText(e, t)); } finally { setBusy(false); }
  };
  const outputs = results.flatMap(r => r.status === 'ok' ? r.output : []);
  const zip = async () => { const task = new AbortController(); controller.current = task; setBusy(true); try { const bytes = await zipFilesCooperative(outputs, task.signal); task.signal.throwIfAborted(); downloadBytes(bytes, 'batch.zip', 'application/zip'); } catch (e) { if (task.signal.aborted) { setResults([]); setCancelled(true); } else setError(errorText(e, t)); } finally { setBusy(false); } };
  return <WorkflowShell title={b.title} state={busy ? 'processing' : cancelled ? 'cancelled' : results.length ? 'completed' : error ? 'failed' : 'idle'} selected={files.length > 0} onClose={close} wide onDragOver={e => { e.preventDefault(); e.stopPropagation(); }} onDrop={e => { e.preventDefault(); e.stopPropagation(); if (!busy) { setFiles(Array.from(e.dataTransfer.files)); setResults([]); setCancelled(false); } }} footer={<><Button onClick={busy ? cancel : close}>{busy ? t.common.cancel : t.common.close}</Button>{!busy && !results.length && <Button className="primary" disabled={!files.length || (selected.operations.some(o => o.id === 'protect') && !password)} onClick={() => void run()}>{t.workflow.process}</Button>}{!busy && results.length > 0 && <Button onClick={() => { setResults([]); setCancelled(false); setError(''); }}>{b.another}</Button>}{!busy && outputs.length > 0 && <Button className="primary" onClick={() => void zip()}>{b.zip}</Button>}</>}>
    <p>{b.description}</p><label>{t.receipts.files} <Input type="file" multiple accept=".pdf,application/pdf,image/*,.heic,.heif,image/heic,image/heif" disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setResults([]); setCancelled(false); }} /></label>
    <ul>{files.map((f, i) => <li key={i}>{f.name}</li>)}</ul>
    <label>{b.recipe} <Select disabled={busy} value={choice} onChange={e => { setChoice(Number(e.target.value)); setResults([]); setEditing(false); }}>{recipes.map((r, i) => <option value={i} key={i}>{r.name}</option>)}</Select></label>{' '}
    <Button disabled={busy} onClick={() => { setJson(JSON.stringify(selected, null, 2)); setEditing(!editing); }}>{b.manage}</Button>
    {selected.operations.some(o => o.id === 'protect') && <label>{b.password} <Input type="password" disabled={busy} value={password} onChange={e => { setPassword(e.target.value); setResults([]); setCancelled(false); }} /></label>}
    {editing && <section><p>{b.storage} {b.syntax}</p><label>{b.json}<Textarea className="batch-json" disabled={busy} rows={12} value={json} onChange={e => setJson(e.target.value)} /></label><div><Button disabled={busy} onClick={save}>{b.save}</Button> <Button disabled={busy} onClick={() => { const copy = duplicateBatchRecipe(selected, b.copySuffix); setCustom(old => [...old, copy]); setChoice(builtins.length + custom.length); setJson(JSON.stringify(copy, null, 2)); setResults([]); setCancelled(false); setError(''); }}>{b.duplicate}</Button> {choice >= builtins.length && <Button disabled={busy} onClick={() => { setResults([]); setCancelled(false); setCustom(old => old.filter((_, i) => i !== choice - builtins.length)); setChoice(0); setEditing(false); }}>{b.delete}</Button>} <Button onClick={() => downloadBytes(new TextEncoder().encode(JSON.stringify(selected, null, 2)), 'recipe.json', 'application/json')}>{b.export}</Button></div><label>{b.import} <Input type="file" disabled={busy} accept="application/json,.json" onChange={e => { const f = e.target.files?.[0]; if (f) { const generation = importGeneration.current; void f.text().then(text => { if (busyRef.current || generation !== importGeneration.current) return; try { const value: unknown = JSON.parse(text); if (!isBatchRecipe(value)) throw new Error(); setCustom(old => [...old, value]); setChoice(builtins.length + custom.length); setJson(JSON.stringify(value, null, 2)); setResults([]); setCancelled(false); setError(''); } catch { setError(errorText(new AppError(m => m.batch.invalid), t)); } }); } }} /></label></section>}
    {busy && <><p>{b.progress(Math.min(index + 1, files.length), files.length)}</p><progress aria-label={b.overall} value={index} max={files.length} /><progress aria-label={b.current} value={part} max={parts} /></>}
    {review && <section><h3>{review.name}</h3><p>{b.review}</p><div className="blank-review">{review.pages.map(p => <label className="blank-review-item" key={p.id}><Checkbox checked={review.selected.has(p.id)} onChange={e => setReview(old => { if (!old) return old; const next = new Set(old.selected); if (e.target.checked) next.add(p.id); else next.delete(p.id); return { ...old, selected: next }; })} /><img src={p.image} alt={b.page(p.number)} />{b.page(p.number)}</label>)}</div><Button onClick={() => { review.resolve(review.selected); setReview(null); }}>{b.remove}</Button></section>}
    {heif.ui}{cancelled && <p role="status">{b.cancelled}</p>}{error && <p role="alert">{error}</p>}
    {results.map((r, i) => <section key={i}><strong>{r.input.name}: {r.status === 'ok' ? b.success : b.failed}</strong>{r.status === 'failed' ? <p role="alert">{errorText(r.error, t)}</p> : <>{r.warnings.map((warning, j) => <p key={j}>{warning.kind === 'compression' ? b.warning : b.formWarning(warning.field, warning.kind)}</p>)}{r.output.map((f, j) => <p key={j}>{f.name} <Button onClick={() => downloadBytes(f.bytes, f.name)}>{b.individual}</Button></p>)}</>}</section>)}
  </WorkflowShell>;
}
