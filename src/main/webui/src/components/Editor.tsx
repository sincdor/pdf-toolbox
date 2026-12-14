import { isSafeComparisonSource } from '../lib/compareSafety';
import { editedSource, findExistingRuns, makeContentEdit, type ExistingRun } from '../lib/existingText';
import { AppError, errorText } from '../lib/errors';
import { keyboardPlacement } from '../lib/keyboardPlacement';
import { Button, Input, Textarea, Checkbox } from './DesignSystem';
import type { EmbedTool } from '../lib/embed';
import { Lightbulb, Minus, Plus } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import type { ToastFn } from '../App';
import { useI18n } from '../i18n';
import { INK_COLORS } from '../lib/ink';
import { DEFAULT_BOX_SIZE, DEFAULT_FONT_SIZE, DEFAULT_MARK_SIZE, DEFAULT_STAMP_SIZE, FONT_STACKS, formatDate, isBox, isRedact, isSignature, isStamp, isText, migrateStampDefault, STAMP_PRESETS, type DateFormat, type Tool } from '../lib/marks';
import { fitPageWidth } from '../lib/editorZoom';
import { activePageRootMargin, editorPageTarget } from '../lib/activePage';
import { fitStamp, fitText } from '../lib/textfit';
import { fitPlacement } from '../lib/pageLayout';
import { pageGeom, placementAngle } from '../lib/geometry';
import { pinchAnchor, pinchDist, pinchMid, pinchOwnsTouch, pinchScroll, pinchZoom } from '../lib/pinch';
import type { Commit } from '../lib/history';
import { renderPage, renderQueue } from '../lib/render';
import { renderPlacementInk, type Signature } from '../lib/signatures';
import type { Doc, FormField, FormValue, InkStyle, PageRef, Placement, Sources, StampColor, TextStyle } from '../lib/types';
import { capture, clamp } from '../lib/util';
import { selectEditorTool } from '../lib/editorTool';
import { inlineEditorTop } from '../lib/inlineEditor';
import { touchTapMoved } from '../lib/touchTap';
import { LONG_PRESS_MS, longPressCancelled, canActivateLongPress } from '../lib/touchReorder';
import { clearEditableFormValues, docHasEditableForms, docHasForms } from '../lib/forms';
import { clampPaneBox } from '../lib/placementEdit';
import { addPlacement, movePages, newJitter, newSeed, removePlacements, repeatPlacement, setFormValue, setFormValues, uid, updatePlacement } from '../lib/workspace';
import { snapRect, type NewFormField } from '../lib/createForms';
import { FormCreatorPanel } from './FormCreatorPanel';
import { FormLayer } from './FormLayer';
import { PropertiesPane, type PanePatch } from './PropertiesPane';
import { Modal } from './Modal';
import { PageRail } from './PageRail';
import { SignaturePanel } from './SignaturePanel';

interface Props {
  embeddedTool: EmbedTool | null;
  initialTool?: Tool;
  toolRequest: { tool: 'text' | 'signature' | 'redact' } | null;
  doc: Doc;
  sources: Sources;
  commit: Commit;
  undo: () => void;
  sigs: Signature[];
  renderSigs: Signature[];
  activeSigId: string | null;
  setActiveSigId: (id: string) => void;
  onAddSigImage: (src: HTMLImageElement | HTMLCanvasElement) => void;
  onAddSigFile: (f: File) => void;
  onDeleteSig: (id: string) => void;
  onSampleSig: () => void;
  ink: InkStyle;
  setInk: (i: InkStyle) => void;
  focusPageId: string | null;
  setPageSelection: (selection: Set<string>) => void;
  toast: ToastFn;
  exported: boolean;
  city: string; setCity: (city: string) => void;
  dateFmt: DateFormat; setDateFmt: (format: DateFormat) => void;
}

type Rect = { x: number; y: number; w: number; h: number };
/** Pré-visualização da marca que o clique vai criar. `w` ausente = largura por omissão das assinaturas. */
interface Preview { url: string; aspect: number; w?: number }
interface Editing { id: string; isNew: boolean }

type MarkBase = Pick<Placement, 'kind' | 'sigId' | 'w' | 'h'> & Partial<Pick<Placement, 'text' | 'style' | 'fontSize' | 'stampText' | 'stampColor'>>;

/** Limites do zoom do editor (mesmos valores dos botões ± e do ctrl+roda). */
const ZOOM_MIN = 0.3, ZOOM_MAX = 4;

function textBase(text: string, style: TextStyle, fontSize: number): MarkBase {
  const f = fitText(text, style, fontSize);
  return { kind: 'text', sigId: '', text, style, fontSize, w: f.w, h: f.h };
}

function stampBase(text: string, color: StampColor, fontSize: number): MarkBase {
  const f = fitStamp(text, fontSize);
  return { kind: 'stamp', sigId: '', stampText: text, stampColor: color, fontSize, w: f.w, h: f.h };
}

/** Inclinação de um carimbo novo: nunca fica perfeitamente direito. */
const stampTilt = () => -(2 + Math.random() * 5);

/** Tamanho por omissão de uma assinatura colocada com um clique. */
const defaultWidth = (pageW: number) => Math.min(150, pageW * 0.3);

export function Editor(props: Props) {
  const { t } = useI18n();
  const { doc, sources, commit, sigs, ink, toast, undo } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [existingMode, setExistingMode] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const focusNewMark = useRef<string | null>(null);
  useEffect(() => {
    const id = focusNewMark.current;
    if (!id || !doc.placements.some(p => p.id === id)) return;
    // The mark may mount a few frames later (windowed pages); retry briefly unless
    // the user has moved focus somewhere else meanwhile.
    const origin = document.activeElement;
    let frames = 0, raf = 0;
    const tryFocus = () => {
      if (focusNewMark.current !== id) return;
      if (document.activeElement !== origin && document.activeElement !== document.body) { focusNewMark.current = null; return; }
      const mark = document.getElementById('placement-' + id);
      if (mark) { mark.focus(); if (document.activeElement === mark) { focusNewMark.current = null; return; } }
      if (++frames < 60) raf = requestAnimationFrame(tryFocus); else focusNewMark.current = null;
    };
    raf = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(raf);
  }, [doc.placements]);
  const [activePageId, setActivePageId] = useState<string | null>(() => editorPageTarget(doc.pages.map(p => p.id), props.focusPageId));
  const flushDraft = useRef<() => void>(() => {});
  const select = (id: string | null) => { if (id !== selId) flushDraft.current(); setSelId(id); };
  const selected = doc.placements.find((p) => p.id === selId) ?? null;
  const activeSig = sigs.find((s) => s.id === props.activeSigId) ?? null;
  const { lang } = useI18n();
  const [toolState, setToolState] = useState(() => ({ tool: props.initialTool ?? 'signature' as Tool, formMode: false, formType: null as NewFormField['type'] | null }));
  const { tool, formMode, formType } = toolState;
  const setFormMode = (formMode: boolean) => setToolState(state => ({ ...state, formMode }));
  const setFormType = (formType: NewFormField['type'] | null) => setToolState(state => ({ ...state, formType }));
  const [fieldIndex, setFieldIndex] = useState<number | null>(null);
  const [widgetIndex, setWidgetIndex] = useState(0);
  const [snap, setSnap] = useState(true);
  useEffect(() => { if (props.toolRequest) { setExistingMode(false); setToolState(selectEditorTool(props.toolRequest.tool)); setEditing(null); } }, [props.toolRequest]);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [textStyle, setTextStyle] = useState<TextStyle>('hand');
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const { dateFmt, setDateFmt, city, setCity } = props;
  const [stampText, setStampText] = useState(() => STAMP_PRESETS[lang][0]);
  // mudar de idioma não repõe o estado do editor; só o predefinido ainda não escolhido acompanha o idioma
  const prevLang = useRef(lang);
  useEffect(() => {
    if (prevLang.current === lang) return;
    const from = prevLang.current;
    prevLang.current = lang;
    setStampText((st) => migrateStampDefault(st, from, lang));
  }, [lang]);
  const [stampColor, setStampColor] = useState<StampColor>('red');
  const [stampSize, setStampSize] = useState(DEFAULT_STAMP_SIZE);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [markPreview, setMarkPreview] = useState<Preview | null>(null);

  const dateText = formatDate(new Date(), lang, dateFmt, city);
  const markBase = (): MarkBase | null => {
    switch (tool) {
      case 'text': return textBase(t.sign.defaultText, textStyle, fontSize);
      case 'date': return textBase(dateText, textStyle, fontSize);
      case 'stamp': return stampBase(stampText || ' ', stampColor, stampSize);
      case 'check': case 'cross': return { kind: tool, sigId: '', w: DEFAULT_MARK_SIZE, h: DEFAULT_MARK_SIZE };
      default: return null;
    }
  };

  useEffect(() => {
    if (tool === 'signature') { setMarkPreview(null); return; }
    let alive = true;
    const h = setTimeout(async () => {
      const b = markBase();
      if (!b) { setMarkPreview(null); return; }
      const tmp: Placement = { id: 'preview', pageId: '', ...b, x: 0, y: 0, ...ink, jitter: 0, seed: 7, rot: 0 };
      const c = await renderPlacementInk(tmp, [], Math.min(4, 120 / Math.max(b.w, 1) + 2));
      if (alive && c) setMarkPreview({ url: c.toDataURL('image/png'), aspect: b.h / b.w, w: b.w });
    }, 40);
    return () => { alive = false; clearTimeout(h); };
  }, [tool, ink, textStyle, fontSize, dateText, t, stampText, stampColor, stampSize]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview: Preview | null = tool === 'signature'
    ? (activeSig ? { url: activeSig.dataUrl, aspect: activeSig.h / activeSig.w } : null)
    : markPreview;

  useEffect(() => {
    if (zoom !== null || !doc.pages.length) return;
    const maxW = Math.max(...doc.pages.map((p) => pageGeom(p, sources).width));
    setZoom(clamp((scrollRef.current!.clientWidth - 24) / maxW, 0.2, 1.6));
  }, [zoom, doc.pages, sources]);

  useEffect(() => {
    if (props.focusPageId && zoom) { setActivePageId(props.focusPageId); document.getElementById('ep-' + props.focusPageId)?.scrollIntoView({ block: 'start' }); }
  }, [props.focusPageId, zoom]);

  useEffect(() => {
    const target = editorPageTarget(doc.pages.map(p => p.id), activePageId);
    if (target !== activePageId) setActivePageId(target);
    props.setPageSelection(new Set(target ? [target] : []));
  }, [activePageId, doc.pages, props.setPageSelection]);

  // Página visível nas ligações da barra de páginas: observa o meio do ecrã
  useEffect(() => {
    if (!zoom) return;
    const root = scrollRef.current;
    const els = doc.pages.map((p) => document.getElementById('ep-' + p.id)).filter((el): el is HTMLElement => !!el);
    if (!root || !els.length) return;
    let io: IntersectionObserver | undefined;
    const observe = () => {
      io?.disconnect();
      io = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) setActivePageId((e.target as HTMLElement).id.slice(3));
      }, { root, rootMargin: activePageRootMargin(root.clientHeight) });
      els.forEach((el) => io!.observe(el));
    };
    observe();
    const resize = new ResizeObserver(observe);
    resize.observe(root);
    return () => { resize.disconnect(); io?.disconnect(); };
  }, [zoom, doc.pages]);

  const goToPage = (id: string) => {
    flushDraft.current();
    setActivePageId(id);
    document.getElementById('ep-' + id)?.scrollIntoView({ block: 'start' });
  };

  const removeOne = (id: string) => {
    const gone = doc.placements.find((p) => p.id === id);
    commit((d) => removePlacements(d, (p) => p.id === id));
    setSelId(null);
    setEditing(null);
    toast(gone && isRedact(gone) ? t.sign.redact.removed : gone && !isSignature(gone) ? t.sign.markRemoved : t.sign.removed, { label: t.toast.undo, run: undo });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea, dialog, .tour')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { e.preventDefault(); removeOne(selId); }
      if (e.key === 'Escape') select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const setZoomKeep = (z: number) => {
    const el = scrollRef.current!;
    const rel = el.scrollTop / Math.max(1, el.scrollHeight);
    setZoom(clamp(z, ZOOM_MIN, ZOOM_MAX));
    requestAnimationFrame(() => { el.scrollTop = rel * el.scrollHeight; });
  };

  // P10: pinçar com dois dedos faz zoom no editor (ecrãs táteis).
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; zoom0: number; anchor: { x: number; y: number } } | null>(null);
  const pinchGen = useRef(0);
  // dedos sobre a página: registam-se em frente (capture) para o pinçar ainda
  // funcionar quando o segundo dedo aterra sobre uma marca (cujo down faz stopPropagation)
  const gestureDown = (e: RPE) => {
    if (e.pointerType !== 'touch') return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) pinchGen.current++;
  };
  const gestureMove = (e: RPE) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    if (p.length < 2) return;
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mid = pinchMid(p[0], p[1]);
    if (!pinch.current && zoom) {
      const d0 = pinchDist(p[0], p[1]);
      if (d0 >= 12) {
        pinch.current = { d0, zoom0: zoom, anchor: pinchAnchor({ x: el.scrollLeft, y: el.scrollTop }, mid, { x: rect.left, y: rect.top }, zoom) };
        pinchGen.current++;
        for (const id of pts.current.keys()) capture(el, id);
      }
    }
    const pin = pinch.current;
    if (!pin) return;
    const z = pinchZoom(pin.d0, pin.zoom0, pinchDist(p[0], p[1]), ZOOM_MIN, ZOOM_MAX);
    if (z !== zoom) setZoom(z);
    const s = pinchScroll(pin.anchor, mid, { x: rect.left, y: rect.top }, z);
    requestAnimationFrame(() => { const el2 = scrollRef.current; if (!el2) return; el2.scrollLeft = s.x; el2.scrollTop = s.y; });
  };
  const gestureEnd = (e: RPE) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
  };
  // durante o pinçar, a rolagem nativa fica suspensa; o scroll é mantido pela âncora
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length >= 2 && pinch.current) ev.preventDefault();
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, []);

  const place = (page: PageRef, r: Rect, focus = false) => {
    if (existingMode) return;
    setActivePageId(page.id);
    const g = pageGeom(page, sources);
    const click = r.w < 6 && r.h < 6;
    if (formType) {
      const bounds = page.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
      const size = formType === 'checkbox' || formType === 'radio' ? 20 : formType === 'signature' ? 160 : 120;
      const w = Math.min(bounds.w, click ? size : Math.max(6, r.w)), h = Math.min(bounds.h, click ? (formType === 'signature' ? 40 : formType === 'checkbox' || formType === 'radio' ? 20 : 24) : Math.max(6, r.h));
      let wx = clamp(click ? r.x - w / 2 : r.x, bounds.x, bounds.x + bounds.w - w), wy = clamp(click ? r.y - h / 2 : r.y, bounds.y, bounds.y + bounds.h - h);
      if (snap) { const sn = snapRect({ x: wx, y: wy, w, h }, (doc.newFields ?? []).flatMap(f => f.widgets.filter(x => x.pageId === page.id)), 5); wx = clamp(sn.x, bounds.x, bounds.x + bounds.w - w); wy = clamp(sn.y, bounds.y, bounds.y + bounds.h - h); }
      const widget = { pageId: page.id, x: wx, y: wy, w, h, ...(formType === 'radio' ? { option: '1' } : {}) };
      let name = `field${(doc.newFields?.length ?? 0) + 1}`; while (doc.newFields?.some(f => f.name === name)) name += '_';
      const next: NewFormField = { name, type: formType, required: false, widgets: [widget], ...(formType === 'dropdown' ? { options: ['1', '2'] } : {}) };
      setFieldIndex(doc.newFields?.length ?? 0); setWidgetIndex(0); commit(d => ({ ...d, newFields: [...(d.newFields ?? []), next] })); setFormType(null); return;
    }
    if (formMode) return;
    let base: MarkBase;
    let x: number, y: number;
    if (tool === 'signature') {
      if (!activeSig) { toast(t.sign.needSig); return; }
      const aspect = activeSig.h / activeSig.w;
      let w: number, h: number;
      if (click) {
        w = defaultWidth(g.width); h = w * aspect; x = r.x - w / 2; y = r.y - h / 2;
      } else {
        w = r.w; h = w * aspect;
        if (h > r.h && r.h >= 6) { h = r.h; w = h / aspect; }
        x = r.x + (r.w - w) / 2; y = r.y + (r.h - h) / 2;
      }
      base = { kind: 'signature', sigId: activeSig.id, w, h };
    } else if (tool === 'redact' || tool === 'whiteout') {
      const w = click ? DEFAULT_BOX_SIZE.w : Math.max(6, r.w), h = click ? DEFAULT_BOX_SIZE.h : Math.max(6, r.h);
      base = { kind: tool, sigId: '', w, h };
      x = click ? r.x - w / 2 : r.x; y = click ? r.y - h / 2 : r.y;
    } else {
      const b0 = markBase()!;
      if (b0.kind === 'text') {
        const fs = click ? b0.fontSize! : clamp(r.h / 1.5, 6, 48);
        base = click ? b0 : textBase(b0.text!, b0.style!, fs);
        if (click) { x = r.x - base.w / 2; y = r.y - base.h / 2; } else { x = r.x; y = r.y + (r.h - base.h) / 2; }
      } else if (b0.kind === 'stamp') {
        if (click) {
          base = b0;
          x = r.x - b0.w / 2; y = r.y - b0.h / 2;
        } else {
          const aspect = b0.h / b0.w;
          let w = r.w, h = w * aspect;
          if (h > r.h && r.h >= 6) { h = r.h; w = h / aspect; }
          base = { ...b0, w, h, fontSize: b0.fontSize! * (w / b0.w) };
          x = r.x + (r.w - w) / 2; y = r.y + (r.h - h) / 2;
        }
      } else {
        const sz = click ? b0.w : Math.max(8, Math.min(r.w, r.h));
        base = { ...b0, w: sz, h: sz };
        x = click ? r.x - sz / 2 : r.x + (r.w - sz) / 2; y = click ? r.y - sz / 2 : r.y + (r.h - sz) / 2;
      }
    }
    const fitted = fitPlacement({ ...base, x, y }, page.crop ?? { x: 0, y: 0, w: g.width, h: g.height });
    base = fitted; x = fitted.x; y = fitted.y;
    const p: Placement = { id: uid(), pageId: page.id, ...base, x, y, ...ink, ...(tool === 'stamp' ? { tilt: stampTilt() } : {}), ...(isBox(base) ? { tilt: 0 } : {}), jitter: isBox(base) ? 0 : newJitter(), seed: newSeed(), rot: 0 };
    if (focus && tool !== 'text') focusNewMark.current = p.id;
    commit((d) => addPlacement(d, p));
    select(p.id);
    if (tool === 'text') setEditing({ id: p.id, isNew: true });
  };

  const patchText = (patch: { text?: string; style?: TextStyle; fontSize?: number }, key?: string) => {
    if (!selected || !isText(selected)) return;
    const f = fitText(patch.text ?? selected.text ?? '', patch.style ?? selected.style ?? 'typed', patch.fontSize ?? selected.fontSize ?? DEFAULT_FONT_SIZE);
    const page = doc.pages.find(p => p.id === selected.pageId)!; const g = pageGeom(page, sources);
    const fitted = fitPlacement({ x: selected.x, y: selected.y, w: f.w, h: f.h, fontSize: patch.fontSize ?? selected.fontSize ?? DEFAULT_FONT_SIZE }, page.crop ?? { x: 0, y: 0, w: g.width, h: g.height });
    commit((d) => updatePlacement(d, selected.id, { ...patch, ...fitted }), key);
  };
  const onTextStyle = (st: TextStyle) => { setTextStyle(st); patchText({ style: st }); };
  const onFontSize = (n: number) => { setFontSize(n); patchText({ fontSize: n }, `fs:${selId}`); };
  /** Muda o texto/cor/tamanho do carimbo selecionado (se houver) e os valores para os próximos. */
  const onStamp = (patch: { text?: string; color?: StampColor; size?: number }, key?: string) => {
    if (patch.text !== undefined) setStampText(patch.text);
    if (patch.color) setStampColor(patch.color);
    if (patch.size) setStampSize(patch.size);
    if (!selected || !isStamp(selected)) return;
    const text = patch.text !== undefined ? patch.text : selected.stampText ?? '';
    const f = fitStamp(text || ' ', patch.size ?? selected.fontSize ?? DEFAULT_STAMP_SIZE);
    const cx = selected.x + selected.w / 2, cy = selected.y + selected.h / 2; // mantém o centro
    commit((d) => updatePlacement(d, selected.id, {
      stampText: text, stampColor: patch.color ?? selected.stampColor, fontSize: patch.size ?? selected.fontSize,
      w: f.w, h: f.h, x: cx - f.w / 2, y: cy - f.h / 2,
    }), key);
  };
  const endEdit = (id: string, text: string | null) => {
    const ed = editing;
    setEditing(null);
    const pl = doc.placements.find((x) => x.id === id);
    if (!pl) return;
    if (text === null) { if (ed?.isNew) { commit((d) => removePlacements(d, (x) => x.id === id)); setSelId(null); } return; }
    if (!text.trim()) { commit((d) => removePlacements(d, (x) => x.id === id)); setSelId(null); return; }
    const f = fitText(text, pl.style ?? 'typed', pl.fontSize ?? DEFAULT_FONT_SIZE);
    const page = doc.pages.find(p => p.id === pl.pageId)!; const g = pageGeom(page, sources);
    const fitted = fitPlacement({ x: pl.x, y: pl.y, w: f.w, h: f.h, fontSize: pl.fontSize ?? DEFAULT_FONT_SIZE }, page.crop ?? { x: 0, y: 0, w: g.width, h: g.height });
    commit((d) => updatePlacement(d, id, { text, ...fitted }));
  };
  const onChange = (id: string, r: Rect) => {
    const pl = doc.placements.find((x) => x.id === id);
    const fs = pl && (isText(pl) || isStamp(pl)) && pl.w > 0 ? { fontSize: (pl.fontSize ?? DEFAULT_FONT_SIZE) * (r.w / pl.w) } : {};
    commit((d) => updatePlacement(d, id, { ...r, ...fs }));
  };

  const onInk = (k: keyof InkStyle, v: InkStyle[keyof InkStyle]) => {
    props.setInk({ ...ink, [k]: v });
    if (selected) commit((d) => updatePlacement(d, selected.id, { [k]: v }), `ink:${selected.id}:${k}`);
  };

  const hasForms = docHasForms(doc, sources);
  const onFormChange = (srcId: string, name: string, value: FormValue) =>
    // um só passo de "desfazer" por rajada de escrita no mesmo campo
    commit((d) => setFormValue(d, srcId, name, value), `form:${srcId}:${name}`);
  const clearForm = () => {
    commit((d) => setFormValues(d, clearEditableFormValues(d, sources)));
    toast(t.sign.formCleared, { label: t.toast.undo, run: undo });
  };

  // P9: propriedades contextuais da marca selecionada (painel direito do editor)
  const selPage = selected ? doc.pages.find((pg) => pg.id === selected.pageId) : undefined;
  const selGeom = selPage && selected ? pageGeom(selPage, sources) : null;
  const selBounds = selPage && selGeom ? (selPage.crop ?? { x: 0, y: 0, w: selGeom.width, h: selGeom.height }) : null;
  const paneBox = (patch: PanePatch) => {
    if (!selected || !selBounds) return;
    const box = clampPaneBox({ x: selected.x, y: selected.y, w: selected.w, h: selected.h, ...patch }, selBounds);
    commit((d) => updatePlacement(d, selected.id, box), `pane:${selected.id}`);
  };
  const paneFontSize = (n: number) => {
    if (!selected) return;
    if (isStamp(selected)) onStamp({ size: n }, `pane:stamp:${selected.id}`);
    else patchText({ fontSize: n }, `pane:fs:${selected.id}`);
  };

  const pill = tool !== 'signature' ? (doc.placements.length ? null : t.sign.pillMark) : !sigs.length ? t.sign.pillCreate : !doc.placements.length ? t.sign.pillPlace : null;

  const signedPages = new Set(doc.placements.map((p) => p.pageId));
  const redactedPages = new Set(doc.placements.filter((p) => isRedact(p)).map((p) => p.pageId));

  // P10: no editor estreito, a navegação de páginas vive dentro do painel (barra horizontal)
  const railSheet = (
    <PageRail className="on-sheet" pages={doc.pages} sources={sources} activeId={activePageId}
      signed={signedPages} redacted={redactedPages} onSelectPage={goToPage} />
  );

  return (
    <div className="editor">
      <PageRail pages={doc.pages} sources={sources} activeId={activePageId}
        signed={signedPages} redacted={redactedPages} onSelectPage={goToPage} />
      <SignaturePanel embeddedTool={props.embeddedTool} flushDraft={flushDraft} rail={railSheet} existingMode={existingMode} onExistingMode={() => { setExistingMode(true); setToolState(selectEditorTool('signature')); setEditing(null); select(null); }}
        sigs={sigs} activeSigId={props.activeSigId} onSelectSig={props.setActiveSigId}
        onAddSigImage={props.onAddSigImage} onAddSigFile={props.onAddSigFile} onDeleteSig={props.onDeleteSig} onSampleSig={props.onSampleSig}
        ink={ink} selected={selected} onInk={onInk}
        tool={tool} setTool={(x) => { setExistingMode(false); setToolState(selectEditorTool(x)); setEditing(null); }}
        formMode={formMode} onFormMode={() => { setExistingMode(false); setFormMode(true); select(null); }} formCreator={<FormCreatorPanel doc={doc} commit={commit} formType={formType} setFormType={setFormType} fieldIndex={fieldIndex} setFieldIndex={setFieldIndex} widgetIndex={widgetIndex} setWidgetIndex={setWidgetIndex} snap={snap} setSnap={setSnap} />} textStyle={textStyle} fontSize={fontSize}
        onText={(text, final) => {
          if (final && selected && !text.trim()) { removeOne(selected.id); return; }
          patchText({ text }, `text:${selId}`);
        }} onTextStyle={onTextStyle} onFontSize={onFontSize}
        stampText={stampText} stampColor={stampColor} stampSize={stampSize} onStamp={onStamp}
        dateFmt={dateFmt} setDateFmt={setDateFmt} city={city} setCity={setCity} pageCount={doc.pages.length}
        onAddCentre={() => { const page = doc.pages.find(p => p.id === activePageId) ?? doc.pages[0]; if (page) { const g = pageGeom(page, sources); const b = page.crop ?? { x: 0, y: 0, w: g.width, h: g.height }; place(page, { x: b.x + b.w / 2, y: b.y + b.h / 2, w: 0, h: 0 }, true); } }}
        placementCount={doc.placements.length} exported={props.exported} hasForms={hasForms} hasEditableForms={docHasEditableForms(doc, sources)} onClearForm={clearForm}
        onReseed={() => selected && commit((d) => updatePlacement(d, selected.id, { seed: newSeed(), jitter: newJitter() }))}
        onRepeat={() => {
          if (!selected) return;
          const added = repeatPlacement(doc, selected.id, sources).placements.length - doc.placements.length;
          commit((d) => repeatPlacement(d, selected.id, sources));
          toast(added ? t.sign.placedOn(added) : t.sign.alreadyAll, added ? { label: t.toast.undo, run: undo } : undefined);
        }}
      />
      <div className="editor-main">
        
        {pagesOpen && <Modal title={t.mobile.pages} onClose={() => setPagesOpen(false)}><PageRail className="on-sheet" pages={doc.pages} sources={sources} activeId={activePageId} signed={signedPages} redacted={redactedPages} onMove={(id, slot) => commit(d => movePages(d, new Set([id]), slot))} onSelectPage={(id) => { goToPage(id); setPagesOpen(false); }} /></Modal>}
        <div className="viewer-controls">
        {!formMode && pill && <div className="pill" key={pill}><Lightbulb size={15} /> {pill}</div>}
        <div className="zoom-bar">
          <Button onClick={() => zoom && setZoomKeep(zoom / 1.2)} title={t.sign.zoomOut} aria-label={t.sign.zoomOut}><Minus size={15} /></Button>
          <span>{zoom ? Math.round(zoom * 100) : 100}%</span>
          <Button onClick={() => zoom && setZoomKeep(zoom * 1.2)} title={t.sign.zoomIn} aria-label={t.sign.zoomIn}><Plus size={15} /></Button>
          <Button onClick={() => { if (scrollRef.current && doc.pages.length) { const fit = fitPageWidth(scrollRef.current.clientWidth, doc.pages.map(p => pageGeom(p, sources).width)); if (fit !== null) setZoomKeep(fit); } }}>{t.mobile.fit}</Button>
          <Button onClick={() => setPagesOpen(true)}>{t.mobile.pages}</Button>
        </div>
        </div>
        <div className="pages-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={t.pageRail.label}
          onWheel={(e) => { if (e.ctrlKey && zoom) { e.preventDefault(); setZoomKeep(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }}
          onPointerDown={(e) => { if (e.target === e.currentTarget) select(null); }}
          onPointerDownCapture={gestureDown}
          onPointerMoveCapture={gestureMove}
          onPointerUpCapture={gestureEnd}
          onPointerCancelCapture={gestureEnd}>
          {zoom && doc.pages.map((page, i) => (
            <EditorPage key={page.id} page={page} num={i + 1} total={doc.pages.length} sources={sources} zoom={zoom} first={i === 0}
              doc={doc} commit={commit} existingMode={existingMode} toast={toast} newFields={doc.newFields ?? []} snap={snap} onFieldSelect={(i, j) => { setExistingMode(false); setFormMode(true); setFieldIndex(i); setWidgetIndex(j); setFormType(null); }}
              placements={doc.placements.filter((p) => p.pageId === page.id)} sigs={props.renderSigs} selId={selId} preview={existingMode ? null : preview} canPlace={!existingMode && (!!formType || tool !== 'signature' || !!activeSig)}
              editing={editing} onEditStart={(id) => { select(id); setEditing({ id, isNew: false }); }} onEditEnd={endEdit}
              onSelect={select} onPlace={(r, focus) => place(page, r, focus)}
              onChange={onChange} formValues={page.src ? doc.formValues?.[page.src] : undefined} onFormChange={onFormChange}
              onRemove={removeOne} gestureGen={pinchGen} touchPts={pts} />
          ))}
        </div>
        {/* P10: propriedades da marca em flutuação sobre as páginas (ecrãs estreitos) */}
        {selected && <PropertiesPane className="pane-float" selected={selected}
          pageNum={selPage ? doc.pages.indexOf(selPage) + 1 : null}
          bounds={selBounds} onBox={paneBox} onFontSize={paneFontSize} />}
      </div>
      <PropertiesPane selected={selected} pageNum={selPage ? doc.pages.indexOf(selPage) + 1 : null}
        bounds={selBounds} onBox={paneBox} onFontSize={paneFontSize} />
    </div>
  );
}

interface PageProps {
  doc: Doc; commit: Commit; existingMode: boolean; toast: ToastFn;
  page: PageRef; num: number; total: number; sources: Sources; zoom: number; first: boolean;
  newFields: NewFormField[]; onFieldSelect: (field: number, widget: number) => void; snap: boolean;
  placements: Placement[]; sigs: Signature[]; selId: string | null; preview: Preview | null; canPlace: boolean;
  editing: Editing | null; onEditStart: (id: string) => void; onEditEnd: (id: string, text: string | null) => void;
  onSelect: (id: string | null) => void;
  onPlace: (r: Rect, focus?: boolean) => void;
  onChange: (id: string, r: Rect) => void;
  onRemove: (id: string) => void;
  formValues: Record<string, FormValue> | undefined;
  onFormChange: (srcId: string, name: string, value: FormValue) => void;
  /** Geração do gesto de pinçar: gestos de toque antigos são descartados quando muda. */
  gestureGen: { current: number };
  /** Toques ativos na vista das páginas: com 2+ ativos, arrastar marcas pertence ao pinçar. */
  touchPts: { current: Map<number, { x: number; y: number }> };
}

const NO_FIELDS: FormField[] = [];

const EditorPage = memo(function EditorPage(props: PageProps) {
  const { t } = useI18n();
  const { doc, commit, existingMode, toast, page, num, total, sources, zoom, first, newFields, onFieldSelect, snap, placements, sigs, selId, preview, canPlace, editing, onEditStart, onEditEnd, onSelect, onPlace, onChange, onRemove, formValues, onFormChange, gestureGen, touchPts } = props;
  const g = pageGeom(page, sources);
  const crop = page.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
  const formFields = (page.src !== null && sources.get(page.src)?.fields?.[page.index]) || NO_FIELDS;
  const wrapRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [sel, setSel] = useState<Rect | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const touchStart = useRef<{ id: number; x: number; y: number; point: { x: number; y: number }; moved: boolean; gen: number } | null>(null);

  useEffect(() => {
    const io = new IntersectionObserver(([en]) => { setVisible(en.isIntersecting); }, { rootMargin: '800px' });
    io.observe(wrapRef.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) { setRendered(false); return; }
    const controller = new AbortController();
    const holder = holderRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderQueue(async () => {
      const edits = (doc.contentEdits ?? []).filter(e => e.pageId === page.id);
      if (!page.src || !edits.length) return renderPage(page, sources, zoom * dpr, controller.signal);
      const copy = await editedSource(sources.get(page.src)!, page.index, edits);
      const map = new Map(sources); map.set(page.src, copy.source);
      try { return await renderPage(page, map, zoom * dpr, controller.signal); } finally { copy.release(); }
    }).then((c) => {
      if (controller.signal.aborted || !holder) { c.width = 0; c.height = 0; return; }
      c.className = 'pdfc';
      holder.replaceChildren(c);
      setRendered(true);
    }).catch(() => {});
    return () => {
      controller.abort();
      const canvas = holder?.querySelector('canvas');
      if (canvas) { canvas.width = 0; canvas.height = 0; canvas.remove(); }
    };
  }, [visible, zoom, g.rotation, page, sources, doc.contentEdits]);

  const pt = (e: RPE) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };
  const rectFrom = (a: { x: number; y: number }, b: { x: number; y: number }): Rect =>
    ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

  const gw = preview?.w ?? defaultWidth(g.width);
  const gh = preview ? gw * preview.aspect : 0;

  return (
    <div className={'epage' + (rendered ? '' : ' loading-page')} id={'ep-' + page.id} ref={wrapRef} data-tour={first ? 'first-page' : undefined}
      style={{ width: crop.w * zoom, height: crop.h * zoom, overflow: "hidden" }}>
      <div ref={holderRef} className="holder" />
      {visible && formFields.length > 0 && page.src !== null && (
        <FormLayer fields={formFields} geom={g} offset={crop} zoom={zoom} values={formValues} pageId={page.id}
          onChange={(name, v) => onFormChange(page.src!, name, v)} />
      )}
      <div className={'overlay' + (canPlace ? ' can-place' : '')}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget || e.button !== 0) return;
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          if (e.pointerType === 'touch') {
            // toque de antes de um pinçar: o gesto atual invalida o toque pendente
            if (touchStart.current && touchStart.current.gen !== gestureGen.current) touchStart.current = null;
            if (touchStart.current) { touchStart.current.moved = true; return; }
            touchStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY, point: pt(e), moved: false, gen: gestureGen.current };
            return;
          }
          onSelect(null);
          capture(e.currentTarget, e.pointerId);
          start.current = pt(e);
          setGhost(null);
          setSel(rectFrom(start.current, start.current));
        }}
        onPointerMove={(e) => {
          if (touchStart.current?.id === e.pointerId && touchTapMoved(touchStart.current.x, touchStart.current.y, e.clientX, e.clientY)) touchStart.current.moved = true;
          if (start.current) setSel(rectFrom(start.current, pt(e)));
          else if (preview && e.target === e.currentTarget && e.pointerType !== 'touch') setGhost(pt(e));
          else setGhost(null);
        }}
        onPointerLeave={() => setGhost(null)}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') {
            const touch = touchStart.current;
            if (!touch || touch.id !== e.pointerId) return;
            touchStart.current = null;
            if (touch.gen !== gestureGen.current) return;
            if (!touch.moved && !touchTapMoved(touch.x, touch.y, e.clientX, e.clientY)) {
              onSelect(null);
              onPlace({ x: touch.point.x + crop.x, y: touch.point.y + crop.y, w: 0, h: 0 });
            }
            return;
          }
          if (!start.current) return;
          const r = rectFrom(start.current, pt(e));
          start.current = null;
          setSel(null);
          onPlace({ ...r, x: r.x + crop.x, y: r.y + crop.y });
        }}
        onPointerCancel={() => { touchStart.current = null; start.current = null; setSel(null); }}>
        {canPlace && <Button type="button" className="keyboard-place" onClick={() => onPlace({ x: crop.x + crop.w / 2, y: crop.y + crop.h / 2, w: 0, h: 0 }, true)}>{t.sign.keyboardAdd}</Button>}
        {sel && (
          <div className="selrect" style={{ left: sel.x * zoom, top: sel.y * zoom, width: sel.w * zoom, height: sel.h * zoom }}>
            {preview && sel.w > 6 && <img src={preview.url} alt="" />}
          </div>
        )}
        {ghost && !sel && preview && (
          <img className="ghost" src={preview.url} alt=""
            style={{ left: (ghost.x - gw / 2) * zoom, top: (ghost.y - gh / 2) * zoom, width: gw * zoom, height: gh * zoom }} />
        )}
        {newFields.flatMap((f, i) => f.widgets.map((w, j) => w.pageId === page.id ? <Button key={`${i}:${j}`} type="button" className="new-form-widget" data-field={f.name} data-type={f.type} style={{ position: 'absolute', left: (w.x - crop.x) * zoom, top: (w.y - crop.y) * zoom, width: w.w * zoom, height: w.h * zoom, touchAction: 'none' }}
          onPointerDown={e => {
            e.stopPropagation();
            const start = { x: e.clientX, y: e.clientY, ox: w.x, oy: w.y };
            const target = e.currentTarget;
            try { target.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
            let moved = false;
            const move = (ev: PointerEvent) => {
              const dx = (ev.clientX - start.x) / zoom, dy = (ev.clientY - start.y) / zoom;
              if (!moved && Math.hypot(dx, dy) * zoom < 3) return;
              moved = true;
              const others = newFields.flatMap((nf, a) => nf.widgets.filter((nw, b) => nw.pageId === page.id && !(a === i && b === j)));
              let r = { x: clamp(start.ox + dx, crop.x, crop.x + crop.w - w.w), y: clamp(start.oy + dy, crop.y, crop.y + crop.h - w.h), w: w.w, h: w.h };
              if (snap) { const sn = snapRect(r, others, 5); r = { ...r, x: clamp(sn.x, crop.x, crop.x + crop.w - w.w), y: clamp(sn.y, crop.y, crop.y + crop.h - w.h) }; }
              commit(d => ({ ...d, newFields: (d.newFields ?? []).map((nf, a) => a === i ? { ...nf, widgets: nf.widgets.map((nw, b) => b === j ? { ...nw, x: r.x, y: r.y } : nw) } : nf) }), `drag:${i}:${j}`);
            };
            const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
            target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
          }}
          onClick={e => { e.stopPropagation(); onFieldSelect(i, j); }} title={t.createForms.drag} aria-label={`${t.createForms.select}: ${f.name}`}>{f.name}{w.option ? `: ${w.option}` : ''}</Button> : null))}
        {(visible || editing?.id && placements.some(p => p.id === editing.id)) && placements.map((p) => (
          <PlacementView key={p.id} p={{ ...p, x: p.x - crop.x, y: p.y - crop.y }} zoom={zoom} sigs={sigs} selected={p.id === selId} tabStop={p.id === (placements.some(x => x.id === selId) ? selId : placements[0]?.id)} editing={editing?.id === p.id} onEditStart={() => onEditStart(p.id)} onEditEnd={(tx) => onEditEnd(p.id, tx)} pageW={crop.w} pageH={crop.h}
            onSelect={() => onSelect(p.id)} onCycle={(delta) => { const i = placements.findIndex(x => x.id === p.id); const next = placements[(i + delta + placements.length) % placements.length]; onSelect(next.id); document.getElementById('placement-' + next.id)?.focus(); }} onChange={(r) => onChange(p.id, { ...r, x: r.x + crop.x, y: r.y + crop.y })} onRemove={() => onRemove(p.id)} gestureGen={gestureGen} touchPts={touchPts} />
        ))}
      </div>
      {existingMode && visible && <ExistingTextLayer page={page} sources={sources} doc={doc} zoom={zoom} commit={commit} toast={toast} />}
      <div className="pageno">{num} / {total}</div>
    </div>
  );
});

interface PVProps {
  p: Placement; zoom: number; sigs: Signature[]; selected: boolean; tabStop: boolean; pageW: number; pageH: number;
  editing: boolean; onEditStart: () => void; onEditEnd: (text: string | null) => void;
  onSelect: () => void; onCycle: (delta: number) => void; onChange: (r: Rect) => void; onRemove: () => void;
  gestureGen: { current: number };
  touchPts: { current: Map<number, { x: number; y: number }> };
}

function PlacementView({ p, zoom, sigs, selected, tabStop, editing, onEditStart, onEditEnd, pageW, pageH, onSelect, onCycle, onChange, onRemove, gestureGen, touchPts }: PVProps) {
  const { t } = useI18n();
  const cvRef = useRef<HTMLCanvasElement>(null);
  const placementRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const drag = useRef<{ mode: 'move' | 'resize'; sx: number; sy: number; r: Rect; gen: number } | null>(null);
  const pending = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current.timer); }, []);
  useEffect(() => {
    const el = placementRef.current;
    const preventDragScroll = (event: TouchEvent) => { if (drag.current && event.touches.length === 1) event.preventDefault(); };
    el?.addEventListener('touchmove', preventDragScroll, { passive: false });
    return () => el?.removeEventListener('touchmove', preventDragScroll);
  }, []);
  const [text, setText] = useState(p.text ?? '');
  const finished = useRef(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) return;
    finished.current = false;
    setText(p.text ?? '');
    requestAnimationFrame(() => { taRef.current?.focus(); taRef.current?.select(); });
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const fs = p.fontSize ?? DEFAULT_FONT_SIZE;
  const live = editing ? fitText(text, p.style ?? 'typed', fs) : null;
  const r = live ? { x: p.x, y: p.y, w: live.w, h: live.h } : draft ?? p;
  const finish = (v: string | null) => { if (finished.current) return; finished.current = true; onEditEnd(v); };

  const lastText = useRef(p.text);
  useEffect(() => {
    if (isBox(p)) return;
    let alive = true;
    const textChanged = lastText.current !== p.text;
    lastText.current = p.text;
    const h = setTimeout(async () => {
      const s = zoom * (Math.min(window.devicePixelRatio || 1, 2));
      const scale = Math.min(1, 2400 / (p.w * s));
      const c = await renderPlacementInk(p, sigs, s * scale);
      if (!alive || !cvRef.current) return;
      const cv = cvRef.current;
      if (!c) { cv.getContext('2d')!.clearRect(0, 0, cv.width, cv.height); return; }
      cv.width = c.width; cv.height = c.height;
      cv.getContext('2d')!.drawImage(c, 0, 0);
    }, textChanged ? 250 : 30);
    return () => { alive = false; clearTimeout(h); };
  }, [p.w, p.h, p.sigId, p.kind, p.text, p.stampText, p.stampColor, p.style, p.fontSize, p.color, p.pressure, p.variation, p.seed, zoom, sigs]); // eslint-disable-line react-hooks/exhaustive-deps

  const mountedAt = useRef(Date.now());
  const down = (e: RPE<HTMLDivElement>) => {
    if (e.button !== 0 || editing) return;
    // com já outro dedo na página (o toque atual já se conta no gesto), o novo toque pertence ao pinçar
    if (e.pointerType === 'touch' && pinchOwnsTouch(touchPts.current.size)) return;
    e.stopPropagation();
    const mode = (e.target as HTMLElement).classList.contains('h') ? 'resize' : 'move';
    const element = e.currentTarget, id = e.pointerId, x = e.clientX, y = e.clientY, gen = gestureGen.current;
    const activate = () => {
      onSelect();
      capture(element, id);
      drag.current = { mode, sx: x, sy: y, r: { x: p.x, y: p.y, w: p.w, h: p.h }, gen };
    };
    if (e.pointerType !== 'touch' || mode === 'resize') { activate(); return; }
    const timer = setTimeout(() => {
      if (pending.current?.id !== id || !canActivateLongPress(gen, gestureGen.current, touchPts.current.size)) return;
      pending.current = null;
      activate();
    }, LONG_PRESS_MS);
    pending.current = { id, x, y, timer };
  };
  const move = (e: RPE<HTMLDivElement>) => {
    const wait = pending.current;
    if (wait && (pinchOwnsTouch(touchPts.current.size) || longPressCancelled(wait.x, wait.y, e.clientX, e.clientY))) { clearTimeout(wait.timer); pending.current = null; }
    const d = drag.current;
    if (!d) return;
    // um pinçar começou a meio do arrasto: este toque já não move a marca
    if (d.gen !== gestureGen.current || pinchOwnsTouch(touchPts.current.size)) { drag.current = null; setDraft(null); return; }
    const dx = (e.clientX - d.sx) / zoom, dy = (e.clientY - d.sy) / zoom;
    if (d.mode === 'move') {
      setDraft({ ...d.r, x: clamp(d.r.x + dx, -d.r.w / 2, pageW - d.r.w / 2), y: clamp(d.r.y + dy, -d.r.h / 2, pageH - d.r.h / 2) });
    } else {
      if (isBox(p)) { setDraft({ ...d.r, w: Math.max(6, d.r.w + dx), h: Math.max(6, d.r.h + dy) }); return; }
      const aspect = d.r.h / d.r.w;
      const w = Math.max(15, Math.max(d.r.w + dx, (d.r.h + dy) / aspect));
      setDraft({ ...d.r, w, h: w * aspect });
    }
  };
  const up = (cancelled = false) => {
    if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; }
    if (!cancelled && drag.current && drag.current.gen === gestureGen.current && !pinchOwnsTouch(touchPts.current.size) && draft) onChange(draft);
    drag.current = null;
    setDraft(null);
  };

  // Keep the delete target inside the visible page and away from the resize corner.
  const pageWidthPx = pageW * zoom, pageHeightPx = pageH * zoom;
  const markLeft = r.x * zoom, markTop = r.y * zoom;
  const deleteTop = clamp(markTop - 44, 0, Math.max(0, pageHeightPx - 44));
  const resizeX = (r.x + r.w) * zoom, resizeY = (r.y + r.h) * zoom;
  let deleteLeft = clamp(resizeX - 44, 0, Math.max(0, pageWidthPx - 44));
  if (Math.abs(deleteTop + 22 - resizeY) < 60 && Math.abs(deleteLeft + 22 - resizeX) < 60) {
    deleteLeft = resizeX >= 88 ? clamp(resizeX - 88, 0, Math.max(0, pageWidthPx - 44)) : clamp(resizeX + 16, 0, Math.max(0, pageWidthPx - 44));
  }

  return (
    <div id={"placement-" + p.id} ref={placementRef} className={'placement' + (isBox(p) ? ' box-' + p.kind : '') + (selected ? ' sel' : '') + (draft ? ' moving' : '') + (editing ? ' text-edit' : '')}
      style={{ left: r.x * zoom, top: r.y * zoom, width: r.w * zoom, height: r.h * zoom, transform: isBox(p) ? undefined : `rotate(${placementAngle(p)}deg)` }}
      tabIndex={tabStop ? 0 : -1} role="group" aria-label={t.sign.keyboardMark} onFocus={onSelect}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onRemove(); return; }
        if (e.key === 'Enter' && isText(p)) { e.preventDefault(); onEditStart(); return; }
        const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        const dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!dx && !dy) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) { onCycle(dx || dy); return; }
        onChange(keyboardPlacement(p, pageW, pageH, dx, dy, e.shiftKey, e.altKey));
      }}
      onPointerDown={down} onPointerMove={move} onPointerUp={() => up()} onPointerCancel={() => up(true)}
      onDoubleClick={() => { if (isText(p) && !editing) onEditStart(); }}>
      {!isBox(p) && <canvas ref={cvRef} style={editing ? { visibility: 'hidden' } : undefined} />}
      {editing && (
        <Textarea ref={taRef} className="inline-edit" value={text} spellCheck={false}
          style={{ fontSize: fs * zoom, padding: fs * 0.15 * zoom, fontFamily: FONT_STACKS[p.style ?? 'typed'], color: `rgb(${(INK_COLORS[p.color] ?? INK_COLORS.blue).rgb.join(',')})` }}
          onChange={(e) => setText(e.target.value)} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(text); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
          }}
          onBlur={() => finish(text)} />
      )}
      <div className="h" title={t.sign.resize} />
      <Button className="del" style={{ top: deleteTop - markTop, left: deleteLeft - markLeft, right: "auto" }} title={t.sign.remove} aria-label={t.sign.remove} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); if (Date.now() - mountedAt.current > 400) onRemove(); }}>✕</Button>
    </div>
  );
}

function ExistingTextLayer({ page, sources, doc, zoom, commit, toast }: { page: PageRef; sources: Sources; doc: Doc; zoom: number; commit: Commit; toast: ToastFn }) {
  const { t } = useI18n();
  const [runs, setRuns] = useState<ExistingRun[]>([]);
  const [confirmedSource, setConfirmedSource] = useState<string | null>(null);
  const signedConfirmed = !!page.src && confirmedSource === page.src;
  const [confirmSigned, setConfirmSigned] = useState(false);
  const [selected, setSelected] = useState<ExistingRun | null>(null);
  const [value, setValue] = useState('');
  const [warning, setWarning] = useState('');
  const editorRef = useRef<HTMLDivElement>(null);
  const [editorHeight, setEditorHeight] = useState(0);
  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const measure = () => setEditorHeight(editor.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(editor);
    return () => observer.disconnect();
  }, [selected, warning]);
  const g = pageGeom(page, sources), crop = page.crop ?? { x: 0, y: 0, w: g.width, h: g.height };
  const source = page.src ? sources.get(page.src) : undefined;
  const sensitive = !!source && !isSafeComparisonSource(source, doc, sources);
  useEffect(() => {
    let alive = true;
    setRuns([]); setSelected(null);
    if (page.src && !sensitive) findExistingRuns(source!, page.index, g.rotation, false, signedConfirmed).then(r => { if (alive) setRuns(r); }).catch(() => { if (alive) toast(errorText(new AppError(t => t.existingText.failed), t)); });
    return () => { alive = false; };
  }, [page, sources, g.rotation, sensitive, signedConfirmed]);
  const save = async () => {
    if (!selected?.edit) return;
    const edit = await makeContentEdit(selected.edit, page.id, value);
    if (edit && signedConfirmed) edit.signedConfirmed = true;
    if (!edit) { setWarning(errorText(new AppError(t => t.existingText.missing), t)); return; }
    if (edit.replacementAdvance > (edit.visibleAdvance ?? edit.originalAdvance)) toast(t.existingText.overflow);
    commit(d => ({ ...d, contentEdits: [...(d.contentEdits ?? []).filter(e => !(e.pageId === page.id && e.start === edit.start && JSON.stringify(e.formPath ?? []) === JSON.stringify(edit.formPath ?? []))), edit] }));
    setSelected(null); setWarning('');
  };
  return <>
    {confirmSigned && <Modal title={t.existingText.title} onClose={() => setConfirmSigned(false)}><p>{t.existingText.signed}</p><Button onClick={() => { setConfirmedSource(page.src); setConfirmSigned(false); }}>{t.existingText.confirmSigned}</Button> <Button onClick={() => setConfirmSigned(false)}>{t.existingText.cancel}</Button></Modal>}
    <div className="existing-text-layer" aria-label={t.existingText.title}>
    {sensitive && <p role="note">{t.existingText.sensitive}</p>}
    {!sensitive && runs.map((run, i) => {
      const current = doc.contentEdits?.find(e => e.pageId === page.id && e.start === run.edit?.start && JSON.stringify(e.formPath ?? []) === JSON.stringify(run.edit?.formPath ?? []));
      const reason = run.reason ? t.existingText[run.reason] : undefined;
      return <Button type="button" key={i} className={'existing-run' + (reason ? ' unsupported' : '')} style={{ left: (run.x-crop.x)*zoom, top: (run.y-crop.y)*zoom, width: Math.max(10,run.width*zoom), height: Math.max(12,run.height*zoom) }} title={reason ?? t.existingText.title} aria-label={`${current?.text ?? run.text}: ${reason ?? t.existingText.title}`} onClick={() => { if (run.reason === 'signed') { setConfirmSigned(true); return; } if (reason) { toast(reason); return; } setSelected(run); setValue(current?.text ?? run.text); setWarning(''); }} />;
    })}
    {selected && !sensitive && <div ref={editorRef} className="existing-editor" style={{ left: Math.max(0, Math.min((selected.x-crop.x)*zoom, crop.w*zoom - Math.min(Math.max(120, selected.width*zoom), crop.w*zoom))), top: inlineEditorTop((selected.y-crop.y)*zoom, crop.h*zoom, editorHeight), width: Math.min(Math.max(120, selected.width*zoom), crop.w*zoom) }}>
      <Input autoFocus aria-label={t.existingText.title} value={value} onChange={e => { setValue(e.target.value); setWarning(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void save(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSelected(null); } }} />
      {warning && <span role="alert">{warning}</span>}
    </div>}
    </div>
  </>;
}
