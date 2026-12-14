import { Button } from './DesignSystem';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { capture, clamp } from '../lib/util';
import { Modal } from './Modal';

interface Props { onClose: () => void; onSave: (c: HTMLCanvasElement) => void; draft: HTMLCanvasElement | null; onDraft: (c: HTMLCanvasElement | null) => void }
type Pt = { x: number; y: number; t: number };

export function DrawDialog({ onClose, onSave, draft, onDraft }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef<{ last: Pt; mid: Pt; w: number } | null>(null);
  const drawn = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * 2);
    c.height = Math.round(r.height * 2);
    if (draft) { c.getContext('2d')!.drawImage(draft, 0, 0, c.width, c.height); drawn.current = true; setHasInk(true); }
  }, []);

  const ctx = () => {
    const x = ref.current!.getContext('2d')!;
    x.lineCap = 'round'; x.lineJoin = 'round'; x.fillStyle = x.strokeStyle = '#000';
    return x;
  };
  const pt = (e: PointerEvent | React.PointerEvent): Pt => {
    const c = ref.current!, r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height, t: e.timeStamp };
  };
  const width = (e: PointerEvent | React.PointerEvent, speed: number) => {
    const base = ref.current!.width / 260;
    if (e.pointerType === 'pen' && e.pressure > 0) return base * (0.5 + e.pressure * 1.3);
    return base * clamp(1.5 - speed * 0.35, 0.55, 1.5);
  };

  const close = () => {
    if (drawn.current) {
      const canvas = ref.current!;
      const copy = document.createElement('canvas');
      copy.width = canvas.width; copy.height = canvas.height;
      copy.getContext('2d')!.drawImage(canvas, 0, 0);
      onDraft(copy);
    } else onDraft(null);
    onClose();
  };

  return (
    <div className="draw-dialog"><Modal title={t.draw.title} onClose={close} wide
      footer={<>
        <Button onClick={() => { const c = ref.current!; ctx().clearRect(0, 0, c.width, c.height); drawn.current = false; setHasInk(false); }}>{t.draw.clear}</Button>
        <span className="grow" />
        <Button onClick={close}>{t.common.cancel}</Button>
        <Button className="primary" disabled={!hasInk} onClick={() => drawn.current && onSave(ref.current!)}>{t.draw.save}</Button>
      </>}>
      <p className="muted">{t.draw.hint}</p>
      <div className="draw-wrap">
      {!hasInk && <div className="draw-placeholder">{t.draw.placeholder}</div>}
      <canvas ref={ref} className="draw-canvas"
        onPointerDown={(e) => {
          capture(e.currentTarget, e.pointerId);
          const p = pt(e);
          st.current = { last: p, mid: p, w: width(e, 0) };
          const x = ctx();
          x.beginPath(); x.arc(p.x, p.y, st.current.w / 2, 0, Math.PI * 2); x.fill();
          drawn.current = true;
          setHasInk(true);
        }}
        onPointerMove={(e) => {
          if (!st.current) return;
          const x = ctx();
          const co = e.nativeEvent.getCoalescedEvents?.() ?? [];
          const evs = co.length ? co : [e.nativeEvent];
          for (const ev of evs) {
            const s: { last: Pt; mid: Pt; w: number } = st.current!;
            const p: Pt = pt(ev);
            const dist = Math.hypot(p.x - s.last.x, p.y - s.last.y);
            if (dist < 1) continue;
            const w: number = s.w * 0.65 + width(ev, dist / Math.max(1, p.t - s.last.t)) * 0.35;
            const mid: Pt = { x: (s.last.x + p.x) / 2, y: (s.last.y + p.y) / 2, t: p.t };
            x.lineWidth = w;
            x.beginPath(); x.moveTo(s.mid.x, s.mid.y); x.quadraticCurveTo(s.last.x, s.last.y, mid.x, mid.y); x.stroke();
            st.current = { last: p, mid, w };
          }
        }}
        onPointerUp={() => { st.current = null; }}
        onPointerCancel={() => { st.current = null; }} />
      </div>
    </Modal></div>
  );
}
