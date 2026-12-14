import { useHeifImport } from './useHeifImport';
import { isHeifFile } from '../lib/heif';
import { Button, Input, Select, Checkbox } from './DesignSystem';
import { forEachCooperative } from '../lib/cooperative';
import { abortable } from '../lib/abortable';
import { formatBytes } from '../lib/compress';
import { boundedScale } from '../lib/render';
import { useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { useI18n } from '../i18n';
import { downloadBytes, zipFilesCooperative } from '../lib/download';
import { AppError, errorText } from '../lib/errors';
import { isSafeInput } from '../lib/compareSafety';
import { openPdfWithPassword } from '../lib/pdfPassword';
import { detectQrPayloads, qrDecodingAvailable } from '../lib/qrDetect';
import { PasswordDialog } from './PasswordDialog';
import { isImageFile, isPdfFile, loadSourceFromFile } from '../lib/sources';
import { startOcrWorker } from '../lib/ocrWorker';
import { needsRenameOcr } from '../lib/smartRename';
import { extractReceiptFields, findAtQrInText, mergeQrFields, parseAtQr, mergeReceiptPdfs, replaceReceiptFirstPage, receiptCsvCooperative, sortReceipts, type ReceiptField, type ReceiptFields } from '../lib/receipts';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { PhotoScanDialog } from './PhotoScanDialog';

type Row = { name: string; image: boolean; locked: boolean; bytes: Uint8Array; original: Uint8Array; fields: ReceiptFields; qr?: string };
const fields: ReceiptField[] = ['merchant', 'date', 'total', 'vat', 'currency', 'number', 'atcud', 'nif'];
export default function ReceiptsDialog({ doc, sources, onClose }: { doc: Doc; sources: Sources; onClose: () => void }) {
  const { t, lang } = useI18n(), x = t.receipts;
  const heif = useHeifImport();
  const [files, setFiles] = useState<File[]>([]), [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [error, setError] = useState('');
  const [forceOcr, setForceOcr] = useState(false), [separator, setSeparator] = useState<',' | ';'>(';');
  const [photo, setPhoto] = useState<{ file: File; resolve: (bytes: Uint8Array | null | undefined) => void } | null>(null);
  const [wasCancelled, setWasCancelled] = useState(false);
  const [passwordRequest, setPasswordRequest] = useState<{ name: string; incorrect: boolean; resolve: (password: string | null) => void } | null>(null);
  const [fileResult, setFileResult] = useState<{ bytes: Uint8Array; name: string; mime: string } | null>(null);
  const controller = useRef(new AbortController());
  const cancelled = useRef(false), worker = useRef<import('tesseract.js').Worker | null>(null), startup = useRef<{ cancel(): void } | null>(null);
  const stop = () => { cancelled.current = true; passwordRequest?.resolve(null); setPasswordRequest(null); controller.current.abort(); heif.cancel(); startup.current?.cancel(); void worker.current?.terminate(); photo?.resolve(undefined); setPhoto(null); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; stop(); onClose(); };
  const run = async () => {
    cancelled.current = false; controller.current = new AbortController(); setWasCancelled(false); setBusy(true); setRows(null); setError(''); heif.clear();
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      controller.current.signal.throwIfAborted();
      const out: Row[] = [];
      for (const [i, file] of files.entries()) {
        if (cancelled.current || controller.current.signal.aborted) return;
        setProgress(x.progress(i + 1, files.length));
        if (!isPdfFile(file) && !isImageFile(file)) throw new AppError(t => t.errors.unsupported(file.name));
        const original = new Uint8Array(await file.arrayBuffer());
        if (cancelled.current || controller.current.signal.aborted) return;
        if (!await isSafeInput(original, isImageFile(file), doc, sources)) throw new AppError(t => t.compare.sensitive);
        let bytes: Uint8Array = original;
        if (isImageFile(file) && !isPdfFile(file)) {
          let preview = file;
          let converted: Uint8Array | undefined;
          if (isHeifFile(file)) {
            const source = await loadSourceFromFile(file, undefined, heif.options(file.name, controller.current.signal));
            try {
              converted = source.bytes;
              const page = await source.pdf!.getPage(1);
              try {
                const base = page.getViewport({ scale: 1 });
                const viewport = page.getViewport({ scale: boundedScale(base.width, base.height, 2) });
                const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
                try {
                  await page.render({ canvas, viewport }).promise;
                  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new AppError(t => t.photoScan.invalid)), 'image/png'));
                  preview = new File([blob], file.name + '.png', { type: 'image/png' });
                } finally { canvas.width = 0; canvas.height = 0; }
              } finally { page.cleanup(); }
            } finally { await source.destroy?.(); }
          }
          controller.current.signal.throwIfAborted();
          const corrected = await new Promise<Uint8Array | null | undefined>(resolve => setPhoto({ file: preview, resolve }));
          if (corrected === undefined || cancelled.current) return;
          if (corrected) bytes = converted ? await replaceReceiptFirstPage(converted, corrected) : corrected;
          else if (converted) bytes = converted;
          else { const source = await loadSourceFromFile(file, undefined, { signal: controller.current.signal }); bytes = source.bytes; await source.destroy?.(); }
        }
        if (cancelled.current || controller.current.signal.aborted) return;
        const opened = await openPdfWithPassword(bytes, file.name, (name, incorrect) => new Promise(resolve => setPasswordRequest({ name, incorrect, resolve })));
        setPasswordRequest(null);
        const task = opened.task;
        try {
          const pdf = opened.pdf;
          // Verify that the PDF can be exported before presenting a successful result. Password-protected files stay
          // protected (pdf-lib cannot read them): they can be analysed, exported to CSV and zipped, but not merged.
          if (!opened.locked) await PDFDocument.load(bytes, { updateMetadata: false });
          const texts: string[] = [];
          let qrPayload: string | undefined;
          for (let n = 1; n <= pdf.numPages; n++) {
            if (cancelled.current || controller.current.signal.aborted) return;
            const page = await pdf.getPage(n);
            try {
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
                const viewport = page.getViewport({ scale: boundedScale(baseViewport.width, baseViewport.height, 1.5) }), canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
                try { await page.render({ canvas, viewport }).promise; if (cancelled.current || controller.current.signal.aborted) return; const recognized = (await abortable(worker.current.recognize(canvas), controller.current.signal)).data.text; if (recognized.trim()) text = recognized; }
                finally { canvas.width = 0; canvas.height = 0; }
              }
              texts.push(text);
              if (!qrPayload && !findAtQrInText(text) && qrDecodingAvailable()) {
                const base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: boundedScale(base.width, base.height, 2) }), canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
                try {
                  await page.render({ canvas, viewport }).promise;
                  qrPayload = (await detectQrPayloads(canvas)).find(payload => parseAtQr(payload)?.valid);
                } finally { canvas.width = 0; canvas.height = 0; }
              }
            } finally { page.cleanup(); }
          }
          const extracted = extractReceiptFields(texts.join('\n'));
          out.push({ name: file.name, image: isImageFile(file), locked: opened.locked, bytes, original, fields: qrPayload ? mergeQrFields(extracted, parseAtQr(qrPayload)) : extracted, qr: qrPayload });
        } finally { await task.destroy(); }
      }
      if (!cancelled.current) { setRows(out); setProgress(''); }
    } catch (e) { if (!cancelled.current) setError(errorText(e instanceof AppError ? e : new AppError(t => t.receipts.failed), t)); }
    finally { startup.current = null; if (worker.current) { void worker.current.terminate(); worker.current = null; } setBusy(false); setProgress(''); if (cancelled.current) setWasCancelled(true); }
  };
  const sorted = rows ? sortReceipts(rows) : [];
  const exportFiles = async (kind: 'csv' | 'individual' | 'merged') => {
    setBusy(true); setError(''); cancelled.current = false; controller.current = new AbortController(); setWasCancelled(false);
    const signal = controller.current.signal;
    try {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      const csvRows: string[][] = [[x.file, ...fields.map(f => x.fields[f])]];
      const files: { name: string; bytes: Uint8Array }[] = [];
      await forEachCooperative(sorted, signal, async (row, i) => {
        if (!await isSafeInput(row.original, row.image, doc, sources)) throw new AppError(t => t.compare.sensitive);
        const name = `${String(i + 1).padStart(4, '0')}.pdf`;
        if (kind === 'csv') csvRows.push([name, ...fields.map(f => row.fields[f]?.value ?? '')]);
        if (kind === 'individual') files.push({ name, bytes: row.bytes });
        setProgress(x.progress(i + 1, sorted.length));
      });
      const progress = (n: number, total: number) => setProgress(x.progress(n, total));
      if (kind === 'csv') {
        const bytes = await receiptCsvCooperative(csvRows, separator, signal, progress);
        signal.throwIfAborted(); setFileResult({ bytes, name: 'receipts.csv', mime: 'text/csv;charset=utf-8' });
      } else if (kind === 'individual') {
        const bytes = await zipFilesCooperative(files, signal, progress);
        signal.throwIfAborted(); setFileResult({ bytes, name: 'receipts.zip', mime: 'application/zip' });
      } else {
        if (sorted.some(row => row.locked)) throw new AppError(t => t.receipts.lockedMerge);
        const bytes = await mergeReceiptPdfs(sorted, () => signal.aborted, progress);
        if (bytes && !signal.aborted) setFileResult({ bytes, name: 'receipts.pdf', mime: 'application/pdf' });
      }
    } catch (e) { if (!cancelled.current) setError(errorText(e instanceof AppError ? e : new AppError(t => t.receipts.failed), t)); }
    finally { setBusy(false); setProgress(''); if (cancelled.current) setWasCancelled(true); }
  };
  const busyPhase = useWorkflowBusy(busy);
  if (fileResult) return <WorkflowShell title={t.workflow.completed} state="completed" onClose={onClose} footer={<><Button onClick={() => { setFileResult(null); setRows(null); }}>{t.workflow.another}</Button><Button className="primary" onClick={() => downloadBytes(fileResult.bytes, fileResult.name, fileResult.mime)}>{t.workflow.download}</Button></>}><p>{fileResult.name} · {formatBytes(fileResult.bytes.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <><WorkflowShell title={x.title} selected={files.length > 0} state={busy ? busyPhase : wasCancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} footer={<><Button onClick={busy ? stop : close}>{busy ? t.common.cancel : t.common.close}</Button><Button disabled={busy || !files.length} onClick={() => void run()}>{x.analyze}</Button></>}>
    <p>{x.description}</p><label>{x.files} <Input type="file" accept=".pdf,application/pdf,image/*,.heic,.heif,image/heic,image/heif" multiple disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); setRows(null); setError(''); }} /></label>
    <p><label><Checkbox checked={forceOcr} disabled={busy} onChange={e => setForceOcr(e.target.checked)} /> {t.smartRename.forceOcr}</label></p>
    <p role="status">{wasCancelled ? t.workflow.cancelled : progress}</p>{error && <p role="alert">{error}</p>}
    {passwordRequest && <PasswordDialog key={`${passwordRequest.name}:${passwordRequest.incorrect}`} name={passwordRequest.name} incorrect={passwordRequest.incorrect} onSubmit={password => { passwordRequest.resolve(password); setPasswordRequest(null); }} />}
    {rows && <><p>{x.review}</p><div style={{ overflowX: 'auto' }}><table><thead><tr><th>{x.file}</th>{fields.map(f => <th key={f}>{x.fields[f]}</th>)}<th>{x.qr}</th></tr></thead><tbody>{rows.map((row, i) => <tr key={i}><th scope="row">{row.name}</th>{fields.map(f => <td key={f}><label><span>{row.fields[f]?.confidence === 'qr' ? x.fromQr : row.fields[f]?.confidence === 'validated' ? x.validated : x.uncertain}</span><Input aria-label={`${row.name} ${x.fields[f]}`} value={row.fields[f]?.value ?? ''} disabled={busy} onChange={e => { const value = e.target.value; setRows(old => old!.map((r, n) => n === i ? { ...r, fields: { ...r.fields, [f]: { value, confidence: 'uncertain' } } } : r)); }} /></label></td>)}<td><label><span>{row.qr ? x.qrFound : x.qrHint}</span><Input aria-label={`${row.name} ${x.qr}`} value={row.qr ?? ''} disabled={busy} placeholder="A:…*B:…*O:…" onChange={e => { const value = e.target.value.trim(); const parsed = value ? parseAtQr(value) : null; setRows(old => old!.map((r, n) => n === i ? { ...r, qr: value, fields: parsed?.valid ? mergeQrFields(r.fields, parsed) : r.fields } : r)); }} /></label>{row.qr && !parseAtQr(row.qr)?.valid && <em role="alert">{x.qrInvalid}</em>}</td></tr>)}</tbody></table></div>
      <p><label>{x.separator} <Select value={separator} disabled={busy} onChange={e => setSeparator(e.target.value as ',' | ';')}><option value=";">;</option><option value=",">,</option></Select></label></p>
      <p><Button disabled={busy} onClick={() => void exportFiles('csv')}>{x.csv}</Button> <Button disabled={busy} onClick={() => void exportFiles('individual')}>{x.individual}</Button> <Button disabled={busy} onClick={() => void exportFiles('merged')}>{x.merged}</Button></p></>}
  {heif.ui}</WorkflowShell>{photo && <PhotoScanDialog file={photo.file} onResult={value => { photo.resolve(value); setPhoto(null); }} />}</>;
}
