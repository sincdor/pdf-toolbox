import { Button, Input } from './DesignSystem';
import { EyeOff, PenLine, GripVertical, ArrowUp, ArrowDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { gridWindow } from '../lib/gridWindow';
import { LONG_PRESS_MS, longPressCancelled } from '../lib/touchReorder';
import { Thumb } from './Thumb';
import type { PageRef, Sources } from '../lib/types';

interface Props {
  pages: PageRef[];
  sources: Sources;
  activeId: string | null;
  signed: Set<string>;
  redacted: Set<string>;
  onSelectPage: (id: string) => void;
  /** Variante de estilo: "on-sheet" coloca a barra dentro do painel do editor (ecrãs estreitos). */
  className?: string;
  onMove?: (id: string, slot: number) => void;
}

/** Barra lateral de páginas do editor (ecrãs grandes): navegação rápida entre páginas. */
export function PageRail({ pages, sources, activeId, signed, redacted, onSelectPage, className, onMove }: Props) {
  const { t } = useI18n();
  const r = t.pageRail;
  const drag = useRef<{ id: string; pointer: number; x: number; y: number; active: boolean; slot: number; timer: ReturnType<typeof setTimeout>; frame: number | null } | null>(null);
  useEffect(() => () => { const d = drag.current; if (d) { clearTimeout(d.timer); if (d.frame !== null) cancelAnimationFrame(d.frame); } }, []);
  const railRef = useRef<HTMLElement>(null);
  const [metrics, setMetrics] = useState({ top: 0, height: 600 });
  const rowHeight = onMove ? 220 : 160;
  useEffect(() => {
    const rail = railRef.current; if (!rail) return;
    const update = () => setMetrics({ top: rail.scrollTop, height: rail.clientHeight || 600 });
    const observer = new ResizeObserver(update); observer.observe(rail);
    rail.addEventListener('scroll', update, { passive: true }); update();
    return () => { observer.disconnect(); rail.removeEventListener('scroll', update); };
  }, []);
  useEffect(() => {
    const rail = railRef.current, index = pages.findIndex(p => p.id === activeId);
    if (!rail || index < 0) return;
    const top = index * rowHeight;
    if (top < rail.scrollTop) rail.scrollTop = top;
    else if (top + rowHeight > rail.scrollTop + rail.clientHeight) rail.scrollTop = top + rowHeight - rail.clientHeight;
  }, [activeId, pages, rowHeight]);
  const windowed = gridWindow(pages.length, 1, rowHeight, metrics.top, metrics.height);
  const label = (n: number, pageId: string) => {
    const extra = redacted.has(pageId) ? ` — ${t.organize.hasRedactions}` : signed.has(pageId) ? ` — ${t.organize.hasMarks}` : '';
    return `${r.page(n)}${extra}`;
  };
  return (
    <nav className={'page-rail' + (className ? ' ' + className : '')} aria-label={r.label} ref={railRef}
            onPointerMove={e => {
              const d = drag.current; if (!d || d.pointer !== e.pointerId) return;
              if (!d.active) { if (longPressCancelled(d.x, d.y, e.clientX, e.clientY)) { clearTimeout(d.timer); drag.current = null; } return; }
              const x = e.clientX, y = e.clientY;
              const update = () => {
                if (drag.current !== d) return;
                const body = railRef.current;
                if (body) { const rect = body.getBoundingClientRect(); if (y < rect.top + 48) body.scrollTop -= 10; else if (y > rect.bottom - 48) body.scrollTop += 10; }
                const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-rail-index]');
                if (target) { const rect = target.getBoundingClientRect(); const index = Number(target.dataset.railIndex); d.slot = index + (y >= rect.top + rect.height / 2 ? 1 : 0); }
                d.frame = requestAnimationFrame(update);
              };
              if (d.frame !== null) cancelAnimationFrame(d.frame);
              update();
            }}
            onPointerUp={() => { const d = drag.current; if (!d) return; clearTimeout(d.timer); if (d.frame !== null) cancelAnimationFrame(d.frame); drag.current = null; if (d.active) onMove?.(d.id, d.slot); }}
            onPointerCancel={() => { const d = drag.current; if (!d) return; clearTimeout(d.timer); if (d.frame !== null) cancelAnimationFrame(d.frame); drag.current = null; }}>
      {windowed.before > 0 && <div aria-hidden="true" style={{ height: windowed.before, flexShrink: 0 }} />}
      {pages.slice(windowed.start, windowed.end).map((page, offset) => { const i = windowed.start + offset; return (
        <div key={page.id} className="rail-entry" data-rail-index={i} style={{ height: rowHeight }}>
        <Button data-id={page.id} className={'rail-item' + (activeId === page.id ? ' on' : '')}
          aria-label={label(i + 1, page.id)} aria-current={activeId === page.id ? 'true' : undefined}
          title={r.page(i + 1)} onClick={() => onSelectPage(page.id)}>
          <Thumb page={page} sources={sources} />
          <span className="rail-num">
            {signed.has(page.id) && <PenLine size={11} aria-hidden />}
            {redacted.has(page.id) && <EyeOff size={11} aria-hidden />}
            <span>{i + 1}</span>
          </span>
        </Button>
        {onMove && <div className="rail-actions">
          <Button type="button" aria-label={t.organize.reorderHandle} className="rail-drag"
            onPointerDown={e => {
              if (e.pointerType !== 'touch') return;
              const el = railRef.current, pointer = e.pointerId;
              const state = { id: page.id, pointer, x: e.clientX, y: e.clientY, active: false, slot: i, timer: 0 as unknown as ReturnType<typeof setTimeout>, frame: null as number | null };
              state.timer = setTimeout(() => { if (drag.current !== state) return; state.active = true; try { el?.setPointerCapture(pointer); } catch { /* pointer ended */ } }, LONG_PRESS_MS);
              drag.current = state;
            }}
><GripVertical size={16} /></Button>
          <Button type="button" aria-label={t.organize.moveLeft} disabled={i === 0} onClick={() => onMove(page.id, i - 1)}><ArrowUp size={16} /></Button>
          <Button type="button" aria-label={t.organize.moveRight} disabled={i === pages.length - 1} onClick={() => onMove(page.id, i + 2)}><ArrowDown size={16} /></Button>
          <form onSubmit={e => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('destination') as HTMLInputElement; const n = input.valueAsNumber; if (Number.isInteger(n) && n >= 1 && n <= pages.length) { onMove(page.id, n > i + 1 ? n : n - 1); input.value = ''; } }}>
            <Input name="destination" type="number" min={1} max={pages.length} required aria-label={t.organize.moveTo} />
            <Button type="submit">{t.organize.moveTo}</Button>
          </form>
        </div>}
        </div>
      ); })}
      {windowed.after > 0 && <div aria-hidden="true" style={{ height: windowed.after, flexShrink: 0 }} />}
    </nav>
  );
}
