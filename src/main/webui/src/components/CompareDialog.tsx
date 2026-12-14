import { Button, Input, Select } from './DesignSystem';
import { boundedScale } from '../lib/render';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { isPdfFile, loadSourceFromFile } from '../lib/sources';
import { type DiffPart } from '../lib/wordDiff';
import type { Doc, Source, Sources } from '../lib/types';
import { isSafeComparisonSource } from '../lib/compareSafety';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';
import { comparisonReport } from '../lib/reviewResult';
import { cancelledWorkflow } from '../lib/workflow';

type Result = { diff: DiffPart[]; image: string; visualChanged: boolean; missing: boolean };
async function comparePage(a: Source, b: Source, index: number, diff: (a: string, b: string) => Promise<DiffPart[]>, signal: AbortSignal): Promise<Result> {
  const sizes = await Promise.all([a, b].map(async source => index < source.pages.length && source.pdf ? (await source.pdf.getPage(index + 1)).getViewport({ scale: 1 }) : null));
  const scale = boundedScale(Math.max(...sizes.map(p => p?.width ?? 1)), Math.max(...sizes.map(p => p?.height ?? 1)), 1);
  const render = async (source: Source) => {
    signal.throwIfAborted();
    if (index >= source.pages.length || !source.pdf) return null;
    const page = await source.pdf.getPage(index + 1), viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const task = page.render({ canvas, viewport });
    const cancel = () => task.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try { signal.throwIfAborted(); await task.promise; } finally { signal.removeEventListener('abort', cancel); }
    signal.throwIfAborted();
    const content = await page.getTextContent();
    return { canvas, text: content.items.map(item => 'str' in item ? item.str : '').join(' ') };
  };
  const [left, right] = await Promise.all([render(a), render(b)]);
  const width = Math.max(left?.canvas.width ?? 0, right?.canvas.width ?? 0), height = Math.max(left?.canvas.height ?? 0, right?.canvas.height ?? 0);
  const make = (c: HTMLCanvasElement | undefined) => { const out = document.createElement('canvas'); out.width = width; out.height = height; const ctx = out.getContext('2d')!; ctx.fillStyle = 'white'; ctx.fillRect(0, 0, width, height); if (c) ctx.drawImage(c, 0, 0); return ctx.getImageData(0, 0, width, height); };
  const x = make(left?.canvas), y = make(right?.canvas); let visualChanged = !left || !right || left.canvas.width !== right.canvas.width || left.canvas.height !== right.canvas.height;
  for (let i = 0; i < x.data.length; i += 4) {
    if (i % 262144 === 0) { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal.throwIfAborted(); }
    const changed = Math.max(Math.abs(x.data[i] - y.data[i]), Math.abs(x.data[i + 1] - y.data[i + 1]), Math.abs(x.data[i + 2] - y.data[i + 2])) > 24;
    if (changed) { x.data[i] = 220; x.data[i + 1] = 30; x.data[i + 2] = 30; visualChanged = true; }
    else for (let k = 0; k < 3; k++) x.data[i + k] = Math.round(255 - (255 - x.data[i + k]) * .3);
  }
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; canvas.getContext('2d')!.putImageData(x, 0, 0);
  return { diff: await diff(left?.text ?? '', right?.text ?? ''), image: canvas.toDataURL(), visualChanged, missing: !left || !right };
}
export function CompareDialog({ sources, doc, onClose }: { sources: Sources; doc: Doc; onClose: () => void }) {
  const { t, lang } = useI18n(), x = t.compare;
  const abortRef = useRef<AbortController | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [request, setRequest] = useState<{ left: Source; right: Source } | null>(null);
  const owned = useRef(new Set<Source>());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; for (const source of owned.current) void source.destroy?.(); owned.current.clear(); }; }, []);
  const [items, setItems] = useState(() => [...sources.values()].filter(s => s.pdf && isSafeComparisonSource(s, doc, sources)));
  const [a, setA] = useState(items[0]?.id ?? ''), [b, setB] = useState(items[1]?.id ?? '');
  const [mode, setMode] = useState<'text' | 'visual'>('text'), [page, setPage] = useState(0);
  const [results, setResults] = useState<Result[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); abortRef.current = controller; const { signal } = controller; setCancelled(false); const left = request?.left, right = request?.right;
    setResults([]); setPage(0); setError('');
    if (!left || !right) { setBusy(false); return; }
    setBusy(true);
    const worker = new Worker(new URL('../lib/compareWorker.ts', import.meta.url), { type: 'module' });
    signal.addEventListener('abort', () => worker.terminate(), { once: true });
    const diff = (a: string, b: string) => new Promise<DiffPart[]>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = e => { signal.removeEventListener('abort', abort); resolve(e.data); };
      worker.onerror = e => { signal.removeEventListener('abort', abort); reject(e); };
      if (signal.aborted) abort(); else worker.postMessage({ a, b });
    });
    void (async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)); signal.throwIfAborted(); const result: Result[] = []; for (let i = 0; i < Math.max(left.pages.length, right.pages.length) && !signal.aborted; i++) { result.push(await comparePage(left, right, i, diff, signal)); } if (!signal.aborted) setResults(result); })().catch(() => { if (!signal.aborted) setError(errorText(new AppError(t => t.compare.error), t)); }).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => { controller.abort(); worker.terminate(); };
  }, [request]);
  const load = async (file: File, side: 'a' | 'b') => { try { if (!isPdfFile(file)) throw new AppError(t => t.errors.unsupported(file.name)); const source = await loadSourceFromFile(file); if (!mounted.current) { void source.destroy?.(); return; } if (!isSafeComparisonSource(source, doc, sources)) { void source.destroy?.(); throw new AppError(t => t.compare.sensitive); } owned.current.add(source); setItems(old => [...old, source]); setResults([]); setRequest(null); (side === 'a' ? setA : setB)(source.id); } catch (e) { setError(errorText(e, t)); } };
  const changed = (r: Result) => mode === 'visual' ? r.visualChanged : r.missing || r.diff.some(p => p.kind !== 'same');
  const differences = results.flatMap((r, i) => changed(r) ? [i] : []);
  const current = results[page];
  const cancel = () => { abortRef.current?.abort(); const state = cancelledWorkflow(); setBusy(state.busy); setCancelled(state.cancelled); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const restart = () => { setRequest(null); setResults([]); setError(''); setCancelled(false); setA(''); setB(''); };
  const start = () => { const left = items.find(s => s.id === a), right = items.find(s => s.id === b); if (left && right) setRequest({ left, right }); };
  const busyPhase = useWorkflowBusy(busy);
  const reportBytes = new TextEncoder().encode(comparisonReport(results, { page: x.page, visualChanged: t.workflow.visualChanged, visualSame: t.workflow.visualSame, missing: x.missing }));
  const report = () => downloadBytes(reportBytes, t.workflow.reportFilename, 'text/plain;charset=utf-8');
  return <WorkflowShell title={x.title} selected={!!a && !!b} state={busy ? busyPhase : cancelled ? 'cancelled' : error ? 'failed' : current ? 'completed' : 'idle'} onClose={close} wide footer={<><Button onClick={busy ? cancel : close}>{busy ? t.common.cancel : t.common.close}</Button>{(cancelled || current) && <Button onClick={restart}>{t.workflow.another}</Button>}{current && !busy && !cancelled && <Button className="primary" onClick={report}>{t.workflow.download}</Button>}{!current && !busy && <Button className="primary" disabled={!a || !b} onClick={start}>{t.workflow.process}</Button>}</>}>
    <p className="muted small">{x.hint}</p>
    <div className="compare-selectors">{([['a', a, setA, x.first], ['b', b, setB, x.second]] as const).map(([side, value, setter, label]) => <div key={side}><label>{label}<Select disabled={busy} value={value} onChange={e => { setter(e.target.value); setResults([]); setRequest(null); }}><option value="">—</option>{items.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</Select></label><label className="compare-upload">{x.load}<Input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f, side); }} /></label></div>)}</div>
    {cancelled && <p role="status">{t.workflow.cancelled}</p>}{error && <p role="alert">{error}</p>}{!a || !b ? <p>{x.choose}</p> : busy ? <p role="status">{x.loading}</p> : current && <>
      <p>{t.workflow.reportFilename} · {formatBytes(reportBytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p>
      <div className="compare-controls"><Button onClick={() => setMode('text')} aria-pressed={mode === 'text'}>{x.text}</Button><Button onClick={() => setMode('visual')} aria-pressed={mode === 'visual'}>{x.visual}</Button><span className="grow" /><Button disabled={!differences.some(i => i < page)} onClick={() => setPage(differences.filter(i => i < page).at(-1)!)}>{x.previous}</Button><Button disabled={page === 0} onClick={() => setPage(page - 1)}>{x.previousPage}</Button><span>{x.page(page + 1, results.length)}</span><Button disabled={page === results.length - 1} onClick={() => setPage(page + 1)}>{x.nextPage}</Button><Button disabled={!differences.some(i => i > page)} onClick={() => setPage(differences.find(i => i > page)!)}>{x.next}</Button></div>
      {!differences.length && <p>{x.none}</p>}{current.missing && <p>{x.missing}</p>}
      {mode === 'text' ? <p className="compare-text">{current.diff.map((part, i) => <span key={i} className={'diff-' + part.kind}>{part.text} </span>)}{!changed(current) && <span>{x.same}</span>}</p> : <img className="compare-image" src={current.image} alt={x.visual} />}
    </>}
  </WorkflowShell>;
}
