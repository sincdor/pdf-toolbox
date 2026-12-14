import { Button } from './DesignSystem';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { TourStep } from '../i18n/messages';

/** `all`: o utilizador não quer voltar a ver nenhum tutorial. */
interface Props { steps: TourStep[]; onClose: (all?: boolean) => void }
type R = { top: number; left: number; width: number; height: number };

const PAD = 6;
const TIP_W = 340;

/** Guia passo a passo: escurece o ecrã, destaca o elemento de cada passo e explica-o. */
export function Tour({ steps, onClose }: Props) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<R | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipH, setTipH] = useState(160);
  const step = steps[i];

  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => opener?.focus();
  }, []);

  useLayoutEffect(() => { tipRef.current?.querySelector<HTMLButtonElement>('.tour-actions .primary')?.focus(); }, [i]);

  // segue o elemento (scroll, redimensionar, animações)
  useEffect(() => {
    const el = [...document.querySelectorAll(step.target)].find(node => node.getClientRects().length > 0);
    if (window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)').matches && el?.closest('.sidebar.collapsed') && !el.closest('.tool-picker')) { (document.querySelector('.sheet-toggle') as HTMLButtonElement | null)?.click(); }
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let raf = 0;
    let last = '';
    const tick = () => {
      const e = [...document.querySelectorAll(step.target)].find(node => node.getClientRects().length > 0);
      if (e) {
        const b = e.getBoundingClientRect();
        // limita ao ecrã (elementos maiores do que a janela, como uma página)
        const top = Math.max(b.top, 8), bottom = Math.min(b.bottom, window.innerHeight - 8);
        const left = Math.max(b.left, 8), right = Math.min(b.right, window.innerWidth - 8);
        const r = { top: top - PAD, left: left - PAD, width: right - left + PAD * 2, height: bottom - top + PAD * 2 };
        const key = JSON.stringify(r);
        if (key !== last) { last = key; setRect(r); }
      } else if (last !== 'none') { last = 'none'; setRect(null); }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [step.target]);

  useLayoutEffect(() => { if (tipRef.current) setTipH(tipRef.current.offsetHeight); }, [i, rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const buttons = [...(tipRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        if (!buttons.length) return;
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0 || (e.shiftKey && index === 0) || (!e.shiftKey && index === buttons.length - 1)) { e.preventDefault(); buttons[e.shiftKey ? buttons.length - 1 : 0].focus(); }
      }
      if (e.key === 'Escape') onClose(false);
      if (e.key === 'ArrowRight') { e.preventDefault(); if (i < steps.length - 1) setI(i + 1); else onClose(false); }
      if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [i, steps.length, onClose]);

  const vw = window.innerWidth, vh = window.innerHeight;
  let tip: { top: number; left: number };
  if (!rect) {
    tip = { top: vh / 2 - tipH / 2, left: vw / 2 - TIP_W / 2 };
  } else {
    const below = rect.top + rect.height + 12;
    const above = rect.top - tipH - 12;
    let top: number;
    if (below + tipH < vh - 8) top = below;
    else if (above > 8) top = above;
    else top = Math.min(vh - tipH - 16, rect.top + rect.height - tipH - 16); // dentro do elemento
    tip = { top, left: Math.min(Math.max(rect.left + rect.width / 2 - TIP_W / 2, 12), vw - TIP_W - 12) };
  }

  const last = i === steps.length - 1;
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label={step.title}>
      <div className="tour-block" onClick={(e) => e.stopPropagation()} />
      {rect
        ? <div className="tour-spot" style={rect} />
        : <div className="tour-spot" style={{ top: vh / 2, left: vw / 2, width: 0, height: 0 }} />}
      <div ref={tipRef} className="tour-tip" style={{ ...tip, width: TIP_W }} key={i}>
        <Button className="tour-x" title={t.common.skip} aria-label={t.common.skip} onClick={() => onClose(false)}><X size={16} /></Button>
        <div className="tour-count">{i + 1} / {steps.length}</div>
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        <div className="tour-actions">
          <Button onClick={() => onClose(false)}>{t.common.skip}</Button>
          <span className="grow" />
          {i > 0 && <Button onClick={() => setI(i - 1)}>{t.common.back}</Button>}
          <Button className="primary" onClick={() => (last ? onClose(false) : setI(i + 1))}>{last ? t.common.done : t.common.next}</Button>
        </div>
        <div className="tour-foot">
          <div className="tour-dots">
            {steps.map((_, k) => <Button key={k} type="button" className={k === i ? 'on' : ''} aria-label={t.common.goToStep(k + 1)} aria-current={k === i ? 'step' : undefined} onClick={() => setI(k)} />)}
          </div>
          <Button className="link" onClick={() => onClose(true)}>{t.common.skipAll}</Button>
        </div>
      </div>
    </div>
  );
}

const LS_TOURS = 'pdf-toolbox.tours.v1';
export type TourId = 'organize' | 'sign';

export function tourSeen(id: TourId): boolean {
  try { return !!JSON.parse(localStorage.getItem(LS_TOURS) || '{}')[id]; } catch { return true; }
}

export function markAllToursSeen() {
  markTourSeen('organize');
  markTourSeen('sign');
}

export function markTourSeen(id: TourId) {
  try {
    const s = JSON.parse(localStorage.getItem(LS_TOURS) || '{}');
    s[id] = true;
    localStorage.setItem(LS_TOURS, JSON.stringify(s));
  } catch { /* ignora */ }
}
