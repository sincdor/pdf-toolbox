import { Input } from './DesignSystem';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useI18n } from '../i18n';
import { kindOf } from '../lib/marks';
import { parsePaneInput, paneResize, paneSizeMode } from '../lib/placementEdit';
import type { PageRect } from '../lib/pageLayout';
import type { Placement } from '../lib/types';

export interface PanePatch { x?: number; y?: number; w?: number; h?: number }

interface Props {
  selected: Placement | null;
  pageNum: number | null;
  bounds: PageRect | null;
  onBox: (patch: PanePatch) => void;
  onFontSize: (size: number) => void;
  /** Variante de estilo: "pane-float" mostra as propriedades sobre as páginas (ecrãs estreitos). */
  className?: string;
}

/** Campo numérico do painel: escreve-se e confirma; fora do foco mostra o valor aplicado. */
function PaneNumber(props: { label: string; value: number; min: number; max: number; onCommit: (value: number) => void }) {
  const shown = Math.round(props.value * 10) / 10;
  const [draft, setDraft] = useState(String(shown));
  const [focused, setFocused] = useState(false);
  const cancelled = useRef(false);
  useEffect(() => { if (!focused) setDraft(String(shown)); }, [shown, focused]);
  const commit = (text: string) => {
    const v = parsePaneInput(text, props.min, props.max);
    if (v === null) { setDraft(String(shown)); return; }
    setDraft(String(Math.round(v * 10) / 10));
    props.onCommit(v);
  };
  // Esc: reverter o rascunho sem aplicar nada; o blur que se segue não pode confirmar.
  const cancel = () => { cancelled.current = true; setDraft(String(shown)); };
  const blur = (e: ReactKeyboardEvent<HTMLInputElement>) => { e.preventDefault(); (e.target as HTMLInputElement).blur(); };
  return (
    <label className="pane-num">
      <span>{props.label}</span>
      <span className="pane-input">
        <Input type="number" min={props.min} max={props.max} value={draft} inputMode="decimal"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (cancelled.current) { cancelled.current = false; setDraft(String(shown)); return; }
            commit(draft);
          }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') blur(e);
            else if (e.key === 'Escape') { cancel(); blur(e); }
          }} />
        <span aria-hidden>pt</span>
      </span>
    </label>
  );
}

/** Propriedades contextuais da marca selecionada (só em ecrãs largos). */
export function PropertiesPane({ selected, pageNum, bounds, onBox, onFontSize, className }: Props) {
  const { t } = useI18n();
  const p = t.editorProps;
  const kind = selected ? kindOf(selected) : null;
  const mode = kind ? paneSizeMode(kind) : null;
  const maxFontSize = kind === 'stamp' ? 60 : 48;
  const minFontSize = kind === 'stamp' ? 10 : 6;
  return (
    <aside className={'prop-pane' + (className ? ' ' + className : '')} aria-label={p.title}>
      <h4>{p.title}</h4>
      {!selected || !bounds || !pageNum || !kind || !mode ? (
        <p className="hint">{p.none}</p>
      ) : (
        <>
          <div className="pane-meta">
            <strong>{t.sign.tools[kind]}</strong>
            <span className="muted">{p.page(pageNum)}</span>
          </div>
          <PaneNumber label={t.createForms.x} value={selected.x}
            min={bounds.x - selected.w / 2} max={bounds.x + bounds.w - selected.w / 2}
            onCommit={(x) => onBox({ x })} />
          <PaneNumber label={t.createForms.y} value={selected.y}
            min={bounds.y - selected.h / 2} max={bounds.y + bounds.h - selected.h / 2}
            onCommit={(y) => onBox({ y })} />
          {mode === 'font' ? (
            <PaneNumber label={t.sign.fontSize} value={selected.fontSize ?? 14}
              min={minFontSize} max={maxFontSize} onCommit={onFontSize} />
          ) : (
            <>
              <PaneNumber label={t.createForms.width} value={selected.w}
                min={6} max={Math.ceil(bounds.w)}
                onCommit={(w) => { const r = paneResize(kind, selected.w, selected.h, 'w', w); if (r) onBox(r); }} />
              {mode === 'box' && <PaneNumber label={t.createForms.height} value={selected.h}
                min={6} max={Math.ceil(bounds.h)}
                onCommit={(h) => { const r = paneResize(kind, selected.w, selected.h, 'h', h); if (r) onBox(r); }} />}
            </>
          )}
          <p className="hint">{t.sign.selectedHint}</p>
        </>
      )}
    </aside>
  );
}
