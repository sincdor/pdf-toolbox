import { ModalFooter, Sheet } from './DesignSystem';
import { shouldDismissSheet } from '../lib/sheet';
import { useEffect, useId, useRef, type DragEventHandler, type ReactNode } from 'react';

interface Props { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; onDragOver?: DragEventHandler<HTMLDialogElement>; onDrop?: DragEventHandler<HTMLDialogElement> }

export function Modal({ title, onClose, children, footer, wide, onDragOver, onDrop }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const swipe = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const d = ref.current!;
    // P14: devolve o foco ao elemento que abriu o diálogo quando ele fecha.
    // showModal() isola a tabulação; a restauração do foco é o que faltava.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!d.open) d.showModal();
    const viewport = window.visualViewport;
    const updateViewport = () => {
      if (!viewport) return;
      d.style.setProperty('--viewport-height', `${viewport.height}px`);
      d.style.setProperty('--viewport-bottom', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && d.contains(focused)) focused.scrollIntoView({ block: 'nearest' });
    };
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    updateViewport();
    return () => {
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      if (d.open) d.close();
      opener?.focus();
    };
  }, []);
  return (
    <dialog aria-labelledby={titleId} ref={ref} className={wide ? 'modal wide' : 'modal'} onDragOver={onDragOver} onDrop={onDrop} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <Sheet className="sheet-handle" aria-hidden="true" onPointerDown={e => { swipe.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerUp={e => { const start = swipe.current; swipe.current = null; if (start && shouldDismissSheet(e.clientX - start.x, e.clientY - start.y)) onClose(); }} onPointerCancel={() => { swipe.current = null; }}><span /></Sheet>
      <h3 id={titleId}>{title}</h3>
      <div className="modal-body">{children}</div>
      {footer && <ModalFooter>{footer}</ModalFooter>}
    </dialog>
  );
}
