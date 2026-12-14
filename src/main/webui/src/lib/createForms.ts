import { degrees, PDFDict, PDFHexString, PDFName, PDFString, rgb, type PDFDocument, type PDFPage } from 'pdf-lib';
import { cropToPdf, type PageRect } from './pageLayout';
import type { Box } from './types';

/** A widget is positioned in displayed page coordinates, before cropping. */
export interface NewFormWidget extends PageRect {
  pageId: string;
  /** Unique within a radio group. */
  option?: string;
}

export interface NewFormField {
  name: string;
  type: NewFieldType;
  required: boolean;
  widgets: NewFormWidget[];
  options?: string[];
  /** Initial value: text/date string, checkbox state, or the selected radio/dropdown option. */
  defaultValue?: string | boolean;
  /** Font size in points; absent or 0 = automatic. */
  fontSize?: number;
  /** Text fields only. */
  maxLength?: number;
}

export type NewFieldType = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'date' | 'signature';
export const NEW_FIELD_TYPES: readonly NewFieldType[] = ['text', 'checkbox', 'radio', 'dropdown', 'date', 'signature'];
export const DATE_FORMAT = 'yyyy-mm-dd';

type Rect = Pick<NewFormWidget, 'x' | 'y' | 'w' | 'h'>;
/** Snap a rectangle to a grid and then to nearby edges/centres of other rectangles. */
export function snapRect(r: Rect, others: Rect[], grid: number, threshold = 4): Rect {
  const snapGrid = (v: number) => grid > 0 ? Math.round(v / grid) * grid : v;
  let { x, y } = r;
  x = snapGrid(x); y = snapGrid(y);
  const pick = (value: number, size: number, targets: number[]) => {
    let best = value, bestD = threshold + 1e-9;
    for (const t of targets) for (const off of [0, size / 2, size]) { const d = Math.abs(value + off - t); if (d < bestD) { bestD = d; best = t - off; } }
    return best;
  };
  x = pick(x, r.w, others.flatMap(o => [o.x, o.x + o.w / 2, o.x + o.w]));
  y = pick(y, r.h, others.flatMap(o => [o.y, o.y + o.h / 2, o.y + o.h]));
  return { ...r, x: Math.max(0, x), y: Math.max(0, y) };
}

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
/** Align rectangles to the first one (the anchor). */
export function alignRects<T extends Rect>(rects: T[], mode: AlignMode): T[] {
  const a = rects[0];
  if (!a) return rects;
  return rects.map((r, i) => i === 0 ? r : mode === 'left' ? { ...r, x: a.x } : mode === 'right' ? { ...r, x: a.x + a.w - r.w }
    : mode === 'center' ? { ...r, x: a.x + (a.w - r.w) / 2 } : mode === 'top' ? { ...r, y: a.y } : mode === 'bottom' ? { ...r, y: a.y + a.h - r.h } : { ...r, y: a.y + (a.h - r.h) / 2 });
}

/** Reading order (top to bottom, then left to right) of fields by their first widget. */
export function readingOrder(fields: NewFormField[]): NewFormField[] {
  const first = (f: NewFormField) => f.widgets[0];
  return fields.map((f, i) => ({ f, i })).sort((a, b) => (a.f.widgets[0].pageId === b.f.widgets[0].pageId ? 0 : a.i - b.i) || (Math.abs(first(a.f).y - first(b.f).y) > 4 ? first(a.f).y - first(b.f).y : first(a.f).x - first(b.f).x) || a.i - b.i).map(e => e.f);
}


export function validateNewFields(fields: NewFormField[]): boolean {
  const names = new Set<string>();
  for (const field of fields) {
    // A dot has structural meaning in AcroForm names; disallow ambiguous hierarchies.
    if (!field.name.trim() || field.name !== field.name.trim() || field.name.includes('.') || names.has(field.name)) return false;
    names.add(field.name);
    if (!NEW_FIELD_TYPES.includes(field.type) || typeof field.required !== 'boolean' || !field.widgets.length) return false;
    if (field.type !== 'radio' && field.widgets.length !== 1) return false;
    if (field.widgets.some(w => !w.pageId || ![w.x, w.y, w.w, w.h].every(Number.isFinite) || w.x < 0 || w.y < 0 || w.w <= 0 || w.h <= 0)) return false;
    if (field.type === 'radio') {
      const options = field.widgets.map(w => w.option);
      if (options.some(v => !v?.trim()) || new Set(options).size !== options.length) return false;
    }
    if (field.fontSize !== undefined && (!Number.isFinite(field.fontSize) || field.fontSize < 0 || field.fontSize > 144)) return false;
    if (field.maxLength !== undefined && ((field.type !== 'text' && field.type !== 'date') || !Number.isInteger(field.maxLength) || field.maxLength < 1 || field.maxLength > 65535)) return false;
    const dv = field.defaultValue;
    if (dv !== undefined) {
      if (field.type === 'checkbox' ? typeof dv !== 'boolean' : typeof dv !== 'string' || field.type === 'signature') return false;
      if ((field.type === 'text' || field.type === 'date') && field.maxLength !== undefined && (dv as string).length > field.maxLength) return false;
      if (field.type === 'radio' && dv !== '' && !field.widgets.some(w => w.option === dv)) return false;
      if (field.type === 'dropdown' && dv !== '' && !field.options?.includes(dv as string)) return false;
    }
    if (field.type === 'dropdown' && (!field.options?.length || field.options.some(v => !v.trim()) || new Set(field.options).size !== field.options.length)) return false;
  }
  return true;
}

export interface FormPageTarget { page: PDFPage; box: Box; rotation: number }

export interface AddFieldsOptions {
  /** Draw the fields into the page content instead of leaving interactive widgets. */
  flatten?: boolean;
}

const JS = (code: string) => PDFString.of(code);

/** Add real AcroForm widgets to an already composed PDF. Throws before writing on invalid input. */
export function addNewFormFields(pdf: PDFDocument, fields: NewFormField[], targets: Map<string, FormPageTarget>, opts: AddFieldsOptions = {}): void {
  if (!validateNewFields(fields) || fields.some(f => f.widgets.some(w => !targets.has(w.pageId)))) throw new Error('Invalid form fields');
  const form = pdf.getForm();
  if (fields.some(f => form.getFields().some(existing => existing.getName() === f.name))) throw new Error('Duplicate form field');
  const ctx = pdf.context;
  const tabbed = new Set<PDFPage>();
  for (const f of fields) {
    const geometry = f.widgets.map(widget => {
      const target = targets.get(widget.pageId)!;
      const [x0, y0, x1, y1] = cropToPdf(widget, target.box, target.rotation);
      const rotation = ((target.rotation % 360) + 360) % 360;
      const w = x1 - x0, h = y1 - y0;
      return { widget, target, bounds: [x0, y0, x1, y1] as const, options: { x: rotation === 90 || rotation === 180 ? x1 : x0, y: rotation === 180 || rotation === 270 ? y1 : y0, width: rotation % 180 ? h : w, height: rotation % 180 ? w : h, rotate: degrees(rotation), borderWidth: opts.flatten ? 1 : 0, borderColor: rgb(0.35, 0.35, 0.35), backgroundColor: rgb(0.94, 0.96, 1) } };
    });
    if (f.type === 'signature') {
      for (const { target, bounds, options } of geometry) {
        if (opts.flatten) {
          target.page.drawRectangle({ x: bounds[0], y: bounds[1], width: bounds[2] - bounds[0], height: bounds[3] - bounds[1], borderColor: rgb(0.35, 0.35, 0.35), borderWidth: 1, borderDashArray: [4, 3] });
          continue;
        }
        const dict = ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFHexString.fromText(f.name), F: 4, Ff: f.required ? 2 : 0,
          Rect: [bounds[0], bounds[1], bounds[2], bounds[3]], P: target.page.ref, MK: ctx.obj({ R: ((options.rotate.angle % 360) + 360) % 360, BC: [0.35, 0.35, 0.35] }) });
        const ref = ctx.register(dict);
        form.acroForm.addField(ref);
        target.page.node.addAnnot(ref);
        tabbed.add(target.page);
      }
      continue;
    }
    const field = f.type === 'text' || f.type === 'date' ? form.createTextField(f.name)
      : f.type === 'checkbox' ? form.createCheckBox(f.name)
      : f.type === 'radio' ? form.createRadioGroup(f.name) : form.createDropdown(f.name);
    if (f.required) field.enableRequired();
    if (f.type === 'dropdown' && 'addOptions' in field) field.addOptions(f.options!);
    for (const { widget, target, options } of geometry) {
      if (f.type === 'radio' && 'addOptionToPage' in field) field.addOptionToPage(widget.option!, target.page, options);
      else if ('addToPage' in field) field.addToPage(target.page, options);
      tabbed.add(target.page);
    }
    if ('setFontSize' in field && f.fontSize !== undefined) field.setFontSize(f.fontSize);
    if ('setMaxLength' in field && f.maxLength !== undefined) field.setMaxLength(f.maxLength);
    const dv = f.defaultValue;
    if ('setText' in field && typeof dv === 'string' && dv) field.setText(dv);
    if ('check' in field && dv === true) field.check();
    if ('select' in field && typeof dv === 'string' && dv) field.select(dv);
    if (f.type === 'date') {
      const actions = ctx.obj({ F: ctx.obj({ S: 'JavaScript', JS: JS(`AFDate_FormatEx("${DATE_FORMAT}");`) }), K: ctx.obj({ S: 'JavaScript', JS: JS(`AFDate_KeystrokeEx("${DATE_FORMAT}");`) }) });
      field.acroField.dict.set(PDFName.of('AA'), actions);
    }
  }
  // Annotation order is the tab order; ask viewers to follow it.
  for (const page of tabbed) page.node.set(PDFName.of('Tabs'), PDFName.of('S'));
  if (opts.flatten) {
    form.updateFieldAppearances();
    if (form.getFields().length) form.flatten();
    // Make sure no widget annotation of ours survives on the pages.
    for (const page of tabbed) {
      const annots = page.node.Annots();
      if (!annots) continue;
      for (let i = annots.size() - 1; i >= 0; i--) {
        const dict = ctx.lookupMaybe(annots.get(i), PDFDict);
        if (!dict || dict.get(PDFName.of('Subtype')) === PDFName.of('Widget')) annots.remove(i);
      }
    }
  }
}

/**
 * Dropdown options are edited one per line, so a trailing or doubled line break leaves empty entries (and a pasted
 * list can repeat entries). They are not meaningful options: drop them before export or backup instead of failing.
 */
export function normalizeFields(fields: NewFormField[]): NewFormField[] {
  return fields.map(f => f.type !== 'dropdown' || !f.options ? f : sanitizeField({ ...f, options: [...new Set(f.options.filter(o => o.trim()))] }));
}

/** First problem the user must fix before the created fields can be exported, if any. */
export function fieldIssue(fields: NewFormField[]): 'name' | 'duplicate' | 'options' | 'size' | null {
  const names = new Set<string>();
  for (const f of normalizeFields(fields)) {
    if (!f.name.trim() || f.name !== f.name.trim() || f.name.includes('.')) return 'name';
    if (names.has(f.name)) return 'duplicate';
    names.add(f.name);
    if (f.widgets.some(w => ![w.x, w.y, w.w, w.h].every(Number.isFinite) || w.x < 0 || w.y < 0 || w.w <= 0 || w.h <= 0)) return 'size';
    if (f.type === 'dropdown' && !f.options?.length) return 'options';
    if (f.type === 'radio' && (f.widgets.some(w => !w.option?.trim()) || new Set(f.widgets.map(w => w.option)).size !== f.widgets.length)) return 'options';
  }
  return validateNewFields(normalizeFields(fields)) ? null : 'options';
}

/** Drops a default value that an edit (renamed option, shorter max length) made invalid. */
export function sanitizeField(f: NewFormField): NewFormField {
  const dv = f.defaultValue;
  if (dv === undefined) return f;
  const ok = f.type === 'checkbox' ? typeof dv === 'boolean'
    : f.type === 'signature' || typeof dv !== 'string' ? false
    : (f.type === 'text' || f.type === 'date') ? f.maxLength === undefined || dv.length <= f.maxLength
    : dv === '' || (f.type === 'radio' ? f.widgets.some(w => w.option === dv) : !!f.options?.includes(dv));
  if (ok) return f;
  const { defaultValue: _drop, ...rest } = f; void _drop;
  return rest;
}
