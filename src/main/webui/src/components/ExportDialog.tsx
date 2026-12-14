import { ChoiceRow } from './DesignSystem';
import { exportNameForPolicy, exportNameKey, exportScope } from '../lib/exportState';
import { Button, Select, Input } from './DesignSystem';
import { finalizeExportMetadata } from '../lib/exportMetadata';
import { defaultProtection, protectPdf, validateProtection } from '../lib/encryption';
import { ProtectionFields } from './ProtectionFields';
import { isSignature } from '../lib/marks';
import type { Placement } from '../lib/types';
import { useEffect, useRef, useState } from 'react';
import type { ToastFn } from '../App';
import { useI18n } from '../i18n';
import { errorText } from '../lib/errors';
import { decoActive } from '../lib/decorations';
import { hasRedaction, exportRasterPageIds, redactedPageIds, REDACT_DEFAULT_DPI } from '../lib/redact';
import { docHasForms } from '../lib/forms';
import { imposePdf, type Imposition } from '../lib/imposition';
import { buildPdf } from '../lib/build';
import { compressPdf, formatBytes, type CompressLevel } from '../lib/compress';
import { prepareSend } from '../lib/prepareSendBrowser';
import { AppError } from '../lib/errors';
import { downloadBytes } from '../lib/download';
import type { Signature } from '../lib/signatures';
import type { FormWarning } from '../lib/forms';
import type { Doc, Sources } from '../lib/types';
import { ShieldCheck } from 'lucide-react';
import { WorkflowShell } from './WorkflowShell';

interface Props {
  doc: Doc; sources: Sources; sigs: Signature[]; selection: Set<string>; defaultName: string;
  onClose: () => void; onExported: () => void; toast: ToastFn;
  /** aberto pelo botão "Comprimir": a compressão já vem escolhida */
  initialCompress?: boolean; open: boolean;
  /** troca para a janela de exportação como imagens */
  onImages?: () => void;
}

function countMarks(ps: Placement[]): [number, number] {
  const sigs = ps.filter(isSignature).length;
  return [sigs, ps.length - sigs];
}

export function ExportDialog({ doc, sources, sigs, selection, defaultName, onClose, onExported, toast, initialCompress, onImages, open }: Props) {
  const { t, lang } = useI18n();
  const x = t.export;
  const [protection, setProtection] = useState(defaultProtection);
  const [name, setName] = useState(defaultName);
  const documentKey = exportNameKey(doc.pages, hasRedaction(doc));
  const namedDocument = useRef('');
  useEffect(() => { if (open && documentKey && namedDocument.current !== documentKey) { const previousKey = namedDocument.current; namedDocument.current = documentKey; setName(current => exportNameForPolicy(current, defaultName, previousKey, documentKey)); } }, [open, documentKey, defaultName]);
  const [scope, setScope] = useState<'all' | 'selection'>('all');
  const [mode, setMode] = useState<'vector' | 'scan'>('vector');
  const [imposition, setImposition] = useState<'off' | Imposition>('off');
  const [borders, setBorders] = useState(false);
  const [dpi, setDpi] = useState(200);
  const [gray, setGray] = useState(false);
  const [intensity, setIntensity] = useState(50);
  const [redactDpi, setRedactDpi] = useState(REDACT_DEFAULT_DPI);
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; controller.current?.abort(); onClose(); };
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; message: string; protected: boolean } | null>(null);
  useEffect(() => { if (!open) setResult(null); }, [open]);
  const [compress, setCompress] = useState(!!initialCompress);
  useEffect(() => { if (open && initialCompress) setCompress(true); }, [open, initialCompress]);
  const [level, setLevel] = useState<CompressLevel>('balanced');
  const [maxSize, setMaxSize] = useState('off');
  const [customSize, setCustomSize] = useState('5');
  const [allowRaster, setAllowRaster] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const validScope = exportScope(scope, doc.pages, selection);
  useEffect(() => { if (scope !== validScope) setScope(validScope); }, [scope, validScope]);
  const deco = decoActive(doc.decorations);
  const outPages = validScope === 'selection' ? doc.pages.filter((p) => selection.has(p.id)) : doc.pages;
  const redactedCount = redactedPageIds(doc, outPages).size;
  const rasterCount = exportRasterPageIds(doc, outPages, sources).size;
  const hasRedact = redactedCount > 0 || rasterCount > 0;
  const hasEncrypted = outPages.some((p) => p.src !== null && sources.get(p.src)?.encrypted);
  const selCount = doc.pages.filter((p) => selection.has(p.id)).length;

  const run = async () => {
    const task = new AbortController(); controller.current = task; const { signal } = task;
    setBusy(true); setCancelled(false);
    setError('');
    try {
      if (!doc.pages.length) throw new AppError(t => t.errors.noPages);
      validateProtection(protection);
      const mb = Number(maxSize === 'custom' ? customSize : maxSize);
      if (maxSize !== 'off' && (!Number.isFinite(mb) || mb <= 0 || mb * 1024 * 1024 < 1)) throw new AppError((t) => t.export.invalidTarget);
      const target = Math.floor(mb * 1024 * 1024);
      const ids = validScope === 'selection' ? doc.pages.filter((p) => selection.has(p.id)).map((p) => p.id) : null;
      if (!doc.flattenNewFields && (doc.newFields ?? []).some(f => f.widgets.some(w => !ids || ids.includes(w.pageId))) && (imposition !== 'off' || maxSize !== 'off')) throw new AppError(t => t.createForms.incompatible);
      if (doc.outline?.length && (imposition !== 'off' || maxSize !== 'off')) throw new AppError(t => t.outline.incompatible);
      setStage(x.building);
      const warnings: FormWarning[] = [];
      let bytes = await buildPdf(doc, ids, sources, { mode, scan: { dpi, gray, intensity }, redactDpi, sigs, warnings, lang, signal });
      signal.throwIfAborted();
      if (imposition !== 'off') bytes = await imposePdf(bytes, imposition, borders, signal);
      const fmt = (n: number) => formatBytes(n, lang === 'pt' ? 'pt-PT' : 'en');
      let message = x.done;
      if (maxSize !== 'off') {
        bytes = await prepareSend(bytes, target, allowRaster, (step, done, total) => setStage(step.kind === 'compress' ? x.preparingCompress(done, total) : x.preparingRaster(done, total)), signal);
        message = bytes.length <= target ? x.targetMet(fmt(bytes.length), fmt(target)) : x.targetMissed(fmt(bytes.length), fmt(target));
      } else if (compress && mode === 'vector') {
        const r = await compressPdf(bytes, level, undefined, (d, n) => n && setStage(x.compressing(d, n)), signal);
        bytes = r.bytes;
        message = r.keptOriginal
          ? x.notSmaller(fmt(r.originalSize))
          : x.compressed(fmt(r.originalSize), fmt(r.resultSize), Math.round((1 - r.resultSize / r.originalSize) * 100));
      }
      signal.throwIfAborted();
      bytes = await finalizeExportMetadata(bytes, doc, outPages, sources);
      bytes = await protectPdf(bytes, protection);
      signal.throwIfAborted();
      if (maxSize !== 'off') message = bytes.length <= target ? x.targetMet(fmt(bytes.length), fmt(target)) : x.targetMissed(fmt(bytes.length), fmt(target));
      if (warnings.length) message += ' ' + x.formWarnings(warnings.length);
      setResult({ bytes, name: /\.pdf$/i.test(name) ? name : name + '.pdf', message, protected: protection.enabled });
    } catch (e) {
      if (signal.aborted) { setCancelled(true); return; }
      const message = x.error(errorText(e, t));
      setError(message);
      toast(message);
    } finally {
      setBusy(false);
      setStage(null);
    }
  };

  if (!open) return null;
  if (result) return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<>
    <Button onClick={() => setResult(null)}>{t.workflow.another}</Button>
    <Button className="primary" onClick={() => { downloadBytes(result.bytes, result.name); toast(result.message); onExported(); }}>{t.workflow.download}</Button>
  </>}>
    <p>{t.protection.title}: {result.protected ? t.storage.yes : t.storage.no}</p><p>{result.name} · {formatBytes(result.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p>
    <p role="status">{result.message}</p><p>{t.workflow.nextAction}</p>
  </WorkflowShell>;

  return (
    <WorkflowShell state={busy ? 'processing' : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} title={x.title} onClose={close}
      footer={<>
        <span className="muted small grow">{[x.summary(validScope === 'selection' ? selCount : doc.pages.length, ...countMarks(doc.placements.filter((p) => validScope === 'all' || selection.has(p.pageId)))),
          hasRedact ? x.redactSummary(rasterCount) : '', deco.numbers ? x.decoNumbers : '', deco.watermark ? x.decoWatermark : ''].filter(Boolean).join(' · ')}</span>
        <Button onClick={busy ? () => controller.current?.abort() : onClose}>{t.common.cancel}</Button>
        <Button className="primary" onClick={run} disabled={busy}>{busy ? <><span className="spinner" />{stage ?? x.exporting}</> : t.common.export}</Button>
      </>}>
      {cancelled && <p role="status">{t.workflow.cancelled}</p>}
      {error && <p role="alert">{error}</p>}
      <p className="export-private"><ShieldCheck size={15} /> {t.privacy.exportNote}</p>
      {onImages && <Button type="button" className="link" onClick={onImages} disabled={busy}>{x.asImages}</Button>}
      <fieldset disabled={busy}>
      <label>{x.filename}<Input type="text" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <fieldset>
        <legend>{x.pages}</legend>
        <ChoiceRow type="radio" checked={validScope === 'all'} onChange={() => setScope('all')}>{x.all(doc.pages.length)}</ChoiceRow>
        <ChoiceRow type="radio" disabled={!selCount} checked={validScope === 'selection'} onChange={() => setScope('selection')}>{x.selection(selCount)}</ChoiceRow>
      </fieldset>
      <ProtectionFields value={protection} onChange={setProtection} />
      {hasEncrypted && <p className="notice" role="note">{t.password.exportNote}</p>}
      {docHasForms(doc, sources) && <p className="muted small form-note">{x.formNote}</p>}
      {hasRedact && (
        <div className="box-note redact">
          <p className="notice" role="note">{x.redactNote(rasterCount)} {x.redactMeta}</p>
          {mode === 'vector' && (
            <label>{x.redactDpi}
              <Select value={redactDpi} onChange={(e) => setRedactDpi(Number(e.target.value))}>
                <option value={150}>{x.dpi150}</option>
                <option value={200}>{x.dpi200}</option>
                <option value={300}>{x.dpi300}</option>
              </Select>
            </label>
          )}
        </div>
      )}
      <fieldset>
        <legend>{x.format}</legend>
        <ChoiceRow type="radio" checked={mode === 'vector'} onChange={() => setMode('vector')}><span>{x.normal}<br /><span className="muted small">{x.normalHint}</span></span></ChoiceRow>
        <ChoiceRow type="radio" checked={mode === 'scan'} onChange={() => setMode('scan')}><span>{x.scan}<br /><span className="muted small">{x.scanHint}</span></span></ChoiceRow>
      </fieldset>
      <fieldset>
        <legend>{x.imposition}</legend>
        <label><Select aria-label={x.imposition} value={imposition} onChange={e => setImposition(e.target.value as 'off' | Imposition)}>
          <option value="off">{x.impositionOff}</option><option value="2">2</option><option value="4">4</option><option value="booklet">{x.booklet}</option>
        </Select></label>
        {imposition !== 'off' && <><p className="muted small">{x.impositionHint}</p><ChoiceRow type="checkbox" checked={borders} onChange={e => setBorders(e.target.checked)}>{x.borders}</ChoiceRow></>}
      </fieldset>
      <fieldset>
        <legend>{x.prepareSend}</legend>
        <label>{x.maxSize}<Select value={maxSize} onChange={(e) => setMaxSize(e.target.value)}>
          <option value="off">{x.noLimit}</option>
          {[1, 2, 5, 10].map((n) => <option key={n} value={n}>{n} MB</option>)}
          <option value="custom">{x.customSize}</option>
        </Select></label>
        {maxSize === 'custom' && <label>{x.customSizeMb}<Input type="number" min="0.001" step="any" value={customSize} onChange={(e) => setCustomSize(e.target.value)} /></label>}
        {maxSize !== 'off' && <ChoiceRow type="checkbox" checked={allowRaster} onChange={(e) => setAllowRaster(e.target.checked)}><span>{x.allowRaster}<br /><span className="muted small">{x.rasterHint}</span></span></ChoiceRow>}
      </fieldset>
      {mode === 'vector' && maxSize === 'off' && (
        <fieldset className={compress ? 'highlight' : ''}>
          <legend>{x.compressLevel}</legend>
          <ChoiceRow type="checkbox" checked={compress} onChange={(e) => setCompress(e.target.checked)}><span>{x.compress}<br /><span className="muted small">{x.compressHint}</span></span></ChoiceRow>
          {compress && (
            <div className="indent">
              <Select value={level} onChange={(e) => setLevel(e.target.value as CompressLevel)} aria-label={x.compressLevel}>
                <option value="light">{x.levelLight}</option>
                <option value="balanced">{x.levelBalanced}</option>
                <option value="strong">{x.levelStrong}</option>
              </Select>
              <p className="muted small">{x.scanTip}</p>
            </div>
          )}
        </fieldset>
      )}
      {mode === 'scan' && (
        <fieldset>
          <legend>{x.scanSection}</legend>
          <label>{x.resolution}
            <Select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
              <option value={150}>{x.dpi150}</option>
              <option value={200}>{x.dpi200}</option>
              <option value={300}>{x.dpi300}</option>
            </Select>
          </label>
          <ChoiceRow type="checkbox" checked={gray} onChange={(e) => setGray(e.target.checked)}>{x.gray}</ChoiceRow>
          <label><span className="lbl">{x.effect} <output>{intensity}%</output></span>
            <Input type="range" min={0} max={100} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} />
          </label>
        </fieldset>
      )}
      </fieldset>
    </WorkflowShell>
  );
}
