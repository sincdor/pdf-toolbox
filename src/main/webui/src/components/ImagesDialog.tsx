import { ChoiceRow, Button, Input, Select } from './DesignSystem';
import { Image as ImageIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ToastFn } from '../App';
import { useI18n } from '../i18n';
import { createRasterizer } from '../lib/raster';
import { downloadBytes, zipFiles } from '../lib/download';
import { errorText } from '../lib/errors';
import { a4PixelSize, exportImages, IMAGE_DPIS, imageBaseName, type ImageFormat } from '../lib/images';
import { pageGeom } from '../lib/geometry';
import { pageUserUnit, rasterPageSize } from '../lib/redact';
import type { Signature } from '../lib/signatures';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { formatBytes } from '../lib/compress';

interface Props {
  doc: Doc; sources: Sources; sigs: Signature[]; selection: Set<string>; baseName: string;
  onClose: () => void; toast: ToastFn;
}

export function ImagesDialog({ doc, sources, sigs, selection, baseName, onClose, toast }: Props) {
  const { t, lang } = useI18n();
  const x = t.images;
  const selCount = doc.pages.filter((p) => selection.has(p.id)).length;
  const [scope, setScope] = useState<'all' | 'selection'>(selCount ? 'selection' : 'all');
  const [format, setFormat] = useState<ImageFormat>('png');
  const [quality, setQuality] = useState(85);
  const [dpi, setDpi] = useState<number>(150);
  const [marks, setMarks] = useState(true);
  const [base, setBase] = useState(() => imageBaseName(doc, baseName, t.export.neutralName));
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const busy = progress !== null;
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; mime: string; message: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; controller.current?.abort(); onClose(); };
  const pages = scope === 'selection' ? doc.pages.filter((p) => selection.has(p.id)) : doc.pages;
  const [w, h] = a4PixelSize(dpi);
  const hasRedact = doc.placements.some((p) => p.kind === 'redact');

  const run = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setCancelled(false); setError(''); setProgress([0, pages.length]);
    try {
      const fileBase = imageBaseName(doc, base, t.export.neutralName);
      const res = await exportImages({
        signal: abort.signal, doc, pages, format, dpi, includeMarks: marks, base: fileBase, zipSuffix: x.zipSuffix,
        pageSize: (p) => { const g = pageGeom(p, sources); return rasterPageSize(g.width, g.height, pageUserUnit(p, sources)); },
        createRaster: (d, ps, warnings) => createRasterizer(d, ps, sources, { sigs, lang, dpi, quality: quality / 100, format, warnings, signal: abort.signal }),
        onProgress: (d, n) => setProgress([d, n]),
      });
      abort.signal.throwIfAborted();
      const bytes = res.zip ? zipFiles(res.files) : res.files[0].bytes;
      const mime = res.zip ? 'application/zip' : format === 'png' ? 'image/png' : 'image/jpeg';
      const message = [x.exported(res.files.length), res.clamped ? x.clamped(res.clamped) : '',
        res.warnings.length ? t.export.formWarnings(res.warnings.length) : ''].filter(Boolean).join(' ');
      abort.signal.throwIfAborted();
      setResult({ bytes, name: res.downloadName, mime, message });
    } catch (e) {
      if (abort.signal.aborted) { setCancelled(true); return; }

      const message = x.error(errorText(e, t)); setError(message); toast(message);
    } finally {
      setProgress(null);
    }
  };

  if (result) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<><Button onClick={() => setResult(null)}>{t.workflow.another}</Button><Button className="primary" onClick={() => { downloadBytes(result.bytes, result.name, result.mime); toast(result.message); }}>{t.workflow.download}</Button></>}><p>{result.name} · {formatBytes(result.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{result.message}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return (
    <WorkflowShell state={busy ? 'processing' : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} title={x.title} onClose={close}
      footer={<>
        <span className="muted small grow">{x.estimate(w, h)}</span>
        <Button onClick={busy ? () => controller.current?.abort() : close}>{t.common.cancel}</Button>
        <Button className="primary" onClick={run} disabled={busy || !pages.length}>
          {busy ? <><span className="spinner" />{x.progress(progress![0], progress![1])}</> : <><ImageIcon size={16} /> {t.common.export}</>}
        </Button>
      </>}>
      {cancelled && <p role="status">{t.workflow.cancelled}</p>}{error && <p role="alert">{error}</p>}
      <p className="muted small">{x.intro}</p>
      <label>{x.filename}<Input type="text" value={base} onChange={(e) => setBase(e.target.value)} disabled={busy} /></label>
      <fieldset>
        <legend>{x.pages}</legend>
        <ChoiceRow type="radio" checked={scope === 'all'} onChange={() => setScope('all')} disabled={busy}>{x.all(doc.pages.length)}</ChoiceRow>
        <ChoiceRow type="radio" disabled={!selCount || busy} checked={scope === 'selection'} onChange={() => setScope('selection')}>{x.selection(selCount)}</ChoiceRow>
      </fieldset>
      <fieldset>
        <legend>{x.format}</legend>
        <ChoiceRow type="radio" checked={format === 'png'} onChange={() => setFormat('png')} disabled={busy}>{x.png}</ChoiceRow>
        <ChoiceRow type="radio" checked={format === 'jpg'} onChange={() => setFormat('jpg')} disabled={busy}>{x.jpg}</ChoiceRow>
        {format === 'jpg' && (
          <label><span className="lbl">{x.quality} <output>{quality}%</output></span>
            <Input type="range" min={50} max={95} value={quality} onChange={(e) => setQuality(Number(e.target.value))} disabled={busy} />
          </label>
        )}
      </fieldset>
      <label>{x.resolution}
        <Select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} disabled={busy}>
          {IMAGE_DPIS.map((d) => <option key={d} value={d}>{d === 72 ? x.dpi72 : d === 150 ? x.dpi150 : x.dpi300}</option>)}
        </Select>
      </label>
      <ChoiceRow type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} disabled={busy}><span>{x.marks}<br /><span className="muted small">{x.marksHint}</span></span></ChoiceRow>
      {hasRedact && <p className="notice" role="note">{x.redactNote}</p>}
    </WorkflowShell>
  );
}
