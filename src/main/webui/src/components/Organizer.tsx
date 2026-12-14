import { GroupedToolbar, type ToolbarGroup } from './GroupedToolbar';
import { ChoiceRow, EditorToolbar, StableText, Button, Input, Select } from './DesignSystem';
import { pt, en } from '../i18n/messages';
import type { ToolAction } from '../lib/toolRegistry';
import { opensOrganizerDialog } from '../lib/toolLaunch';
import { lazy, Suspense } from 'react';
const TableConversionDialog = lazy(() => import('./TableConversionDialog'));
const ReceiptsDialog = lazy(() => import('./ReceiptsDialog'));
const SmartRenameDialog = lazy(() => import('./SmartRenameDialog'));
const PersonalDataDialog = lazy(() => import('./PersonalDataDialog'));
const DuplicatePagesDialog = lazy(() => import('./DuplicatePagesDialog'));
import { TranslationDialog } from './TranslationDialog';
import { TextConversionDialog } from './TextConversionDialog';
import type { Signature } from '../lib/signatures';
import { EmbeddedImagesDialog } from './EmbeddedImagesDialog';
import { canOpenTool, type EmbedTool } from '../lib/embed';
import { contentBounds, cropHasContent, safeCrop, type PageRect } from '../lib/pageLayout';
import { renderPage } from '../lib/render';
import { ShieldCheck, ScanText } from 'lucide-react';
import { OcrDialog } from './OcrDialog';
import { ArrowDownUp, ArrowLeft, ArrowRight, Copy, Hash, Info, FileDown, FileImage, FilePlus2, FileStack, GripVertical, Merge, EyeOff, PenLine, Plus, Redo2, RotateCcw, RotateCw, Scissors, Undo2, SquareDashed, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import type { ToastFn } from '../App';
import { useI18n } from '../i18n';
import { A4, pageGeom } from '../lib/geometry';
import { isRedact } from '../lib/marks';
import type { Commit } from '../lib/history';
import type { Doc, Sources } from '../lib/types';
import { deletePages, duplicatePages, insertBlank, interleave, movePages, reversePages, rotatePages } from '../lib/workspace';
import { insertionIndex, LONG_PRESS_MS, longPressCancelled } from '../lib/touchReorder';
import { gridWindow } from '../lib/gridWindow';
import { BlankPagesDialog } from './BlankPagesDialog';
import { CropDialog } from './CropDialog';
import { Modal } from './Modal';
import { Thumb } from './Thumb';

interface Props {
  embeddedTool: EmbedTool | null;
  toolbarOnly?: boolean;
  onProtect: () => void;
  onRedact: () => void;
  onEditText: () => void;
  onPrivacy: () => void;
  initialOcrOpen?: boolean;
  initialAction?: ToolAction;
  doc: Doc;
  sources: Sources;
  sigs: Signature[];
  commit: Commit;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  selection: Set<string>;
  setSelection: (s: Set<string>) => void;
  onAddFiles: (files: File[], index?: number) => void;
  onPickFiles: (index?: number) => void;
  onIdCopy: () => void;
  onSplit: () => void;
  onCompress: () => void;
  onBatch: () => void;
  onDecorations: () => void;
  onImages: () => void;
  onOcr: () => void;
  onProperties: () => void;
  onOutline?: () => void;
  onVerify?: () => void;
  onOpenPage: (id: string) => void;
  toast: ToastFn;
}

export function Organizer({ toolbarOnly, onProtect, onRedact, onEditText, onPrivacy, embeddedTool, initialOcrOpen, initialAction, doc, sources, sigs, commit, undo, redo, canUndo, canRedo, selection: sel, setSelection, onAddFiles, onPickFiles, onIdCopy, onSplit, onCompress, onBatch, onDecorations, onImages, onOcr, onProperties, onOutline, onVerify, onOpenPage, toast }: Props) {
  const { t, lang } = useI18n();
  const o = t.organize;
  const [selectMode, setSelectMode] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const touch = useRef<{ id: number; x: number; y: number; active: boolean; timer: ReturnType<typeof setTimeout>; ids: Set<string>; slot: number; frame: number | null } | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => () => { if (touch.current) { clearTimeout(touch.current.timer); if (touch.current.frame !== null) cancelAnimationFrame(touch.current.frame); } }, []);
  // fluxos dos cartões «ferramentas» sem documento aberto: o diálogo do fluxo começa na importação
  const launched = initialAction != null && opensOrganizerDialog(initialAction) ? initialAction : null;
  const [embeddedImagesOpen, setEmbeddedImagesOpen] = useState(launched === 'embeddedImages');
  const [tablesOpen, setTablesOpen] = useState(launched === 'tables');
  const [translationOpen, setTranslationOpen] = useState(launched === 'translate');
  const [textOpen, setTextOpen] = useState(launched === 'text');
  const [receiptsOpen, setReceiptsOpen] = useState(launched === 'receipts');
  const [renameOpen, setRenameOpen] = useState(launched === 'rename');
  const [personalOpen, setPersonalOpen] = useState(launched === 'personalData');
  const [ocrOpen, setOcrOpen] = useState(!!initialOcrOpen || launched === 'ocr');
  const [blankOpen, setBlankOpen] = useState(false);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(launched === 'crop');
  const [anchor, setAnchor] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [gridMetrics, setGridMetrics] = useState({ width: 0, height: 0, top: 0 });
  const [dragging, setDragging] = useState<Set<string> | null>(null);
  const [interleaveOpen, setInterleaveOpen] = useState(false);
  const [reverseBacks, setReverseBacks] = useState(true);
  const dragIds = useRef<Set<string> | null>(null);
  const n = doc.pages.length;
  const signed = new Set(doc.placements.map((p) => p.pageId));
  const redacted = new Set(doc.placements.filter(isRedact).map((p) => p.pageId));
  const deco = !!(doc.decorations?.pageNumbers?.enabled || doc.decorations?.watermark?.enabled);
  const multiSource = new Set(doc.pages.map((p) => p.src)).size > 1;

  const rotate = (delta: number, ids = sel) => commit((d) => rotatePages(d, ids, delta, sources));
  const remove = (ids = sel) => {
    const count = doc.pages.filter((p) => ids.has(p.id)).length;
    if (!count) return;
    commit((d) => deletePages(d, ids));
    toast(t.toast.deleted(count), { label: t.toast.undo, run: undo });
  };
  const addBlank = () => {
    const idxs = doc.pages.map((p, i) => (sel.has(p.id) ? i : -1)).filter((i) => i >= 0);
    const at = idxs.length ? Math.max(...idxs) + 1 : n;
    const neighbour = doc.pages[at - 1] ?? doc.pages[0];
    const g = neighbour ? pageGeom(neighbour, sources) : { width: A4[0], height: A4[1] };
    commit((d) => insertBlank(d, at, g.width, g.height));
  };

  useEffect(() => {
    if (toolbarOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea, dialog, .tour')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); remove(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelection(new Set(doc.pages.map((p) => p.id))); }
      if (e.key === 'Escape') setSelection(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const el = gridRef.current; if (!el) return;
    const update = () => setGridMetrics({ width: el.clientWidth, height: el.clientHeight, top: el.scrollTop });
    const observer = new ResizeObserver(update); observer.observe(el);
    el.addEventListener('scroll', update, { passive: true }); update();
    return () => { observer.disconnect(); el.removeEventListener('scroll', update); };
  }, []);
  const narrow = window.matchMedia('(max-width: 760px)').matches;
  const gap = narrow ? 12 : 18, padding = narrow ? 12 : 22, cardWidth = narrow ? 150 : 172;
  const columns = narrow ? 2 : Math.max(1, Math.floor((gridMetrics.width - padding * 2 + gap) / (cardWidth + gap)));
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const rowHeight = narrow ? 252 : coarse ? 268 : 218;
  const windowed = gridWindow(n + 1, columns, rowHeight, Math.max(0, gridMetrics.top - padding), gridMetrics.height || 800);

  const clickCard = (e: MouseEvent, id: string, i: number) => {
    e.stopPropagation();
    if (e.shiftKey && anchor && doc.pages.some(p => p.id === anchor)) {
      const a = doc.pages.findIndex((p) => p.id === anchor);
      const [lo, hi] = a < i ? [a, i] : [i, a];
      const s = new Set(e.ctrlKey || e.metaKey ? sel : []);
      for (let k = lo; k <= hi; k++) s.add(doc.pages[k].id);
      setSelection(s);
    } else if (selectMode || e.ctrlKey || e.metaKey) {
      const s = new Set(sel);
      if (s.has(id)) s.delete(id); else s.add(id);
      setSelection(s);
      setAnchor(id);
    } else {
      setSelection(new Set([id]));
      setAnchor(id);
    }
  };

  const indexFromEvent = (e: DragEvent) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
    if (!card) return n;
    const i = Number(card.dataset.index);
    const r = card.getBoundingClientRect();
    return Math.min(n, e.clientX < r.left + r.width / 2 ? i : i + 1);
  };
  const onDragOver = (e: DragEvent) => {
    const files = e.dataTransfer.types.includes('Files');
    if (!dragIds.current && !files) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = files ? 'copy' : 'move';
    setDropIndex(indexFromEvent(e));
  };
  const endDrag = () => { dragIds.current = null; setDragging(null); setDropIndex(null); };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const idx = indexFromEvent(e);
    if (dragIds.current) {
      const ids = dragIds.current;
      commit((d) => movePages(d, ids, idx));
    } else if (e.dataTransfer.files.length) {
      onAddFiles([...e.dataTransfer.files], idx);
    }
    endDrag();
  };

  const [moreOpen, setMoreOpen] = useState(false);
  // WCAG 2.5.7: moving pages must not require dragging, so every layout has button/keyboard equivalents.
  const firstSel = doc.pages.findIndex(p => sel.has(p.id)), lastSel = doc.pages.map(p => sel.has(p.id)).lastIndexOf(true);
  const moveEarlier = () => { if (sel.size && firstSel > 0) commit(d => movePages(d, sel, firstSel - 1)); };
  const moveLater = () => { if (sel.size && lastSel < n - 1) commit(d => movePages(d, sel, lastSel + 2)); };
  const groups: ToolbarGroup[] = [
    { label: t.toolbarGroups.file, pt: pt.toolbarGroups.file, en: en.toolbarGroups.file, actions: [
      { label: o.add, run: () => onPickFiles() },
      ...(canOpenTool(embeddedTool, 'idcopy') ? [{ label: t.idCopy.title, run: onIdCopy }] : []),
    ] },
    { label: t.toolbarGroups.pages, pt: pt.toolbarGroups.pages, en: en.toolbarGroups.pages, actions: [
      { label: o.moveLeft, run: moveEarlier, disabled: !sel.size || firstSel <= 0 },
      { label: o.moveRight, run: moveLater, disabled: !sel.size || lastSel >= n - 1 },
      { label: o.rotateLeft, run: () => rotate(-90), disabled: !sel.size },
      { label: o.rotateRight, run: () => rotate(90), disabled: !sel.size },
      { label: o.duplicate, run: () => commit(d => duplicatePages(d, sel)), disabled: !sel.size },
      { label: o.delete, run: () => remove(), disabled: !sel.size, shortcut: toolbarOnly ? undefined : t.shortcuts.groups[1].items[4][0] },
      { label: o.blank, run: addBlank },
      { label: t.duplicatePages.title, run: () => setDuplicatesOpen(true), disabled: n < 2 },
      { label: t.blankPages.title, run: () => setBlankOpen(true) },
      { label: o.reverse, run: () => commit(d => reversePages(d, sel.size > 1 ? sel : undefined)), disabled: n < 2 },
      { label: o.interleave, run: () => setInterleaveOpen(true), disabled: n < 2 },
      { label: t.crop.title, run: () => setCropOpen(true) },
      { label: t.crop.fit, run: () => { const ids = new Set(sel.size ? sel : doc.pages.map(p => p.id)); const enable = doc.pages.some(p => ids.has(p.id) && !p.fitA4); commit(d => ({ ...d, pages: d.pages.map(p => ids.has(p.id) ? { ...p, fitA4: enable } : p) })); }, pressed: doc.pages.filter(p => !sel.size || sel.has(p.id)).every(p => p.fitA4) },
      ...(canOpenTool(embeddedTool, 'split') ? [{ label: o.split, run: onSplit }] : []),
    ] },
    { label: t.toolbarGroups.edit, pt: pt.toolbarGroups.edit, en: en.toolbarGroups.edit, actions: [...(toolbarOnly ? [{ label: t.header.undo, run: undo, disabled: !canUndo, shortcut: t.shortcuts.groups[0].items[0][0] }, { label: t.header.redo, run: redo, disabled: !canRedo, shortcut: t.shortcuts.groups[0].items[1][0] }] : []), ...(canOpenTool(embeddedTool, 'sign') ? [{ label: t.sign.tools.text, run: onEditText }, { label: t.header.sign, run: () => onOpenPage(doc.pages.find(p => sel.has(p.id))?.id ?? doc.pages[0].id) }] : []), { label: o.decorations, run: onDecorations }] },
    { label: t.toolbarGroups.convert, pt: pt.toolbarGroups.convert, en: en.toolbarGroups.convert, actions: [
      ...(!embeddedTool ? [{ label: t.batch.title, run: onBatch }] : []),
      ...(canOpenTool(embeddedTool, 'ocr') ? [{ label: t.ocr.title, run: () => { onOcr(); setOcrOpen(true); } }] : []),
      ...(canOpenTool(embeddedTool, 'compress') ? [{ label: o.compress, run: onCompress }] : []),
      ...(canOpenTool(embeddedTool, 'images') ? [{ label: o.images, run: onImages }] : []),
      ...(!embeddedTool ? [ { label: t.receipts.title, run: () => setReceiptsOpen(true) }, { label: t.smartRename.title, run: () => setRenameOpen(true) }, { label: t.tableConversion.title, run: () => setTablesOpen(true) }, { label: t.translateDocument.title, run: () => setTranslationOpen(true) }, { label: t.textConversion.title, run: () => setTextOpen(true) }, { label: t.embeddedImages.title, run: () => setEmbeddedImagesOpen(true) } ] : []),
    ] },
    { label: t.toolbarGroups.protect, pt: pt.toolbarGroups.protect, en: en.toolbarGroups.protect, actions: [...(canOpenTool(embeddedTool, 'redact') ? [{ label: t.sign.tools.redact, run: onRedact }] : []), ...(!embeddedTool ? [{ label: t.personalData.title, run: () => setPersonalOpen(true) }] : []), { label: t.header.export, run: onProtect }, { label: t.storage.settings, run: onPrivacy }] },
    { label: t.toolbarGroups.tools, pt: pt.toolbarGroups.tools, en: en.toolbarGroups.tools, actions: [{ label: t.properties.title, run: onProperties }, ...(onOutline ? [{ label: t.outline.title, run: onOutline }] : []), ...(onVerify ? [{ label: t.verifySig.title, run: onVerify }] : [])] },
  ];
  const one = sel.size > 0;
  return (
    <div className={toolbarOnly ? "organizer organizer-toolbar-only" : "organizer"}>
      <EditorToolbar>
        <GroupedToolbar groups={groups} more={t.mobile.more} morePt={pt.mobile.more} moreEn={en.mobile.more} label={t.toolbarGroups.label} />
        <div className="organizer-phone-actions">
        <Button className="mobile-only" onClick={undo} disabled={!canUndo} aria-label={t.header.undo}><Undo2 size={16} /></Button>
        <Button className="mobile-only" onClick={redo} disabled={!canRedo} aria-label={t.header.redo}><Redo2 size={16} /></Button>
        <Button className="mobile-only" aria-pressed={selectMode} onClick={() => setSelectMode(!selectMode)}>{o.selectMode}</Button>
        <Button className="mobile-only" disabled={!sel.size || doc.pages.findIndex(p => sel.has(p.id)) <= 0} onClick={() => { const i = doc.pages.findIndex(p => sel.has(p.id)); commit(d => movePages(d, sel, i - 1)); }} aria-label={o.moveLeft}><ArrowLeft size={16} /></Button>
        <Button className="mobile-only" disabled={!sel.size || doc.pages.map(p => sel.has(p.id)).lastIndexOf(true) >= n - 1} onClick={() => { const i = doc.pages.map(p => sel.has(p.id)).lastIndexOf(true); commit(d => movePages(d, sel, i + 2)); }} aria-label={o.moveRight}><ArrowRight size={16} /></Button>
        <label className="mobile-only move-position">{o.moveTo}
          <Select aria-label={o.moveTo} value="" disabled={!sel.size} onChange={e => { const position = Number(e.target.value); if (position > 0) { const remaining = doc.pages.map((p, i) => ({ p, i })).filter(({ p }) => !sel.has(p.id)); const slot = remaining[position - 1]?.i ?? n; commit(d => movePages(d, sel, slot)); } }}>
            <option value="">—</option>{doc.pages.map((p, i) => <option key={p.id} value={i + 1}>{i + 1}</option>)}
          </Select>
        </label>
        <Button onClick={() => onPickFiles()}><FilePlus2 size={16} /> <span className="lbl-text"><StableText pt={pt.organize.add} en={en.organize.add} lang={lang} /></span></Button>
        {canOpenTool(embeddedTool, 'idcopy') && <Button onClick={onIdCopy} title={t.idCopy.title}><FileImage size={16} /> <span className="lbl-text"><StableText pt={pt.idCopy.title} en={en.idCopy.title} lang={lang} /></span></Button>}
        <span className="sep" />
        <span className="group" data-tour="page-actions">
          <Button disabled={!one} onClick={() => rotate(-90)} title={o.rotateLeft} aria-label={o.rotateLeft}><RotateCcw size={16} /></Button>
          <Button disabled={!one} onClick={() => rotate(90)} title={o.rotateRight} aria-label={o.rotateRight}><RotateCw size={16} /></Button>
          <Button disabled={!one} onClick={() => commit((d) => duplicatePages(d, sel))} title={o.duplicate}><Copy size={16} /> <span className="lbl-text"><StableText pt={pt.organize.duplicate} en={en.organize.duplicate} lang={lang} /></span></Button>
          <Button disabled={!one} onClick={() => remove()} title={o.deleteTitle} className="danger-hover"><Trash2 size={16} /> <span className="lbl-text"><StableText pt={pt.organize.delete} en={en.organize.delete} lang={lang} /></span></Button>
        </span>
        <Button onClick={() => setMoreOpen(true)}>{t.mobile.more}</Button>
        {moreOpen && <Modal title={t.mobile.more} onClose={() => setMoreOpen(false)}><div className="organizer-more-menu" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) setMoreOpen(false); }}>
        <h4>{t.toolbarGroups.pages}</h4>
        <span className="group" data-tour="more-actions">
          <Button onClick={addBlank} title={o.blankTitle}><SquareDashed size={16} /> <span className="lbl-text"><StableText pt={pt.organize.blank} en={en.organize.blank} lang={lang} /></span></Button>
          <Button disabled={n < 2} onClick={() => setDuplicatesOpen(true)}><Copy size={16} /> <span className="lbl-text"><StableText pt={pt.duplicatePages.title} en={en.duplicatePages.title} lang={lang} /></span></Button>
          <Button onClick={() => setBlankOpen(true)} title={t.blankPages.title}><Trash2 size={16} /> <span className="lbl-text"><StableText pt={pt.blankPages.title} en={en.blankPages.title} lang={lang} /></span></Button>
          <Button disabled={n < 2} onClick={() => commit((d) => reversePages(d, sel.size > 1 ? sel : undefined))}
            title={sel.size > 1 ? o.reverseSelTitle : o.reverseAllTitle}><ArrowDownUp size={16} /> <span className="lbl-text"><StableText pt={pt.organize.reverse} en={en.organize.reverse} lang={lang} /></span></Button>
          <Button disabled={n < 2} onClick={() => setInterleaveOpen(true)} title={o.interleaveTitle}><Merge size={16} /> <span className="lbl-text"><StableText pt={pt.organize.interleave} en={en.organize.interleave} lang={lang} /></span></Button>
        </span>
        <span className="sep" />
        <Button onClick={() => setCropOpen(true)}><Scissors size={16} /> <span className="lbl-text"><StableText pt={pt.crop.title} en={en.crop.title} lang={lang} /></span></Button>
        <Button onClick={() => { const ids = new Set(sel.size ? sel : doc.pages.map((p) => p.id)); const enable = doc.pages.some((p) => ids.has(p.id) && !p.fitA4); commit((d) => ({ ...d, pages: d.pages.map((p) => ids.has(p.id) ? { ...p, fitA4: enable } : p) })); }} aria-pressed={doc.pages.filter((p) => !sel.size || sel.has(p.id)).every((p) => p.fitA4)}><FileStack size={16} /> <span className="lbl-text"><StableText pt={pt.crop.fit} en={en.crop.fit} lang={lang} /></span></Button>
        {canOpenTool(embeddedTool, 'split') && <Button data-tour="split" onClick={onSplit} title={o.splitTitle}><Scissors size={16} /> <span className="lbl-text"><StableText pt={pt.organize.split} en={en.organize.split} lang={lang} /></span></Button>}
        <h4>{t.toolbarGroups.convert}</h4>
        {!embeddedTool && <Button onClick={onBatch}><FileDown size={16} /> {t.batch.title}</Button>}
        {canOpenTool(embeddedTool, 'ocr') && <Button onClick={() => { onOcr(); setOcrOpen(true); }} title={t.ocr.title}><ScanText size={16} /> <span className="lbl-text"><StableText pt={pt.ocr.title} en={en.ocr.title} lang={lang} /></span></Button>}
        {canOpenTool(embeddedTool, 'compress') && <Button onClick={onCompress} title={o.compressTitle}><FileDown size={16} /> <span className="lbl-text"><StableText pt={pt.organize.compress} en={en.organize.compress} lang={lang} /></span></Button>}
        {canOpenTool(embeddedTool, 'images') && <Button onClick={onImages} title={o.imagesTitle}><FileImage size={16} /> <span className="lbl-text"><StableText pt={pt.organize.images} en={en.organize.images} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setReceiptsOpen(true)}><FileDown size={16} /> <span className="lbl-text"><StableText pt={pt.receipts.title} en={en.receipts.title} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setRenameOpen(true)}><FileDown size={16} /> <span className="lbl-text"><StableText pt={pt.smartRename.title} en={en.smartRename.title} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setTablesOpen(true)}><FileDown size={16} /> <span className="lbl-text"><StableText pt={pt.tableConversion.title} en={en.tableConversion.title} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setTranslationOpen(true)}><ScanText size={16} /> {t.translateDocument.title}</Button>}
        {!embeddedTool && <Button onClick={() => setTextOpen(true)}><ScanText size={16} /> <span className="lbl-text"><StableText pt={pt.textConversion.title} en={en.textConversion.title} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setPersonalOpen(true)}><EyeOff size={16} /> <span className="lbl-text"><StableText pt={pt.personalData.title} en={en.personalData.title} lang={lang} /></span></Button>}
        {!embeddedTool && <Button onClick={() => setEmbeddedImagesOpen(true)}><FileImage size={16} /> <span className="lbl-text"><StableText pt={pt.embeddedImages.title} en={en.embeddedImages.title} lang={lang} /></span></Button>}
        <h4>{t.toolbarGroups.tools}</h4>
        <Button onClick={onDecorations} title={o.decorationsTitle} className={deco ? 'on' : undefined}><Hash size={16} /> <span className="lbl-text"><StableText pt={pt.organize.decorations} en={en.organize.decorations} lang={lang} /></span></Button>
        <Button onClick={onProperties} title={t.properties.title}><Info size={16} /> <span className="lbl-text"><StableText pt={pt.properties.title} en={en.properties.title} lang={lang} /></span></Button>
        {onOutline && <Button onClick={onOutline} title={t.outline.title}><Info size={16} /> <span className="lbl-text"><StableText pt={pt.outline.title} en={en.outline.title} lang={lang} /></span></Button>}
        {onVerify && <Button onClick={onVerify} title={t.verifySig.title}><Info size={16} /> <span className="lbl-text"><StableText pt={pt.verifySig.title} en={en.verifySig.title} lang={lang} /></span></Button>}
        </div></Modal>}
        </div>
        <span className="grow" />
        {toolbarOnly ? <span className="sel-info sign-page-target" role="status"><StableText pt={pt.toolbarGroups.target(doc.pages.findIndex(p => sel.has(p.id)) + 1)} en={en.toolbarGroups.target(doc.pages.findIndex(p => sel.has(p.id)) + 1)} lang={lang} /></span> : <span className="sel-info">
          <StableText pt={sel.size ? pt.organize.selected(sel.size, n) : pt.organize.pages(n)} en={sel.size ? en.organize.selected(sel.size, n) : en.organize.pages(n)} lang={lang} />
          {sel.size > 0 && <Button className="link" title={`${t.common.clear} (${t.shortcuts.groups[1].items[6][0]})`} onClick={() => setSelection(new Set())}><StableText pt={pt.common.clear} en={en.common.clear} lang={lang} /></Button>}
          {sel.size < n && <Button className="link" title={`${t.common.all} (${t.shortcuts.groups[1].items[3][0]})`} onClick={() => setSelection(new Set(doc.pages.map((p) => p.id)))}><StableText pt={pt.common.all} en={en.common.all} lang={lang} /></Button>}
        </span>}
      </EditorToolbar>

      {tablesOpen && <Suspense fallback={null}><TableConversionDialog doc={doc} sources={sources} onClose={() => setTablesOpen(false)} /></Suspense>}
      {receiptsOpen && <Suspense fallback={null}><ReceiptsDialog doc={doc} sources={sources} onClose={() => setReceiptsOpen(false)} /></Suspense>}
      {personalOpen && <Suspense fallback={null}><PersonalDataDialog doc={doc} sources={sources} sigs={sigs} commit={commit} undo={undo} toast={toast} onClose={() => setPersonalOpen(false)} /></Suspense>}
      {renameOpen && <Suspense fallback={null}><SmartRenameDialog doc={doc} sources={sources} onClose={() => setRenameOpen(false)} /></Suspense>}
      {embeddedImagesOpen && <EmbeddedImagesDialog doc={doc} sources={sources} onClose={() => setEmbeddedImagesOpen(false)} />}
      {translationOpen && <TranslationDialog doc={doc} sources={sources} sigs={sigs} onClose={() => setTranslationOpen(false)} />}
      {textOpen && <TextConversionDialog doc={doc} sources={sources} sigs={sigs} onClose={() => setTextOpen(false)} />}
      {ocrOpen && <OcrDialog doc={doc} sources={sources} sigs={sigs} selection={sel} onClose={() => setOcrOpen(false)} />}
      <div className="grid" ref={gridRef} onClick={() => setSelection(new Set())} onDragOver={onDragOver} onDrop={onDrop}
              onPointerMove={(e) => {
                const state = touch.current; if (!state || state.id !== e.pointerId) return;
                if (!state.active) { if (longPressCancelled(state.x, state.y, e.clientX, e.clientY)) { clearTimeout(state.timer); touch.current = null; } return; }
                e.preventDefault(); state.x = e.clientX; state.y = e.clientY;
                const update = () => {
                  if (touch.current !== state) return;
                  const grid = gridRef.current; if (!grid) return;
                  const rect = grid.getBoundingClientRect();
                  if (state.y < rect.top + 50) grid.scrollTop -= 8; else if (state.y > rect.bottom - 50) grid.scrollTop += 8;
                  const card = document.elementFromPoint(state.x, state.y)?.closest<HTMLElement>('[data-index]');
                  if (card && grid.contains(card)) { const r = card.getBoundingClientRect(); state.slot = insertionIndex(Number(card.dataset.index), state.x, r.left, r.width, n); setDropIndex(state.slot); }
                  state.frame = requestAnimationFrame(update);
                };
                if (state.frame === null) update();
              }}
              onPointerUp={(e) => { const state = touch.current; if (!state || state.id !== e.pointerId) return; clearTimeout(state.timer); if (state.frame !== null) cancelAnimationFrame(state.frame); touch.current = null; if (state.active) { suppressClick.current = true; commit(d => movePages(d, state.ids, state.slot)); endDrag(); } }}
              onPointerCancel={() => { const state = touch.current; if (!state) return; clearTimeout(state.timer); if (state.frame !== null) cancelAnimationFrame(state.frame); touch.current = null; endDrag(); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropIndex(null); }}>
        {windowed.before > 0 && <div aria-hidden="true" className="grid-spacer" style={{ height: windowed.before - gap }} />}
        {doc.pages.slice(windowed.start, windowed.end).map((p, offset) => {
          const i = windowed.start + offset;
          const src = p.src !== null ? sources.get(p.src) : null;
          const cls = ['card', sel.has(p.id) && 'selected', dragging?.has(p.id) && 'dragging',
            dropIndex === i && 'drop-before', dropIndex === n && i === n - 1 && 'drop-after'].filter(Boolean).join(' ');
          return (
            <div key={p.id} className={cls} data-index={i} data-tour={i === 0 ? 'first-card' : undefined} draggable title={canOpenTool(embeddedTool, 'sign') ? o.openHint : undefined} role="group" aria-label={t.pageRail.page(i + 1)}
              onClick={(e) => { if (suppressClick.current) { suppressClick.current = false; e.stopPropagation(); return; } clickCard(e, p.id, i); }}
              onPointerDown={(e) => {
                if (e.pointerType !== 'touch' || !(e.target as HTMLElement).closest('.reorder-handle')) return;
                const element = gridRef.current, pointerId = e.pointerId;
                const ids = sel.has(p.id) ? new Set(sel) : new Set([p.id]);
                const state = { id: pointerId, x: e.clientX, y: e.clientY, active: false, ids, slot: i, frame: null as number | null, timer: 0 as unknown as ReturnType<typeof setTimeout> };
                state.timer = setTimeout(() => { if (touch.current !== state) return; state.active = true; setSelection(ids); setDragging(ids); setDropIndex(i); navigator.vibrate?.(20); try { element?.setPointerCapture(pointerId); } catch { /* pointer may have ended */ } }, LONG_PRESS_MS);
                touch.current = state;
              }}
              onDoubleClick={canOpenTool(embeddedTool, 'sign') ? () => onOpenPage(p.id) : undefined}
              onDragStart={(e) => {
                const ids = sel.has(p.id) ? sel : new Set([p.id]);
                if (!sel.has(p.id)) setSelection(ids);
                dragIds.current = ids;
                setDragging(ids);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', 'pages');
              }}
              onDragEnd={endDrag}>
              {sel.has(p.id) && sel.size > 1 && dragging?.has(p.id) && i === doc.pages.findIndex((x) => sel.has(x.id)) && <span className="drag-count">{sel.size}</span>}
              <Button className="card-select" aria-pressed={sel.has(p.id)} aria-label={t.pageRail.page(i + 1)} onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); const only = sel.has(p.id) ? sel : new Set([p.id]); if (!sel.has(p.id)) setSelection(only); const idx = e.key === 'ArrowLeft' ? Math.max(0, doc.pages.findIndex(x => only.has(x.id)) - 1) : doc.pages.map(x => only.has(x.id)).lastIndexOf(true) + 2; commit(d => movePages(d, only, idx)); return; } if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (selectMode) { const next = new Set(sel); if (next.has(p.id)) next.delete(p.id); else next.add(p.id); setSelection(next); } else setSelection(new Set([p.id])); } }} />
              <Button className="reorder-handle mobile-only" aria-label={o.reorderHandle} title={o.reorderHandle} onClick={(e) => { e.stopPropagation(); suppressClick.current = false; }}><GripVertical size={18} /></Button>
              <Thumb page={p} sources={sources} />
              <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                {canOpenTool(embeddedTool, 'sign') && <Button className="mobile-only" title={t.header.sign} aria-label={t.header.sign} onClick={() => onOpenPage(p.id)}><PenLine size={14} /></Button>}
                <Button title={o.rotateLeft} aria-label={o.rotateLeft} onClick={() => rotate(-90, new Set([p.id]))}><RotateCcw size={14} /></Button>
                <Button title={o.rotateRight} aria-label={o.rotateRight} onClick={() => rotate(90, new Set([p.id]))}><RotateCw size={14} /></Button>
                <Button title={o.delete} aria-label={o.delete} className="danger-hover" onClick={() => remove(new Set([p.id]))}><Trash2 size={14} /></Button>
              </div>
              <div className="card-foot">
                <span className="num">{i + 1}</span>
                {signed.has(p.id) && <span className="signed" title={o.hasMarks}><PenLine size={13} /></span>}
                {redacted.has(p.id) && <span className="redacted" title={o.hasRedactions}><EyeOff size={13} /></span>}
                {src ? (
                  multiSource && <span className="src" title={src.name}><i style={{ background: src.color }} /><em>{src.name.replace(/\.pdf$/i, '')}</em></span>
                ) : <span className="src"><FileStack size={12} /> {o.blankPage}</span>}
              </div>
            </div>
          );
        })}
        {windowed.end > n && <Button className="card add-card" onClick={(e) => { e.stopPropagation(); onPickFiles(); }} data-index={n}>
          <Plus size={28} strokeWidth={1.5} />
          <strong>{o.addCard}</strong>
          <span>{o.addCardHint}</span>
        </Button>}
        {windowed.after > 0 && <div aria-hidden="true" className="grid-spacer" style={{ height: windowed.after - gap }} />}
      </div>
      <div className="status-hint"><span>{o.selectHint}</span><span className="status-private"><ShieldCheck size={13} /> {t.privacy.statusNote}</span></div>

      {duplicatesOpen && <Suspense fallback={null}><DuplicatePagesDialog doc={doc} sources={sources} sigs={sigs} onClose={() => setDuplicatesOpen(false)} onRemove={(ids) => { remove(ids); setSelection(new Set()); setDuplicatesOpen(false); }} /></Suspense>}
      {blankOpen && <BlankPagesDialog doc={doc} sources={sources} sigs={sigs} onClose={() => setBlankOpen(false)} onRemove={(ids) => { remove(ids); setSelection(new Set()); setBlankOpen(false); }} />}
      {doc.pages.length > 0 && <CropDialog key={(doc.pages.find((p) => sel.has(p.id)) ?? doc.pages[0]).id} open={cropOpen} page={doc.pages.find((p) => sel.has(p.id)) ?? doc.pages[0]} sources={sources} count={sel.size || n} onClose={() => setCropOpen(false)} onApply={async (m, auto) => {
        const ids = new Set(sel.size ? sel : doc.pages.map(p => p.id));
        const crops = new Map<string, PageRect>(); let skipped = 0;
        for (const p of doc.pages.filter(p => ids.has(p.id))) {
          try {
            const g = pageGeom(p, sources);
            const canvas = await renderPage({ ...p, crop: undefined }, sources, 400 / Math.max(g.width, g.height));
            const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
            const bounds = contentBounds(pixels, canvas.width, canvas.height, 4);
            const content = bounds && { x: bounds.x / canvas.width * g.width, y: bounds.y / canvas.height * g.height, w: bounds.w / canvas.width * g.width, h: bounds.h / canvas.height * g.height };
            if (auto && !content) { skipped++; continue; }
            const rect = auto && content ? safeCrop(g.width, g.height, [content.y, g.width - content.x - content.w, g.height - content.y - content.h, content.x]) : safeCrop(g.width, g.height, m);
            if (content && !cropHasContent(pixels, canvas.width, canvas.height, { x: rect.x / g.width * canvas.width, y: rect.y / g.height * canvas.height, w: rect.w / g.width * canvas.width, h: rect.h / g.height * canvas.height })) { skipped++; continue; }
            crops.set(p.id, rect);
          } catch { skipped++; }
        }
        commit(d => ({ ...d, pages: d.pages.map(p => crops.has(p.id) ? { ...p, crop: crops.get(p.id)! } : p) }));
        setCropOpen(false); if (skipped) toast(t.crop.skipped(skipped));
      }} />}
      {interleaveOpen && (
        <Modal title={t.interleave.title} onClose={() => setInterleaveOpen(false)}
          footer={<>
            <Button onClick={() => setInterleaveOpen(false)}>{t.common.cancel}</Button>
            <Button className="primary" onClick={() => { commit((d) => interleave(d, reverseBacks)); setInterleaveOpen(false); }}>{t.interleave.action}</Button>
          </>}>
          <div className="interleave-demo" aria-hidden>
            <span>1</span><span>2</span><span>3</span><span className="b">3′</span><span className="b">2′</span><span className="b">1′</span>
            <b>→</b>
            <span>1</span><span className="b">1′</span><span>2</span><span className="b">2′</span><span>3</span><span className="b">3′</span>
          </div>
          <p>{t.interleave.p1}</p>
          <p className="muted">{t.interleave.p2}</p>
          <ChoiceRow type="checkbox" checked={reverseBacks} onChange={(e) => setReverseBacks(e.target.checked)}>{t.interleave.reversed}</ChoiceRow>
        </Modal>
      )}
    </div>
  );
}
