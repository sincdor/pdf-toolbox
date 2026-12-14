import { Button, Input, Select, SegmentedControl, Textarea } from './DesignSystem';
import { canUseEditorTool, type EmbedTool } from '../lib/embed';
import { Calendar, Check, Copy, EyeOff, FileInput, Eraser, PenLine, Square, Pencil, Shuffle, Sparkles, Stamp, Type, Upload, X, X as Cross } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { Signature } from '../lib/signatures';
import { isBox, isRedact, isSignature, isStamp, isText, STAMP_COLORS, STAMP_PRESETS, STAMP_RGB, type DateFormat, type Tool } from '../lib/marks';
import type { InkColor, InkStyle, Placement, StampColor, TextStyle } from '../lib/types';
import { DrawDialog } from './DrawDialog';
import { Modal } from './Modal';

interface Props {
  embeddedTool: EmbedTool | null;
  flushDraft: RefObject<() => void>;
  sigs: Signature[];
  activeSigId: string | null;
  onSelectSig: (id: string) => void;
  onAddSigImage: (src: HTMLImageElement | HTMLCanvasElement) => void;
  onAddSigFile: (f: File) => void;
  onDeleteSig: (id: string) => void;
  onSampleSig: () => void;
  onAddCentre: () => void;
  ink: InkStyle;
  selected: Placement | null;
  onInk: (k: keyof InkStyle, v: InkStyle[keyof InkStyle]) => void;
  onReseed: () => void;
  onRepeat: () => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  textStyle: TextStyle;
  fontSize: number;
  onText: (text: string, final: boolean) => void;
  onTextStyle: (s: TextStyle) => void;
  onFontSize: (n: number) => void;
  stampText: string;
  stampColor: StampColor;
  stampSize: number;
  onStamp: (patch: { text?: string; color?: StampColor; size?: number }, key?: string) => void;
  dateFmt: DateFormat;
  setDateFmt: (f: DateFormat) => void;
  city: string;
  setCity: (c: string) => void;
  pageCount: number;
  placementCount: number;
  exported: boolean;
  hasForms: boolean;
  hasEditableForms: boolean;
  onClearForm: () => void;
  /** Barra de páginas dentro do painel (ecrãs estreitos): posicionada a seguir às ferramentas. */
  rail?: ReactNode;
  formMode: boolean;
  onFormMode: () => void;
  formCreator: ReactNode;
  existingMode: boolean;
  onExistingMode: () => void;
}

const COLORS: InkColor[] = ['blue', 'black', 'navy', 'gel'];
const SWATCH: Record<InkColor, string> = { blue: '#162a87', black: '#1e1e24', navy: '#0e1e58', gel: '#0c0c0e' };

export function SignaturePanel(p: Props) {
  const { t, lang } = useI18n();
  const s = t.sign;
  const st = s.stamp;
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [drawing, setDrawing] = useState(false);
  const drawingDraft = useRef<HTMLCanvasElement | null>(null);
  const v = p.selected ?? p.ink;
  const done = [p.sigs.length > 0, p.placementCount > 0, p.exported];
  const sel = p.selected;
  const [draft, setDraft] = useState(sel?.text ?? '');
  const draftRef = useRef(draft);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { draftRef.current = sel?.text ?? ''; setDraft(draftRef.current); }, [sel?.id, sel?.text]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flush = (final: boolean) => {
    clearTimeout(timer.current);
    if (draftRef.current !== (sel?.text ?? '') || (final && !draftRef.current.trim())) p.onText(draftRef.current, final);
  };
  p.flushDraft.current = () => { if (sel && isText(sel)) flush(true); };
  const showText = sel ? isText(sel) : p.tool === 'text' || p.tool === 'date';
  const sigTool = !p.existingMode && !p.formMode && p.tool === 'signature';
  const tv = { style: sel?.style ?? p.textStyle, fontSize: sel?.fontSize ?? p.fontSize };
  const TOOLS: { id: Tool; icon: typeof Type }[] = [
    { id: 'signature', icon: PenLine }, { id: 'text', icon: Type }, { id: 'date', icon: Calendar },
    { id: 'check', icon: Check }, { id: 'cross', icon: Cross }, { id: 'stamp', icon: Stamp },
    { id: 'redact', icon: EyeOff }, { id: 'whiteout', icon: Square },
  ];
  const boxKind: 'redact' | 'whiteout' | null = sel ? (isBox(sel) ? (isRedact(sel) ? 'redact' : 'whiteout') : null) : p.tool === 'redact' || p.tool === 'whiteout' ? p.tool : null;
  const stampMode = sel ? isStamp(sel) : p.tool === 'stamp';
  const sv = {
    text: sel && isStamp(sel) ? sel.stampText ?? '' : p.stampText,
    color: sel && isStamp(sel) ? sel.stampColor ?? 'red' : p.stampColor,
    size: sel && isStamp(sel) ? sel.fontSize ?? p.stampSize : p.stampSize,
  };
  const current = done.findIndex((d) => !d);

  const [expanded, setExpanded] = useState(false);

  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const content = <>
      {mobile && <SegmentedControl variant="plain" className="tools" role="radiogroup" aria-label={s.toolsLabel}>
        <Button type="button" role="radio" aria-checked={p.existingMode} className="tool" onClick={() => { p.onExistingMode(); setExpanded(false); }}><Pencil size={17} /><span>{t.existingText.title}</span></Button>
      </SegmentedControl>}
      {p.rail}
      {p.formMode && p.formCreator}

      {sigTool && <ol className="steps">
        {s.steps.map((label, i) => (
          <li key={i} className={done[i] ? 'done' : i === current ? 'current' : ''}>
            <span className="step-dot">{done[i] ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
            <span><strong>{label}</strong>{i === current && <small>{s.stepHints[i]}</small>}</span>
          </li>
        ))}
      </ol>}

      {!p.formMode && <Button type="button" onClick={() => { if (mobile) setExpanded(false); p.onAddCentre(); }}>{s.keyboardAdd}</Button>}
      {sigTool && <section data-tour="sig-create">
        <h4>{s.signatures}</h4>
        <SegmentedControl variant="plain" className="sig-list" role="radiogroup" aria-label={s.signatures}>
          {p.sigs.length === 0 && <div className="muted small" style={{ gridColumn: '1 / -1' }}>{s.none}</div>}
          {p.sigs.map((sig) => (
            <div key={sig.id} className={'sig' + (sig.id === p.activeSigId ? ' active' : '')}><Button type="button" aria-label={s.useSig} role="radio" aria-checked={sig.id === p.activeSigId} tabIndex={sig.id === (p.activeSigId ?? p.sigs[0]?.id) ? 0 : -1} onKeyDown={e => { const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (!delta) return; e.preventDefault(); const index = p.sigs.findIndex(x => x.id === sig.id); const next = p.sigs[(index + delta + p.sigs.length) % p.sigs.length]; p.onSelectSig(next.id); const buttons = e.currentTarget.closest('[role=radiogroup]')?.querySelectorAll<HTMLButtonElement>('[role=radio]'); buttons?.[(index + delta + p.sigs.length) % p.sigs.length]?.focus(); }} onClick={() => p.onSelectSig(sig.id)}>
              <img src={sig.dataUrl} alt="" />
              {sig.id === p.activeSigId && <span className="sig-check"><Check size={11} strokeWidth={3} /></span>}</Button>
              <Button className="x" title={s.deleteSig} aria-label={s.deleteSig} onClick={(e) => { e.stopPropagation(); if (confirm(s.deleteSigConfirm)) p.onDeleteSig(sig.id); }}><X size={12} /></Button>
            </div>
          ))}
        </SegmentedControl>
        <div className="row">
          <Button className={p.sigs.length ? '' : 'primary'} onClick={() => fileRef.current!.click()}><Upload size={15} /> {s.image}</Button>
          <Button className={p.sigs.length ? '' : 'primary'} onClick={() => setDrawing(true)}><Pencil size={15} /> {s.draw}</Button>
        </div>
        {p.sigs.length === 0 && <Button className="link sample" onClick={p.onSampleSig}><Sparkles size={13} /> {s.sample}</Button>}
        <Button type="button" className="mobile-only camera-label" onClick={() => cameraRef.current?.click()}>{t.organize.camera}</Button>
        <Input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onAddSigFile(f); }} />
        <Input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onAddSigFile(f); }} />
        <p className="hint">{s.hint}</p>
      </section>}

      {!p.formMode && p.tool === 'date' && (
        <section>
          <h4>{s.tools.date}</h4>
          <label><span className="lbl">{s.dateFormat}</span>
            <Select value={p.dateFmt} onChange={(e) => p.setDateFmt(e.target.value as DateFormat)}>
              <option value="long">{s.dateLong}</option>
              <option value="short">{s.dateShort}</option>
            </Select>
          </label>
          <label><span className="lbl">{s.city}</span>
            <Input type="text" value={p.city} placeholder={s.cityPlaceholder} onChange={(e) => p.setCity(e.target.value)} />
          </label>
        </section>
      )}

      {!p.formMode && showText && (
        <section>
          <h4>{s.textLabel} {sel && <span className="badge">{s.selectedBadge}</span>}</h4>
          {sel && (
            <label>
              <Textarea rows={2} value={draft} placeholder={s.textPlaceholder}
                onChange={(e) => {
                  draftRef.current = e.target.value; setDraft(e.target.value);
                  clearTimeout(timer.current);
                  timer.current = setTimeout(() => flush(false), 400);
                }}
                onBlur={() => flush(true)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); flush(true); } }} />
            </label>
          )}
          <div className="lbl">{s.fontStyle}</div>
          <SegmentedControl role="radiogroup" aria-label={s.fontStyle}>
            {(['hand', 'typed'] as const).map((st) => (
              <Button key={st} role="radio" aria-checked={tv.style === st} className={tv.style === st ? 'on' : ''}
                onClick={() => p.onTextStyle(st)}>{st === 'hand' ? s.styleHand : s.styleTyped}</Button>
            ))}
          </SegmentedControl>
          <label><span className="lbl">{s.fontSize} <output>{Math.round(tv.fontSize)} pt</output></span>
            <Input type="range" min={6} max={48} value={Math.round(tv.fontSize)} onChange={(e) => p.onFontSize(Number(e.target.value))} />
          </label>
          {sel && <p className="hint">{s.editHint}</p>}
        </section>
      )}

      {!p.formMode && stampMode && (
        <section>
          <h4>{st.title} {sel && <span className="badge">{s.selectedBadge}</span>}</h4>
          <div className="lbl">{st.text}</div>
          <div className="chips">
            {STAMP_PRESETS[lang].map((x) => (
              <Button key={x} type="button" className={'chip' + (sv.text === x ? ' on' : '')} onClick={() => p.onStamp({ text: x })}>{x}</Button>
            ))}
          </div>
          <label>
            <Input type="text" value={sv.text} placeholder={st.custom} maxLength={40} onChange={(e) => p.onStamp({ text: e.target.value }, `stamp:${sel?.id}:text`)} />
          </label>
          <div className="lbl">{st.color}</div>
          <SegmentedControl variant="plain" className="swatches" role="radiogroup" aria-label={st.color}>
            {STAMP_COLORS.map((c) => (
              <Button key={c} role="radio" aria-checked={sv.color === c} title={st.colors[c]} aria-label={st.colors[c]} className={'swatch' + (sv.color === c ? ' on' : '')}
                onClick={() => p.onStamp({ color: c })}><i style={{ background: `rgb(${STAMP_RGB[c].join(',')})` }} /></Button>
            ))}
            <span className="muted small">{st.colors[sv.color]}</span>
          </SegmentedControl>
          <label><span className="lbl">{st.size} <output>{Math.round(sv.size)} pt</output></span>
            <Input type="range" min={10} max={60} value={Math.round(sv.size)} onChange={(e) => p.onStamp({ size: Number(e.target.value) }, `stamp:${sel?.id}:size`)} />
          </label>
          {sel ? (
            <>
              <div className="row"><Button onClick={p.onReseed} title={s.reseedTitle}><Shuffle size={15} /> {s.reseed}</Button></div>
              <div className="row"><Button disabled={p.pageCount < 2} onClick={p.onRepeat} title={s.repeatMarkTitle}><Copy size={15} /> {s.repeatMark}</Button></div>
              <p className="hint">{s.selectedHint}</p>
            </>
          ) : <p className="hint">{st.hint}</p>}
        </section>
      )}

      {!p.formMode && boxKind && (
        <section className={'box-note ' + boxKind}>
          <h4>{s[boxKind].title} {sel && <span className="badge">{s.selectedBadge}</span>}</h4>
          <p className="notice" role="note">{s[boxKind].notice}</p>
          {sel ? (
            <>
              <div className="row"><Button disabled={p.pageCount < 2} onClick={p.onRepeat} title={s.repeatMarkTitle}><Copy size={15} /> {s.repeatMark}</Button></div>
              <p className="hint">{s.selectedHint}</p>
            </>
          ) : <p className="hint">{s[boxKind].hint}</p>}
        </section>
      )}

      {!p.formMode && !stampMode && !boxKind && <section data-tour="ink">
        <h4>{s.ink} {p.selected && <span className="badge">{s.selectedBadge}</span>}</h4>
        <div className="lbl">{s.pen}</div>
        <SegmentedControl variant="plain" className="swatches" role="radiogroup" aria-label={s.pen}>
          {COLORS.map((c) => (
            <Button key={c} role="radio" aria-checked={v.color === c} title={t.ink[c]} aria-label={t.ink[c]} className={'swatch' + (v.color === c ? ' on' : '')}
              onClick={() => p.onInk('color', c)}><i style={{ background: SWATCH[c] }} /></Button>
          ))}
          <span className="muted small">{t.ink[v.color]}</span>
        </SegmentedControl>
        <label><span className="lbl">{s.pressure} <output>{v.pressure}%</output></span>
          <Input type="range" min={0} max={100} value={v.pressure} onChange={(e) => p.onInk('pressure', Number(e.target.value))} />
        </label>
        <label><span className="lbl">{s.variation} <output>{v.variation}%</output></span>
          <Input type="range" min={0} max={100} value={v.variation} onChange={(e) => p.onInk('variation', Number(e.target.value))} />
        </label>
        <label><span className="lbl">{s.tilt} <output>{v.tilt}°</output></span>
          <Input type="range" min={-10} max={10} step={0.5} value={v.tilt} onChange={(e) => p.onInk('tilt', Number(e.target.value))} />
        </label>
        {p.selected ? (
          <>
            <div className="row"><Button onClick={p.onReseed} title={s.reseedTitle}><Shuffle size={15} /> {s.reseed}</Button></div>
            <div className="row"><Button disabled={p.pageCount < 2} onClick={p.onRepeat} title={isSignature(p.selected) ? s.repeatTitle : s.repeatMarkTitle}><Copy size={15} /> {isSignature(p.selected) ? s.repeat : s.repeatMark}</Button></div>
            <p className="hint">{s.selectedHint}</p>
          </>
        ) : <p className="hint">{sigTool ? s.defaultsHint : s.markHint}</p>}
      </section>}

  </>;

  return (
    <aside className={"sidebar" + (expanded ? " expanded" : " collapsed")}>
      <Button className="mobile-only sheet-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? t.organize.toolsCollapse : t.organize.toolsExpand}</Button>
      {p.hasForms && (
        <section className="form-hint" data-tour="form-hint">
          <p><FileInput size={15} /> <span>{s.formHint}</span></p>
          {p.hasEditableForms && <Button onClick={p.onClearForm}><Eraser size={14} /> {s.formClear}</Button>}
        </section>
      )}
      <section className="tool-picker">
        <SegmentedControl variant="plain" className="tools" role="radiogroup" aria-label={s.toolsLabel}>
          {TOOLS.filter(({ id }) => canUseEditorTool(p.embeddedTool, id)).map(({ id, icon: Icon }) => (
            <Button key={id} role="radio" aria-checked={!p.existingMode && !p.formMode && p.tool === id} className={'tool' + (!p.existingMode && !p.formMode && p.tool === id ? ' on' : '')}
              title={s.tools[id]} onClick={() => { p.setTool(id); setExpanded(true); }}>
              <Icon size={17} /><span>{s.tools[id].replace(/ [✓✗]$/, '')}</span>
            </Button>
          ))}
          {<Button role="radio" aria-checked={!p.existingMode && p.formMode} className={'tool' + (p.formMode ? ' on' : '')} onClick={() => { p.onFormMode(); setExpanded(true); }}><FileInput size={17} /><span>{t.createForms.title}</span></Button>}
        </SegmentedControl>
      </section>
      {!p.existingMode && (mobile ? (expanded && <Modal title={p.formMode ? t.createForms.title : s.tools[p.tool]} onClose={() => setExpanded(false)}><div className="sidebar sheet-options">{content}</div></Modal>) : content)}
      {!mobile && <SegmentedControl variant="plain" className="tools" role="radiogroup" aria-label={s.toolsLabel}>
        <Button type="button" role="radio" aria-checked={p.existingMode} className={'tool' + (p.existingMode ? ' on' : '')} onClick={() => { p.onExistingMode(); setExpanded(false); }}><Pencil size={17} /><span>{t.existingText.title}</span></Button>
      </SegmentedControl>}
      {drawing && <DrawDialog draft={drawingDraft.current} onDraft={c => { drawingDraft.current = c; }} onClose={() => setDrawing(false)} onSave={(c) => { p.onAddSigImage(c); drawingDraft.current = null; setDrawing(false); }} />}
    </aside>
  );
}
