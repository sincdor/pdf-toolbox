import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button, StableText } from './DesignSystem';
import { useI18n } from '../i18n';

export interface ToolbarAction { label: string; run: () => void; disabled?: boolean; shortcut?: string; pressed?: boolean }
export interface ToolbarGroup { label: string; pt: string; en: string; actions: ToolbarAction[] }

/** Number of leading groups which fit, reserving space for overflow when needed. */
export function fittingGroups(width: number, widths: number[], moreWidth: number, gap = 6): number {
  const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * gap;
  if (total <= width) return widths.length;
  let used = moreWidth, count = 0;
  for (const w of widths) { if (used + gap + w > width) break; used += gap + w; count++; }
  return count;
}

export function GroupedToolbar({ groups, more, morePt, moreEn, label }: { groups: ToolbarGroup[]; more: string; morePt: string; moreEn: string; label: string }) {
  const { lang } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(groups.length);
  const [open, setOpen] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const countRef = useRef(count);
  const pendingFocus = useRef<number | null>(null);
  const focusLastOnOpen = useRef(false);
  const typed = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resetTypeahead = () => { typed.current = ''; clearTimeout(timer.current); timer.current = undefined; };
  // Positions are reused when groups move into or out of overflow. Resolve them
  // after React commits instead of keeping positional callback refs, whose
  // cleanup can clear the ref for a newly mounted button at the same position.
  const buttonAt = (index: number) => root.current?.querySelectorAll<HTMLButtonElement>(':scope > .toolbar-menu-wrap > button')[index];
  useLayoutEffect(() => {
    const el = root.current, m = measure.current; if (!el || !m) return;
    const update = () => {
      const children = [...m.children] as HTMLElement[];
      const next = fittingGroups(el.clientWidth, children.slice(0, -1).map(c => c.offsetWidth), children.at(-1)?.offsetWidth ?? 0);
      const previous = countRef.current;
      if (next === previous) return;
      const focused = document.activeElement;
      const wraps = [...el.querySelectorAll(':scope > .toolbar-menu-wrap')];
      const index = wraps.findIndex(wrap => wrap.contains(focused));
      if (index !== -1) pendingFocus.current = Math.min(index, next);
      countRef.current = next;
      setCount(next);
    };
    const observer = new ResizeObserver(update); observer.observe(el); observer.observe(m); update();
    return () => observer.disconnect();
  }, [groups.map(g => g.label).join('|'), more]);
  useLayoutEffect(() => {
    resetTypeahead();
    setOpen(null);
    const target = pendingFocus.current;
    pendingFocus.current = null;
    const last = count < groups.length ? count : Math.max(0, count - 1);
    const next = Math.min(target ?? active, last);
    setActive(next);
    if (target !== null) buttonAt(next)?.focus();
  // This transition runs only when the measured group count changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const visible = groups.slice(0, count);
  const overflow = groups.slice(count);
  const menus = [...visible, ...(overflow.length ? [{ label: more, pt: morePt, en: moreEn, actions: overflow.flatMap(g => g.actions) }] : [])];
  const focusItem = (index: number) => { const items = menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]'); if (items?.length) items[(index + items.length) % items.length].focus(); };
  useLayoutEffect(() => {
    if (open !== null) focusItem(focusLastOnOpen.current ? -1 : 0);
  }, [open]);
  const show = (index: number, last = false) => { resetTypeahead(); focusLastOnOpen.current = last; if (open === index) focusItem(last ? -1 : 0); else setOpen(index); };
  const close = (restore = false) => { resetTypeahead(); setOpen(null); if (restore && open !== null) buttonAt(open)?.focus(); };
  const menuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); focusItem(e.key === 'Home' ? 0 : e.key === 'End' ? -1 : i + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { typed.current += e.key.toLocaleLowerCase(); clearTimeout(timer.current); timer.current = setTimeout(() => { typed.current = ''; }, 700); const found = [...items.slice(i + 1), ...items.slice(0, i + 1)].find(x => x.textContent?.trim().toLocaleLowerCase().startsWith(typed.current)); found?.focus(); }
  };
  return <div className="grouped-toolbar" data-tour="desktop-actions" ref={root} role="toolbar" aria-label={label} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
    <div className="toolbar-measure" ref={measure} aria-hidden="true">{groups.map((g, i) => <Button key={i} tabIndex={-1}><StableText pt={g.pt} en={g.en} lang={lang} /><ChevronDown size={14} /></Button>)}<Button tabIndex={-1}><StableText pt={morePt} en={moreEn} lang={lang} /><ChevronDown size={14} /></Button></div>
    {menus.map((g, i) => <div className="toolbar-menu-wrap" key={g.label}>
      <Button data-overflow={i === count && overflow.length > 0 || undefined} tabIndex={active === i ? 0 : -1} aria-haspopup="menu" aria-expanded={open === i} onFocus={() => setActive(i)} onClick={() => open === i ? close() : show(i)} onKeyDown={e => {
        if (e.key === 'Escape' && open !== null) { e.preventDefault(); e.stopPropagation(); close(true); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(i, e.key === 'ArrowUp'); }
        else if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const next = e.key === 'Home' ? 0 : e.key === 'End' ? menus.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length; setActive(next); close(); buttonAt(next)?.focus(); }
      }}><StableText pt={g.pt} en={g.en} lang={lang} /><ChevronDown size={14} /></Button>
      {open === i && <div className="toolbar-menu" role="menu" aria-label={g.label} ref={menu} onKeyDown={menuKey}>{g.actions.map((a, j) => <Button role="menuitem" aria-label={a.label} key={j} tabIndex={-1} aria-disabled={a.disabled || undefined} data-pressed={a.pressed || undefined} data-shortcut={a.shortcut} title={a.shortcut ? `${a.label} (${a.shortcut})` : a.label} onClick={() => { if (!a.disabled) { close(true); a.run(); } }}>{a.label}</Button>)}</div>}
    </div>)}
  </div>;
}
