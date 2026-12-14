import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { extractDocumentText } from '../lib/extractDocumentText';
import { downloadBytes } from '../lib/download';
import { detectTranslationLanguage, textParagraphs, translationFilename, translationFragments } from '../lib/translationDocument';
import { downloadPack, packInstalled, type Direction } from '../lib/translationPacks';
import type { Doc, Sources } from '../lib/types';
import type { Signature } from '../lib/signatures';
import { Button, Select } from './DesignSystem';
import { WorkflowShell } from './WorkflowShell';

export function TranslationDialog({ doc, sources, sigs, onClose }: { doc: Doc; sources: Sources; sigs: Signature[]; onClose: () => void }) {
  const { t, lang } = useI18n(); const x = t.translateDocument;
  const [source, setSource] = useState<'auto' | 'pt' | 'en'>('auto'); const [target, setTarget] = useState<'pt' | 'en'>(lang === 'en' ? 'pt' : 'en');
  const [detected, setDetected] = useState<'pt' | 'en' | null>(null); const [pages, setPages] = useState<string[][] | null>(null); const [result, setResult] = useState<string[][] | null>(null);
  const [missing, setMissing] = useState<Direction | null>(null); const [busy, setBusy] = useState(false); const [cancelled, setCancelled] = useState(false); const [progress, setProgress] = useState(''); const [error, setError] = useState(''); const [format, setFormat] = useState<'txt' | 'md' | 'docx'>('docx');
  const controller = useRef<AbortController | null>(null); useEffect(() => () => controller.current?.abort(), []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; controller.current?.abort(); onClose(); };
  const run = async (download = false) => {
    const abort = new AbortController(); controller.current = abort; setBusy(true); setCancelled(false); setError(''); setProgress('');
    try {
      let input = pages;
      if (!input) { const extracted = await extractDocumentText(doc, sources, sigs, doc.pages.map((_, i) => i), source === 'auto' ? 'both' : source, abort, (n, total) => setProgress(t.textConversion.progress(n, total))); input = extracted.map(textParagraphs); setPages(input); }
      abort.signal.throwIfAborted();
      const text = input.flat().join(' '); if (!text.trim()) throw new AppError(t => t.translateDocument.empty);
      const from = source === 'auto' ? detectTranslationLanguage(text) : source; setDetected(from);
      if (from === target) throw new AppError(t => t.translateDocument.same);
      const direction: Direction = from === 'en' ? 'enpt' : 'pten';
      if (!await packInstalled(direction)) {
        setMissing(direction);
        if (!download) return;
        await downloadPack(direction, abort.signal, fraction => setProgress(`${Math.round(fraction * 100)}%`));
      }
      setMissing(null); const translate = (await import('../lib/translator')).translateParagraphs; const output: string[][] = [];
      for (const [i, page] of input.entries()) { abort.signal.throwIfAborted(); setProgress(x.progress(i + 1, input.length)); output.push(page.length ? await translate(direction, page, { signal: abort.signal }) : []); }
      abort.signal.throwIfAborted(); setResult(output); setProgress('');
    } catch (e) { if (!abort.signal.aborted) setError(errorText(e instanceof AppError ? e : new AppError(t => t.translateDocument.failed), t)); }
    finally { setBusy(false); if (abort.signal.aborted) { setCancelled(true); setProgress(''); setMissing(null); setPages(null); setDetected(null); setResult(null); } }
  };
  const output = result?.map(p => p.join('\n\n')).join('\n\f\n') ?? '';
  const copy = async () => { try { await navigator.clipboard.writeText(output); setProgress(t.textConversion.copied); } catch { setError(errorText(new AppError(t => t.textConversion.copyFailed), t)); } };
  const save = async () => { try { const bytes = format === 'docx' ? await (await import('../lib/docxConversion')).createDocx(translationFragments(result!)) : new TextEncoder().encode(format === 'md' ? result!.map(p => p.join('\n\n')).join('\n\n---\n\n') : output); const first = doc.pages.find(p => p.src !== null); const name = first?.src ? sources.get(first.src)?.name ?? '' : ''; downloadBytes(bytes, translationFilename(doc, name, x.neutral, target, format), format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8'); } catch { setError(errorText(new AppError(t => t.translateDocument.failed), t)); } };
  const reset = () => { setResult(null); setMissing(null); setDetected(null); setPages(null); setError(''); setProgress(''); setCancelled(false); };
  return <WorkflowShell wide title={x.title} state={busy ? 'processing' : cancelled ? 'cancelled' : result ? 'completed' : error ? 'failed' : 'idle'} onClose={close} footer={<><Button onClick={busy ? () => controller.current?.abort() : close}>{busy ? t.common.cancel : t.common.close}</Button>{result ? <><Button onClick={reset}>{t.workflow.another}</Button><Button onClick={() => void copy()}>{t.textConversion.copy}</Button><Button className="primary" onClick={() => void save()}>{x.export}</Button></> : <Button className="primary" disabled={busy} onClick={() => void run(!!missing)}>{missing ? t.translation.download : x.start}</Button>}</>}>
    <p>{x.description}</p><p className="notice" role="note">{x.warning}</p>
    {!result && <><label>{x.source} <Select disabled={busy} value={source} onChange={e => { setSource(e.target.value as typeof source); setMissing(null); setPages(null); setDetected(null); }}><option value="auto">{x.auto}</option><option value="pt">{x.portuguese}</option><option value="en">{x.english}</option></Select></label>{' '}<label>{x.target} <Select disabled={busy} value={target} onChange={e => { setTarget(e.target.value as typeof target); setMissing(null); }}><option value="pt">{x.portuguese}</option><option value="en">{x.english}</option></Select></label></>}
    {detected && source === 'auto' && <p>{x.detected(detected === 'pt' ? x.portuguese : x.english)}</p>}{missing && <p>{x.missing} {missing === 'enpt' ? t.translation.enpt : t.translation.pten}</p>}
    {result && <><label>{x.format} <Select value={format} onChange={e => setFormat(e.target.value as typeof format)}><option value="txt">TXT</option><option value="md">Markdown</option><option value="docx">DOCX</option></Select></label><div className="translation-results">{result.map((page, i) => page.map((paragraph, j) => <div className="translation-pair" key={`${i}-${j}`}><div><strong>{x.original}</strong><p>{pages?.[i][j]}</p></div><div><strong>{x.translated}</strong><p>{paragraph}</p></div></div>))}</div></>}
    <p role="status">{cancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
  </WorkflowShell>;
}
