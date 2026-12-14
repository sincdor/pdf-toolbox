import { PDFCheckBox, PDFArray, PDFDict, PDFDocument, PDFDropdown, PDFField, PDFOptionList, PDFRadioGroup, PDFName, PDFTextField, StandardFonts, type PDFFont, type PDFForm } from 'pdf-lib';
import { sanitizeText } from './marks';
import type { Box, Doc, FormField, FormValue, Sources } from './types';

/** Problema ao preencher/fixar um campo: o campo é ignorado, a exportação continua. */
export interface FormWarning { field: string; kind: 'skipped' | 'replaced' | 'flatten' }

type Values = Record<string, FormValue>;

// ---------- deteção (a partir das anotações do pdf.js) ----------

/** Subconjunto das anotações do pdf.js (`page.getAnnotations()`) de que precisamos. */
export interface RawAnnotation {
  subtype?: string;
  fieldName?: string;
  fieldType?: string;
  rect?: number[];
  fieldValue?: unknown;
  options?: { exportValue?: string; displayValue?: string }[];
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  combo?: boolean;
  exportValue?: unknown;
  buttonValue?: unknown;
  readOnly?: boolean;
  multiLine?: boolean;
  maxLen?: number | null;
  annotationFlags?: number;
}

const str = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : v == null ? '' : String(v));

/** Converte as anotações de uma página nos descritores de campos que a aplicação usa. */
export function parseWidgets(annots: RawAnnotation[]): FormField[] {
  const out: FormField[] = [];
  for (const a of annots) {
    if (a.subtype !== 'Widget' || !a.fieldName || !a.rect || a.rect.length < 4) continue;
    if ((a.annotationFlags ?? 0) & 2) continue; // oculto
    const [ax, ay, bx, by] = a.rect;
    const rect: Box = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
    if (rect[2] - rect[0] < 2 || rect[3] - rect[1] < 2) continue;
    const base = { name: a.fieldName, rect, readOnly: !!a.readOnly };
    if (a.fieldType === 'Tx') {
      const v = a.fieldValue;
      out.push({ ...base, type: 'text', value: Array.isArray(v) ? v.join('\n') : str(v), multiLine: !!a.multiLine, maxLen: a.maxLen && a.maxLen > 0 ? a.maxLen : undefined });
    } else if (a.fieldType === 'Btn') {
      if (a.pushButton) continue;
      if (a.checkBox) {
        const fv = str(a.fieldValue);
        const on = str(a.exportValue);
        out.push({ ...base, type: 'checkbox', value: fv !== '' && fv !== 'Off' && (on === '' || fv === on) });
      } else if (a.radioButton) {
        const fv = str(a.fieldValue);
        out.push({ ...base, type: 'radio', value: fv === 'Off' ? '' : fv, buttonValue: str(a.buttonValue) });
      }
    } else if (a.fieldType === 'Ch') {
      const opts = (a.options ?? []).map((o) => ({ ex: o.exportValue ?? o.displayValue ?? '', disp: o.displayValue ?? o.exportValue ?? '' }));
      const fv = str(a.fieldValue);
      const hit = opts.find((o) => o.ex === fv || o.disp === fv);
      out.push({ ...base, type: 'choice', value: hit ? hit.disp : fv, options: opts.map((o) => o.disp), combo: !!a.combo });
    }
  }
  return out;
}

/** Valor mostrado/exportado de um campo: o que o utilizador preencheu, ou o que o PDF já trazia. */
export function fieldValueOf(field: FormField, values?: Values): FormValue {
  const v = values?.[field.name];
  if (v === undefined) return field.value;
  return field.type === 'checkbox' ? v === true : String(v === true ? '' : v);
}

/** Valores que deixam todos os campos vazios (limpar o formulário). */
export function clearedValues(fields: FormField[]): Values {
  const out: Values = {};
  for (const f of fields) if (!f.readOnly) out[f.name] = f.type === 'checkbox' ? false : '';
  return out;
}

export const sourceHasFields = (s: { fields?: FormField[][] } | undefined) => !!s?.fields?.some((p) => p.length > 0);

/** Alguma página do documento vem de uma origem com campos de formulário? */
export function docHasForms(doc: Pick<Doc, 'pages'>, sources: Sources): boolean {
  return doc.pages.some((p) => p.src !== null && (sources.get(p.src)?.fields?.[p.index]?.length ?? 0) > 0);
}

/** Há campos editáveis nas páginas presentes e numa origem que possa ser exportada com alterações? */
export function docHasEditableForms(doc: Pick<Doc, 'pages'>, sources: Sources): boolean {
  return doc.pages.some((p) => p.src !== null && !sources.get(p.src)?.encrypted
    && !!sources.get(p.src)?.fields?.[p.index]?.some((f) => !f.readOnly));
}

/** Campos editáveis das páginas do documento, por origem. */
export function clearAllValues(doc: Pick<Doc, 'pages'>, sources: Sources): Record<string, Values> {
  const out: Record<string, Values> = {};
  for (const p of doc.pages) {
    if (p.src === null) continue;
    const source = sources.get(p.src);
    if (source?.encrypted) continue;
    const fields = source?.fields?.[p.index];
    if (fields?.length) {
      const cleared = clearedValues(fields);
      if (Object.keys(cleared).length) out[p.src] = { ...out[p.src], ...cleared };
    }
  }
  return out;
}

/** Limpa apenas valores editáveis, preservando os restantes valores já guardados. */
export function clearEditableFormValues(doc: Doc, sources: Sources): NonNullable<Doc['formValues']> {
  const values = { ...doc.formValues };
  for (const [id, cleared] of Object.entries(clearAllValues(doc, sources))) values[id] = { ...values[id], ...cleared };
  return values;
}

// ---------- preencher + fixar (pdf-lib) ----------

const touchedAppearance = (field: { acroField: { getWidgets(): { getAppearances(): unknown }[] } }) =>
  field.acroField.getWidgets().every((w) => !!w.getAppearances());

/**
 * Preenche os campos com `values`, atualiza as aparências e fixa (flatten) tudo no conteúdo das páginas.
 * Altera `pdf` no próprio sítio. Nomes desconhecidos são ignorados; um campo que falhe é saltado, nunca rebenta.
 */
export function fillAndFlattenDoc(pdf: PDFDocument, values: Values = {}): FormWarning[] {
  const warnings: FormWarning[] = [];
  let form: PDFForm;
  try {
    form = pdf.getForm();
  } catch {
    return [{ field: '', kind: 'flatten' }];
  }
  if (!form.getFields().length) return warnings;

  let font: PDFFont | undefined;
  const getFont = () => (font ??= pdf.embedStandardFont(StandardFonts.Helvetica));
  const touched = new Set<string>();

  for (const [name, raw] of Object.entries(values)) {
    const field = form.getFieldMaybe(name);
    if (!field) continue;
    try {
      if (field instanceof PDFTextField) {
        let text = typeof raw === 'string' ? raw : raw ? 'true' : '';
        const max = field.getMaxLength();
        if (max !== undefined && text.length > max) text = text.slice(0, max);
        field.setText(text || undefined);
      } else if (field instanceof PDFCheckBox) {
        if (raw === true || raw === 'true') field.check(); else field.uncheck();
      } else if (field instanceof PDFRadioGroup) {
        if (!raw || typeof raw !== 'string') field.clear(); else field.select(raw);
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        if (!raw || typeof raw !== 'string') field.clear(); else field.select(raw);
      } else continue;
      touched.add(name);
    } catch {
      warnings.push({ field: name, kind: 'skipped' });
    }
  }

  // Aparências: dos campos alterados e dos que não têm nenhuma. Os restantes mantêm o desenho original.
  for (const field of form.getFields()) {
    const name = field.getName();
    if (!touched.has(name) && touchedAppearance(field as never)) continue;
    try {
      if (field instanceof PDFTextField) {
        try {
          field.updateAppearances(getFont());
        } catch {
          // a fonte não codifica algum caractere: último recurso, substituir por '?'
          const allowed = new Set(getFont().getCharacterSet());
          field.setText(sanitizeText(field.getText() ?? '', allowed) || undefined);
          field.updateAppearances(getFont());
          warnings.push({ field: name, kind: 'replaced' });
        }
      } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
        field.updateAppearances(getFont());
      } else if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
        field.updateAppearances();
      }
    } catch {
      warnings.push({ field: name, kind: 'skipped' });
    }
  }

  // flatten: se um campo falhar, é removido (sem precisar de aparência) e tenta-se de novo com os restantes
  // (os anteriores já ficaram fixos). Os widgets que sobrem em /Annots são limpos no fim.
  try {
    for (let guard = form.getFields().length + 1; guard > 0; guard--) {
      try {
        form.flatten({ updateFieldAppearances: false });
        break;
      } catch {
        const bad = form.getFields()[0];
        if (!bad) break;
        warnings.push({ field: bad.getName(), kind: 'flatten' });
        if (!dropField(form, bad)) break;
      }
    }
  } finally {
    stripWidgets(pdf);
  }
  return warnings;
}

/** Tira o campo do AcroForm. O `removeField` do pdf-lib exige aparência; se falhar, mexe-se diretamente em /Fields. */
function dropField(form: PDFForm, field: PDFField): boolean {
  try { form.removeField(field); return true; } catch { /* continua */ }
  try {
    const acro = (form as unknown as { acroForm: { removeField(f: unknown): void } }).acroForm;
    acro.removeField(field.acroField);
    return true;
  } catch {
    return false;
  }
}

/**
 * O `removeField` do pdf-lib deixa referências soltas (ou o próprio widget) em /Annots das páginas.
 * Remove-as para as páginas copiadas ficarem limpas.
 */
function stripWidgets(pdf: PDFDocument) {
  for (const page of pdf.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = annots.lookup(i);
      const dead = !(a instanceof PDFDict) || a.get(PDFName.of('Subtype')) === PDFName.of('Widget');
      if (dead) annots.remove(i);
    }
  }
}

/** Versão sobre bytes: devolve o PDF preenchido e fixado. */
export async function fillAndFlatten(bytes: Uint8Array, values: Values = {}): Promise<{ bytes: Uint8Array; warnings: FormWarning[] }> {
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const warnings = fillAndFlattenDoc(pdf, values);
  return { bytes: await pdf.save(), warnings };
}
