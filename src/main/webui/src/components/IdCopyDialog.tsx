import { ChoiceRow, Button, Input } from './DesignSystem';
import { useRef, useState, type PointerEvent } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { validateImageBudget } from '../lib/imageBudget';
import { detectCorners, watermarkText, type Quad } from '../lib/idCopy';
import { makeIdCopy, type CardImage } from '../lib/idCopyCanvas';
import { mkCanvas } from '../lib/util';
import { SlotLoads } from '../lib/slotLoads';
import { ResultApplication } from '../lib/resultApplication';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { cancelledWorkflow } from '../lib/workflow';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';

type Photo = CardImage & { url: string };
function rotatePhoto(p: Photo): Photo {
  const canvas = mkCanvas(p.canvas.height, p.canvas.width), ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(p.canvas, 0, 0);
  const c = p.corners; const corners = [c[3], c[0], c[1], c[2]].map(v => ({ x: 1 - v.y, y: v.x })) as Quad;
  return { canvas, corners, url: canvas.toDataURL('image/jpeg', .85) };
}

export function IdCopyDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (bytes: Uint8Array, signal: AbortSignal) => Promise<void> }) {
  const { t, lang } = useI18n(), m = t.idCopy;
  const [photos, setPhotos] = useState<(Photo | null)[]>([null, null]);
  const loads = useRef(new SlotLoads(2)).current;
  const application = useRef(new ResultApplication()).current;
  const [applying, setApplying] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const [result, setResult] = useState<Uint8Array | null>(null), [cancelled, setCancelled] = useState(false);
  const [pending, setPending] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [watermark, setWatermark] = useState(true), [enhance, setEnhance] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const load = async (file: File, index: number) => {
    if (busyRef.current) return;
    const version = loads.start(index);
    setPending(true);
    setPhotos((old) => old.map((p, i) => i === index ? null : p));
    setError('');
    try {
      if (!file.type.startsWith('image/')) throw new AppError((t) => t.idCopy.invalidImage);
      await validateImageBudget(file);
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
      const canvas = mkCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      const small = mkCanvas(Math.max(4, Math.round(canvas.width * Math.min(1, 300 / Math.max(canvas.width, canvas.height)))), Math.max(4, Math.round(canvas.height * Math.min(1, 300 / Math.max(canvas.width, canvas.height)))));
      const sc = small.getContext('2d')!; sc.drawImage(canvas, 0, 0, small.width, small.height);
      let photo = { canvas, url: canvas.toDataURL('image/jpeg', .85), corners: detectCorners(sc.getImageData(0, 0, small.width, small.height).data, small.width, small.height) };
      const c = photo.corners;
      const width = Math.hypot((c[1].x - c[0].x) * canvas.width, (c[1].y - c[0].y) * canvas.height);
      const height = Math.hypot((c[3].x - c[0].x) * canvas.width, (c[3].y - c[0].y) * canvas.height);
      if (height > width * 1.1) photo = rotatePhoto(photo);
      if (loads.isCurrent(index, version)) setPhotos((old) => old.map((p, i) => i === index ? photo : p));
    } catch (e) {
      if (loads.isCurrent(index, version)) setError(errorText(e instanceof AppError ? e : new AppError((t) => t.idCopy.invalidImage), t));
    } finally {
      if (loads.finish(index, version)) setPending(loads.hasPending());
    }
  };
  const move = (side: number, corner: number, x: number, y: number) => { if (busyRef.current) return; setPhotos((old) => old.map((p, i) => {
    if (i !== side || !p) return p;
    const corners = p.corners.map((v, j) => j === corner ? { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) } : v) as Quad;
    return { ...p, corners };
  })); };
  const pointer = (e: PointerEvent<HTMLButtonElement>, side: number, corner: number) => {
    const rect = e.currentTarget.parentElement!.getBoundingClientRect(); move(side, corner, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };
  const cancel = () => { controller.current?.abort(); controller.current = null; busyRef.current = false; const state = cancelledWorkflow(); setBusy(state.busy); setCancelled(state.cancelled); };
  const close = () => { if ((busy || application.pending) && !window.confirm(t.workflow.confirmCancel)) return; application.cancel(); cancel(); onClose(); };
  const create = async () => {
    if (busyRef.current || loads.hasPending() || !photos[0] || !photos[1]) return;
    busyRef.current = true;
    const run = new AbortController(); controller.current = run;
    setBusy(true); setCancelled(false); setError('');
    try { await new Promise<void>(resolve => setTimeout(resolve, 0)); run.signal.throwIfAborted(); const bytes = await makeIdCopy([photos[0], photos[1]], enhance, watermark ? watermarkText(lang, purpose || m.defaultPurpose, new Date()) : '', run.signal); if (!run.signal.aborted) setResult(bytes); }
    catch { if (!run.signal.aborted) setError(errorText(new AppError((t) => t.idCopy.failed), t)); }
    finally { if (controller.current === run) { controller.current = null; busyRef.current = false; setBusy(false); } }
  };
  const apply = async (bytes: Uint8Array) => {
    if (application.pending) return;
    setApplying(true); setError('');
    try { await application.run(signal => onCreate(bytes, signal)); }
    catch { setError(errorText(new AppError(t => t.idCopy.failed), t)); }
    finally { setApplying(false); }
  };
  const busyPhase = useWorkflowBusy(busy);
  if (result) return <WorkflowShell title={t.workflow.completed} state={applying ? 'processing' : 'completed'} onClose={close} footer={<><Button disabled={applying} onClick={() => setResult(null)}>{t.workflow.another}</Button><Button disabled={applying} onClick={() => downloadBytes(result, t.workflow.idFilename)}>{t.workflow.download}</Button><Button disabled={applying} className="primary" onClick={() => void apply(result)}>{t.workflow.useResult}</Button></>}><p>{t.workflow.idFilename} · {formatBytes(result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p>{error && <p role="alert">{error}</p>}</WorkflowShell>;
  return <WorkflowShell title={m.title} selected={!!photos[0] && !!photos[1]} state={busy ? busyPhase : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} wide onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); }} footer={<><Button onClick={busy ? cancel : close}>{t.common.cancel}</Button><Button className="primary" disabled={busy || pending || !photos[0] || !photos[1]} onClick={create}>{busy ? m.processing : m.create}</Button></>}>
    {cancelled && <p role="status">{t.workflow.cancelled}</p>}
    <p>{m.privacy}</p><p>{m.instructions}</p>
    <div className="id-slots">{photos.map((photo, side) => <section key={side} className="id-slot" onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (!busyRef.current && e.dataTransfer.files[0]) void load(e.dataTransfer.files[0], side); }}>
      <h4>{side === 0 ? m.front : m.back}</h4>
      <label className="id-file">{photo ? m.replace : m.choose}<Input type="file" disabled={busy} accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f, side); e.target.value = ''; }} /></label>
      <label className="id-file mobile-only">{t.organize.camera}<Input type="file" disabled={busy} accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f, side); e.target.value = ''; }} /></label><span className="muted"> {m.drop}</span>
      {photo && <Button type="button" disabled={busy} onClick={() => setPhotos(old => old.map((p, i) => {
        if (i !== side || !p) return p;
        return rotatePhoto(p);
      }))}>{m.rotate}</Button>}
      {photo && <div className="id-preview"><img src={photo.url} alt="" /><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points={photo.corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} /></svg>
        {photo.corners.map((p, corner) => <Button key={corner} className="id-handle" disabled={busy} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} aria-label={m.corner(corner + 1)} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pointer(e, side, corner); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pointer(e, side, corner); }} onKeyDown={(e) => { const step = e.shiftKey ? .05 : .01; const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0, dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0; if (dx || dy) { e.preventDefault(); move(side, corner, p.x + dx, p.y + dy); } }} />)}
      </div>}
    </section>)}</div>
    <ChoiceRow disabled={busy} type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)}>{m.enhance}</ChoiceRow>
    <ChoiceRow disabled={busy} type="checkbox" checked={watermark} onChange={(e) => setWatermark(e.target.checked)}>{m.watermark}</ChoiceRow>
    {watermark && <label className="id-purpose">{m.purpose}<Input disabled={busy} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder={m.purposePlaceholder} /><span className="muted">{m.preview}: {watermarkText(lang, purpose || m.defaultPurpose, new Date())}</span></label>}
    {error && <p role="alert">{error}</p>}
  </WorkflowShell>;
}
