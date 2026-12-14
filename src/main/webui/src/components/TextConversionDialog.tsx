import { Button, Input, Select, Textarea } from './DesignSystem';
import { extractDocumentText } from '../lib/extractDocumentText';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { downloadBytes } from '../lib/download';
import { AppError, errorText } from '../lib/errors';
import { parseRanges } from '../lib/ranges';
import type { Signature } from '../lib/signatures';
import { formatTextDocument, type TextFragment } from '../lib/textConversion';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { formatBytes } from '../lib/compress';

export function TextConversionDialog({ doc, sources, sigs, onClose }: { doc: Doc; sources: Sources; sigs: Signature[]; onClose: () => void }) {
  const { t, lang } = useI18n(); const x = t.textConversion;
  const [range, setRange] = useState(''); const [format, setFormat] = useState<'txt' | 'md' | 'docx'>('txt');
  const [result, setResult] = useState<TextFragment[][] | null>(null); const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(''); const [error, setError] = useState('');
  const [file, setFile] = useState<{ bytes: Uint8Array; name: string; mime: string } | null>(null);
  const [wasCancelled, setWasCancelled] = useState(false); const controller = useRef<AbortController | null>(null);
  const cancelled = useRef(false);
  const cancel = () => { cancelled.current = true; controller.current?.abort(); };
  useEffect(() => () => { cancelled.current = true; controller.current?.abort(); }, []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onClose(); };
  const run = async () => {
    cancelled.current = false; const abort = new AbortController(); controller.current = abort; setWasCancelled(false); setBusy(true); setError(''); setResult(null); setFile(null); setProgress('');
    try {
      const indices = range.trim() ? [...new Set(parseRanges(range, doc.pages.length).flat())].sort((a,b) => a-b) : doc.pages.map((_,i) => i);
      const output = await extractDocumentText(doc, sources, sigs, indices, lang, abort, (n, total) => setProgress(x.progress(n, total)));
      abort.signal.throwIfAborted();
      const text = formatTextDocument(output, format === 'md');
      const images = format === 'docx' ? await (await import('../lib/docxImages')).docxPageImages(doc, sources, indices, abort.signal) : [];
      const bytes = format === 'docx' ? await (await import('../lib/docxConversion')).createDocx(output, images, abort.signal) : new TextEncoder().encode(text);
      abort.signal.throwIfAborted();
      setResult(output); setFile({ bytes, name: `document.${format}`, mime: format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' }); setProgress('');
    } catch (e) { if (!cancelled.current) setError(errorText(e instanceof AppError ? e : new AppError(t => t.textConversion.failed), t)); }
    finally { setBusy(false); if (cancelled.current) setWasCancelled(true); }
  };
  const text = result ? formatTextDocument(result, format === 'md') : '';
  const copy = async () => { try { await navigator.clipboard.writeText(text); setProgress(x.copied); } catch { setError(errorText(new AppError(t => t.textConversion.copyFailed), t)); } };
  if (file) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<><Button onClick={() => { setFile(null); setResult(null); }}>{t.workflow.another}</Button><Button onClick={() => void copy()}>{x.copy}</Button><Button className="primary" onClick={() => downloadBytes(file.bytes, file.name, file.mime)}>{t.workflow.download}</Button></>}>
    <p>{file.name} · {formatBytes(file.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p><p role="status">{progress}</p>{error && <p role="alert">{error}</p>}<label>{x.preview}<Textarea readOnly value={text} rows={14} style={{ width: '100%' }} /></label>
  </WorkflowShell>;
  return <WorkflowShell title={x.title} state={busy ? 'processing' : wasCancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} footer={<><Button onClick={busy ? cancel : close}>{t.common.cancel}</Button><Button className="primary" onClick={() => void run()} disabled={busy}>{x.start}</Button></>}>
    <p>{x.description}</p><label>{x.range} <Input value={range} disabled={busy} placeholder={t.split.rangesPlaceholder} onChange={e => setRange(e.target.value)} /></label>{' '}
    <label>{x.format} <Select disabled={busy} value={format} onChange={e => setFormat(e.target.value as 'txt' | 'md' | 'docx')}><option value="txt">TXT</option><option value="md">Markdown</option><option value="docx">{t.docxConversion.option}</option></Select></label>
    {format === 'docx' && <p className="notice" role="note">{t.docxConversion.warning}</p>}<p role="status">{wasCancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
  </WorkflowShell>;
}
