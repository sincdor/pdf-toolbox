import { ChoiceRow, Button, Input } from './DesignSystem';
import { defaultProtection, protectPdf, validateProtection } from '../lib/encryption';
import { ProtectionFields } from './ProtectionFields';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToastFn } from '../App';
import { useI18n } from '../i18n';
import { errorText } from '../lib/errors';
import { formatBytes } from '../lib/compress';
import { buildPdf } from '../lib/build';
import { downloadBytes, zipFiles } from '../lib/download';
import { chunk, groupLabel, parseRanges } from '../lib/ranges';
import type { Signature } from '../lib/signatures';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { hasRedaction } from '../lib/redact';

type Mode = 'selection' | 'ranges' | 'every' | 'each';

interface Props {
  doc: Doc; sources: Sources; sigs: Signature[]; selection: Set<string>; baseName: string;
  onClose: () => void; toast: ToastFn; open: boolean;
}

export function SplitDialog({ doc, sources, sigs, selection, baseName, onClose, toast, open }: Props) {
  const { t, lang } = useI18n();
  const x = t.split;
  const n = doc.pages.length;
  const selIdx = doc.pages.map((p, i) => (selection.has(p.id) ? i : -1)).filter((i) => i >= 0);
  const [protection, setProtection] = useState(defaultProtection);
  const [mode, setMode] = useState<Mode>(selIdx.length ? 'selection' : 'ranges');
  const opened = useRef(false);
  useEffect(() => {
    if (open && !opened.current) { setMode(selIdx.length ? 'selection' : 'ranges'); opened.current = true; }
  }, [open, selIdx.length]);
  const [ranges, setRanges] = useState('');
  const [joinRanges, setJoinRanges] = useState(false);
  const [every, setEvery] = useState(2);
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; controller.current?.abort(); onClose(); };
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; mime: string; count: number; protected: boolean } | null>(null);
  useEffect(() => { if (!open) setResult(null); }, [open]);
  const [base, setBase] = useState(baseName);
  const redacted = hasRedaction(doc);
  useEffect(() => { setBase(baseName); }, [baseName, redacted]);
  const fileBase = (redacted ? baseName : base).trim().replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '_') || baseName;

  const plan = useMemo((): { groups: number[][]; error?: string } => {
    try {
      switch (mode) {
        case 'selection': return { groups: selIdx.length ? [selIdx] : [], error: selIdx.length ? undefined : x.noSelection };
        case 'ranges': {
          if (!ranges.trim()) return { groups: [] };
          const g = parseRanges(ranges, n);
          return { groups: joinRanges ? [g.flat()] : g };
        }
        case 'every': return { groups: chunk(n, every) };
        case 'each': return { groups: chunk(n, 1) };
      }
    } catch (e) {
      return { groups: [], error: errorText(e, t) };
    }
  }, [mode, ranges, joinRanges, every, n, selIdx.join(','), t]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    const task = new AbortController(); controller.current = task;
    setBusy(true); setCancelled(false); setProgress(0); setError('');
    try {
      validateProtection(protection);
      const files = [];
      for (const g of plan.groups) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        task.signal.throwIfAborted();
        const bytes = await buildPdf(doc, g.map((i) => doc.pages[i].id), sources, { mode: 'vector', sigs, lang, signal: task.signal });
        files.push({ name: `${fileBase}_${groupLabel(g)}.pdf`, bytes: await protectPdf(bytes, protection) });
        task.signal.throwIfAborted();
        setProgress(files.length);
      }
      task.signal.throwIfAborted();
      setResult(files.length === 1 ? { ...files[0], mime: 'application/pdf', count: 1, protected: protection.enabled } : { bytes: zipFiles(files), name: `${fileBase}_${x.zipSuffix}.zip`, mime: 'application/zip', count: files.length, protected: protection.enabled });
    } catch (e) {
      if (task.signal.aborted) setCancelled(true); else setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  if (result) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<>
    <Button onClick={() => setResult(null)}>{t.workflow.another}</Button>
    <Button className="primary" onClick={() => { downloadBytes(result.bytes, result.name, result.mime); toast(x.exported(result.count)); }}>{t.workflow.download}</Button>
  </>}><p>{t.protection.title}: {result.protected ? t.storage.yes : t.storage.no}</p><p>{result.name} · {formatBytes(result.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  const count = plan.groups.length;
  return (
    <WorkflowShell state={busy ? 'processing' : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} title={x.title} onClose={close}
      footer={<>
        <span className="muted grow">{plan.error ?? (count ? x.willCreate(count) : '')}</span>
        <Button onClick={busy ? () => controller.current?.abort() : onClose}>{t.common.cancel}</Button>
        <Button className="primary" onClick={run} disabled={busy || !count || !!plan.error}>{busy ? x.generating : t.common.export}</Button>
      </>}>
      {cancelled && <p role="status">{t.workflow.cancelled}</p>}
      {error && <p role="alert">{error}</p>}
      {busy && <progress value={progress} max={count} aria-label={x.generating} />}
      {doc.pages.some((p) => p.src !== null && sources.get(p.src)?.encrypted) && <p className="notice" role="note">{t.password.exportNote}</p>}
      <fieldset disabled={busy}>
      <ProtectionFields value={protection} onChange={setProtection} />
      <label>{x.baseName}<Input type="text" value={base} onChange={(e) => setBase(e.target.value)} /></label>
      <ChoiceRow type="radio" checked={mode === 'selection'} onChange={() => setMode('selection')} disabled={!selIdx.length}><span>{x.selection(selIdx.length)}</span></ChoiceRow>
      <ChoiceRow type="radio" checked={mode === 'ranges'} onChange={() => setMode('ranges')}><span>{x.ranges}</span></ChoiceRow>
      {mode === 'ranges' && (
        <div className="indent">
          <Input type="text" autoFocus placeholder={x.rangesPlaceholder} value={ranges} onChange={(e) => setRanges(e.target.value)} />
          <p className="muted small">{x.rangesHint(n)}</p>
          <ChoiceRow type="checkbox" checked={joinRanges} onChange={(e) => setJoinRanges(e.target.checked)}>{x.join}</ChoiceRow>
        </div>
      )}
      <ChoiceRow type="radio" checked={mode === 'every'} onChange={() => setMode('every')}><span>{x.every1} <Input type="number" className="num-input" min={1} max={n} value={every} onChange={(e) => { setEvery(Math.max(1, Number(e.target.value) || 1)); setMode('every'); }} /> {x.every2}</span></ChoiceRow>
      <ChoiceRow type="radio" checked={mode === 'each'} onChange={() => setMode('each')}><span>{x.each}</span></ChoiceRow>
      </fieldset>
    </WorkflowShell>
  );
}
