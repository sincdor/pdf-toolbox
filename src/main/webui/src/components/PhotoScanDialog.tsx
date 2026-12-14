import { Button, Select } from './DesignSystem';
import { RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { validateImageBudget } from '../lib/imageBudget';
import { type Quad } from '../lib/idCopy';
import { detectPaper } from '../lib/photoScan';
import { makePhotoScan, type PaperSize, type ScanMode } from '../lib/photoScanCanvas';
import { mkCanvas } from '../lib/util';
import { WorkflowShell, useWorkflowBusy } from './WorkflowShell';
import { cancelledWorkflow } from '../lib/workflow';
import { downloadBytes } from '../lib/download';
import { formatBytes } from '../lib/compress';

type Photo = { canvas: HTMLCanvasElement; url: string; corners: Quad };
export function PhotoScanDialog({ file, onResult }: { file: File; onResult: (bytes: Uint8Array | null | undefined) => void }) {
  const { t, lang } = useI18n(), m = t.photoScan;
  const [photo, setPhoto] = useState<Photo | null>(null), [mode, setMode] = useState<ScanMode>('bw'), [paper, setPaper] = useState<PaperSize>('a4'), [rotation, setRotation] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null);
  const controller = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const [result, setResult] = useState<Uint8Array | null>(null), [cancelled, setCancelled] = useState(false);
  useEffect(() => { let active = true; (async () => { try {
    await validateImageBudget(file);
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height)), canvas = mkCanvas(Math.max(1, Math.round(bitmap.width*scale)), Math.max(1, Math.round(bitmap.height*scale)));
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
    const s = Math.min(1, 400 / Math.max(canvas.width,canvas.height)), small = mkCanvas(Math.max(4,Math.round(canvas.width*s)),Math.max(4,Math.round(canvas.height*s))), sc = small.getContext('2d')!; sc.drawImage(canvas,0,0,small.width,small.height);
    if (active) setPhoto({canvas,url:canvas.toDataURL('image/jpeg',.85),corners:detectPaper(sc.getImageData(0,0,small.width,small.height).data,small.width,small.height)});
  } catch (e) { if (active) setError(e instanceof AppError ? e : new AppError((t) => t.photoScan.invalid)); } })(); return () => { active = false; }; }, [file]);
  const move = (corner: number, x: number, y: number) => { if (!busyRef.current) setPhoto(p => p && ({...p,corners:p.corners.map((v,i) => i === corner ? {x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))} : v) as Quad})); };
  const pointer = (e: PointerEvent<HTMLButtonElement>, i: number) => { const rect = e.currentTarget.parentElement!.getBoundingClientRect(); move(i,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height); };
  const cancel = () => { controller.current?.abort(); controller.current = null; busyRef.current = false; const state = cancelledWorkflow(); setBusy(state.busy); setCancelled(state.cancelled); };
  const close = () => { if (busy && !window.confirm(t.workflow.confirmCancel)) return; cancel(); onResult(undefined); };
  const create = async () => { if (!photo || busyRef.current) return; busyRef.current = true; const run = new AbortController(); controller.current = run; setBusy(true); setCancelled(false); setError(null); try { await new Promise<void>(resolve => setTimeout(resolve, 0)); run.signal.throwIfAborted(); const bytes = await makePhotoScan(photo.canvas,photo.corners,mode,rotation,paper,run.signal); if (!run.signal.aborted) setResult(bytes); } catch { if (!run.signal.aborted) setError(new AppError((t) => t.photoScan.failed)); } finally { if (controller.current === run) { controller.current = null; busyRef.current = false; setBusy(false); } } };
  const busyPhase = useWorkflowBusy(busy);
  if (result) return <WorkflowShell title={t.workflow.completed} state="completed" onClose={close} footer={<><Button onClick={() => setResult(null)}>{t.workflow.another}</Button><Button onClick={() => downloadBytes(result, t.workflow.scanFilename)}>{t.workflow.download}</Button><Button className="primary" onClick={() => onResult(result)}>{t.workflow.useResult}</Button></>}><p>{t.workflow.scanFilename} · {formatBytes(result.length, lang === 'pt' ? 'pt-PT' : 'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={m.title} selected={!!photo} state={busy ? busyPhase : cancelled ? 'cancelled' : error ? 'failed' : 'idle'} onClose={close} wide footer={<><Button onClick={busy ? cancel : close}>{t.common.cancel}</Button><Button disabled={busy} onClick={() => onResult(null)}>{m.original}</Button><Button className="primary" disabled={busy || !photo} onClick={create}>{busy ? m.processing : m.create}</Button></>}>
    {cancelled && <p role="status">{t.workflow.cancelled}</p>}
    <p>{file.name}</p><p>{m.instructions}</p>
    {photo && <div className="scan-preview id-preview"><img src={photo.url} alt="" /><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points={photo.corners.map(p => `${p.x*100},${p.y*100}`).join(' ')} /></svg>{photo.corners.map((p,i) => <Button key={i} className="id-handle" disabled={busy} style={{left:`${p.x*100}%`,top:`${p.y*100}%`}} aria-label={m.corner(i+1)} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pointer(e,i); }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pointer(e,i); }} onKeyDown={e => { const step = e.shiftKey ? .05 : .01, dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0, dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0; if (dx || dy) { e.preventDefault(); move(i,p.x+dx,p.y+dy); } }} />)}</div>}
    <div className="scan-options"><label>{m.paper} <Select disabled={busy} value={paper} onChange={e => setPaper(e.target.value as PaperSize)}><option value="a4">{m.a4}</option><option value="letter">{m.letter}</option><option value="auto">{m.auto}</option></Select></label><label>{m.mode} <Select disabled={busy} value={mode} onChange={e => setMode(e.target.value as ScanMode)}><option value="color">{m.color}</option><option value="gray">{m.gray}</option><option value="bw">{m.bw}</option></Select></label><Button disabled={busy} title={m.left} aria-label={m.left} onClick={() => setRotation(r => r-1)}><RotateCcw size={16}/></Button><Button disabled={busy} title={m.right} aria-label={m.right} onClick={() => setRotation(r => r+1)}><RotateCw size={16}/></Button><span>{m.rotation(((rotation%4)+4)%4*90)}</span></div>
    {error != null && <p role="alert">{errorText(error, t)}</p>}
  </WorkflowShell>;
}
