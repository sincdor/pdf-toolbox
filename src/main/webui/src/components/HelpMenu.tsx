import { Button } from './DesignSystem';
import { BookOpen, CircleHelp, Download, FileText, Keyboard, PenLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { Modal } from './Modal';

interface Props {
  hasPages: boolean;
  onInstall?: () => void;
  onTour: (id: 'organize' | 'sign') => void;
  onShortcuts: () => void;
  onDemo: () => void;
  onSettings: () => void;
}

export function HelpMenu({ hasPages, onTour, onShortcuts, onDemo, onSettings, onInstall }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // P14: menu com role="menu" precisa de navegação por setas, Home/End e Escape a devolver o foco.
  useEffect(() => {
    if (!open) return;
    const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('.menu [role="menuitem"]') ?? [])].filter((b) => !b.disabled);
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btnRef.current?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      const list = items();
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' || i < 0 ? 0 : e.key === 'End' ? list.length - 1 : e.key === 'ArrowDown' ? Math.min(i + 1, list.length - 1) : Math.max(i - 1, 0);
      list[next].focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => { ref.current?.querySelector<HTMLButtonElement>('.menu [role="menuitem"]:not([disabled])')?.focus(); });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const item = (icon: React.ReactNode, label: string, fn: () => void, disabled = false) => (
    <Button role="menuitem" disabled={disabled} onClick={() => { setOpen(false); btnRef.current?.focus(); fn(); }}>{icon}{label}</Button>
  );

  return (
    <div className="menu-wrap" ref={ref}>
      <Button ref={btnRef} title={t.header.help} aria-label={t.header.help} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><CircleHelp size={16} /></Button>
      {open && (
        <div className="menu" role="menu">
          {item(<BookOpen size={15} />, t.header.tourOrganize, () => onTour('organize'), !hasPages)}
          {item(<PenLine size={15} />, t.header.tourSign, () => onTour('sign'), !hasPages)}
          {item(<Keyboard size={15} />, t.header.shortcuts, onShortcuts)}
          {item(<CircleHelp size={15} />, t.storage.settings, onSettings)}
          {onInstall && item(<Download size={15} />, t.pwa.install, onInstall)}
          <hr />
          {item(<FileText size={15} />, t.header.demo, onDemo)}
          {item(<FileText size={15} />, t.licenses.title, () => setLicensesOpen(true))}
        </div>
      )}
      {licensesOpen && <Modal title={t.licenses.title} onClose={() => setLicensesOpen(false)} footer={<Button onClick={() => setLicensesOpen(false)}>{t.common.close}</Button>}><p>{t.licenses.libheif}</p><a href="/libheif/LICENSE.txt" target="_blank" rel="noreferrer">{t.licenses.text}</a></Modal>}
    </div>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Modal title={t.shortcuts.title} onClose={onClose} footer={<Button className="primary" onClick={onClose}>{t.common.close}</Button>}>
      <div className="shortcuts">
        {t.shortcuts.groups.map((g) => (
          <section key={g.title}>
            <h5>{g.title}</h5>
            <dl>
              {g.items.map(([k, v]) => (
                <div key={k}><dt>{k.split(/(\+| \/ )/).map((p, i) => (p === '+' || p === ' / ' ? <span key={i}>{p.trim() || '+'}</span> : <kbd key={i}>{p}</kbd>))}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
