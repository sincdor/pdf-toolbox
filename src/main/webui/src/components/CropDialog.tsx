import { Button, Input } from './DesignSystem';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useI18n } from '../i18n';
import { AppError, errorText } from '../lib/errors';
import { pageGeom } from '../lib/geometry';
import { contentBounds, type PageRect } from '../lib/pageLayout';
import { renderPage } from '../lib/render';
import type { PageRef, Sources } from '../lib/types';
import { Modal } from './Modal';

const mm = 72 / 25.4;
export function CropDialog({ page, sources, count, onClose, onApply, open }: { open: boolean; page: PageRef; sources: Sources; count: number; onClose: () => void; onApply: (m: number[], auto: boolean) => Promise<void> }) {
  const { t } = useI18n();
  const g = pageGeom(page, sources), c = t.crop;
  const [rect, setRect] = useState<PageRect>(page.crop ?? { x: 0, y: 0, w: g.width, h: g.height });
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [autoMode, setAutoMode] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { if (!open) return; let alive = true; renderPage({ ...page, crop: undefined }, sources, 400 / Math.max(g.width, g.height)).then((canvas) => { if (alive) setUrl(canvas.toDataURL()); }).catch(() => { if (alive) setError(errorText(new AppError((t) => t.crop.failed), t)); }); return () => { alive = false; }; }, [open, page, sources, g.width, g.height, t]);
  const margins = [rect.y, g.width - rect.x - rect.w, g.height - rect.y - rect.h, rect.x];
  const change = (index: number, value: number) => {
    setAutoMode(false); const a = margins.slice(); a[index] = Math.max(0, Math.min(Number.isFinite(value) ? value * mm : 0, (index % 2 ? g.width : g.height) - 1 - a[(index + 2) % 4]));
    setRect({ x: a[3], y: a[0], w: g.width - a[1] - a[3], h: g.height - a[0] - a[2] });
  };
  const point = (e: PointerEvent) => { const b = ref.current!.getBoundingClientRect(); return { x: Math.max(0, Math.min(g.width, (e.clientX - b.left) / b.width * g.width)), y: Math.max(0, Math.min(g.height, (e.clientY - b.top) / b.height * g.height)) }; };
  const auto = async () => { setAutoMode(true); setBusy(true); setError(''); try { const canvas = await renderPage({ ...page, crop: undefined }, sources, 400 / Math.max(g.width, g.height)); const bounds = contentBounds(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, 4); if (bounds) setRect({ x: bounds.x / canvas.width * g.width, y: bounds.y / canvas.height * g.height, w: bounds.w / canvas.width * g.width, h: bounds.h / canvas.height * g.height }); else setError(c.empty); } catch { setError(errorText(new AppError((t) => t.crop.failed), t)); } finally { setBusy(false); } };
  if (!open) return null;
  return <Modal title={c.title} onClose={onClose} footer={<><Button onClick={onClose}>{t.common.cancel}</Button><Button className="primary" disabled={busy} onClick={() => { setBusy(true); void onApply(margins, autoMode).finally(() => setBusy(false)); }}>{c.apply(count)}</Button></>}>
    <p>{c.hint}</p>
    <div ref={ref} className="crop-preview" style={{ aspectRatio: `${g.width} / ${g.height}` }} onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setAutoMode(false); start.current = point(e); }} onPointerMove={(e) => { if (!start.current) return; const a = start.current, b = point(e); setRect({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(1, Math.abs(a.x - b.x)), h: Math.max(1, Math.abs(a.y - b.y)) }); }} onPointerUp={() => { start.current = null; }}>
      {url && <img src={url} alt="" draggable={false} />}<div className="crop-rect" style={{ left: `${rect.x / g.width * 100}%`, top: `${rect.y / g.height * 100}%`, width: `${rect.w / g.width * 100}%`, height: `${rect.h / g.height * 100}%` }} />
    </div>
    <div className="crop-margins">{[c.top, c.right, c.bottom, c.left].map((label, i) => <label key={label}>{label} (mm)<Input type="number" min="0" step="0.1" value={Math.round(margins[i] / mm * 10) / 10} onChange={(e) => change(i, Number(e.target.value))} /></label>)}</div>
    <Button onClick={auto} disabled={busy}>{c.auto}</Button> <Button onClick={() => { setAutoMode(false); setRect({ x: 0, y: 0, w: g.width, h: g.height }); }}>{c.reset}</Button>{error && <p role="alert">{error}</p>}
  </Modal>;
}
