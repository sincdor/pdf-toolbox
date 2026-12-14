export interface RenameFields { tipo?: string; data?: string; numero?: string; titulo?: string }

const MONTH_NAMES: Record<string, number> = {
  janeiro: 1, fevereiro: 2, março: 3, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12,
};

const iso = (y: number, m: number, d: number): string | undefined => {
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2100 && parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d
    ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : undefined;
};

/**
 * First valid date in the text, as ISO. Numeric dates use day/month order when the year is last; "2 de janeiro de 2024",
 * "2 January 2024" and "January 2, 2024" are understood too. Impossible dates are skipped, never repaired.
 */
export function firstDate(text: string): string | undefined {
  const found: { index: number; value: string }[] = [];
  for (const m of text.matchAll(/(?<![\d/.-])(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}))(?![\d/-])/g)) {
    const v = iso(Number(m[1] ?? m[6]), Number(m[2] ?? m[5]), Number(m[3] ?? m[4]));
    if (v) found.push({ index: m.index, value: v });
  }
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})(?:º|\.)?\s+(?:de\s+)?(\p{L}{3,9})\.?,?\s+(?:de\s+)?(\d{4})(?!\d)/gu)) {
    const month = MONTH_NAMES[m[2].toLowerCase()];
    const v = month ? iso(Number(m[3]), month, Number(m[1])) : undefined;
    if (v) found.push({ index: m.index, value: v });
  }
  for (const m of text.matchAll(/\b(\p{L}{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})(?!\d)/gu)) {
    const month = MONTH_NAMES[m[1].toLowerCase()];
    const v = month ? iso(Number(m[3]), month, Number(m[2])) : undefined;
    if (v) found.push({ index: m.index, value: v });
  }
  return found.sort((a, b) => a.index - b.index)[0]?.value;
}

/** Extract only values explicitly present in the document. Ambiguous dates are left in day/month order. */
export function detectRenameFields(text: string): RenameFields {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const type = /\b(fatura|factura|recibo|contrato|declaração|declaracao|invoice|receipt|contract|statement)\b/i.exec(text)?.[0];
  const data = firstDate(text);
  const numero = /(?:\b(?:n\.?[º°o]|número|numero|number|no\.?)(?![\p{L}\p{N}_])|#)[ \t]*[:#-]?[ \t]*((?=[a-z0-9/.-]*\d)[a-z0-9][a-z0-9/.-]{0,39})/iu.exec(text)?.[1];
  const titulo = lines.find(s => s.length >= 4 && s.length <= 100 && /[a-zÀ-ÿ]/i.test(s));
  return { tipo: type, data, numero, titulo };
}

export function sanitizeName(value: string): string {
  const clean = value.normalize('NFC').replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').replace(/^[ ._-]+|[ ._-]+$/g, '').slice(0, 150).replace(/[ .]+$/g, '');
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? `_${clean}` : clean;
}

export type ConflictPolicy = 'number' | 'original' | 'skip';
export const RENAME_TOKENS = ['tipo', 'data', 'ano', 'mes', 'dia', 'numero', 'titulo', 'original', 'seq'] as const;
export interface RenamePlanItem {
  /** Final file name, or null when the file is skipped because of a conflict. */
  name: string | null;
  /** The template result was already taken, so the policy was applied. */
  conflict: boolean;
  /** The template produced nothing usable and the original name is used. */
  fallback: boolean;
}

/** Values for every template token; missing fields stay empty and are omitted from the name. */
export function tokenValues(fields: RenameFields, original: string, index: number): Record<(typeof RENAME_TOKENS)[number], string> {
  const [ano = '', mes = '', dia = ''] = fields.data?.split('-') ?? [];
  return { tipo: fields.tipo ?? '', data: fields.data ?? '', ano, mes, dia, numero: fields.numero ?? '', titulo: fields.titulo ?? '', original: original.replace(/\.pdf$/i, ''), seq: String(index + 1).padStart(3, '0') };
}

/**
 * Plans the names for a batch. `overrides[i]` replaces the template for one file (user edit in the preview).
 * Names are compared case-insensitively. Conflicts are solved by `policy`: number them, fall back to the original name
 * (then numbering if that is taken too) or skip the later file.
 */
export function planRenames(fields: RenameFields[], originals: string[], template: string, policy: ConflictPolicy = 'number', overrides: (string | undefined)[] = []): RenamePlanItem[] {
  const used = new Set<string>();
  const key = (n: string) => n.toLocaleLowerCase('en-US');
  const free = (base: string) => { let name = `${base}.pdf`, n = 2; while (used.has(key(name))) name = `${base} (${n++}).pdf`; return name; };
  return fields.map((values, i): RenamePlanItem => {
    const tokens = tokenValues(values, originals[i], i);
    const edited = overrides[i]?.trim() ? sanitizeName(overrides[i]!.replace(/\.pdf$/i, '')) : '';
    const rendered = template.replace(/\{(tipo|data|ano|mes|dia|numero|titulo|original|seq)\}/g, (_, k: keyof typeof tokens) => tokens[k]).replace(/[_ -]{2,}/g, '_');
    const fromTemplate = edited || sanitizeName(rendered);
    const originalBase = sanitizeName(originals[i].replace(/\.pdf$/i, '')) || 'document';
    const base = fromTemplate || originalBase;
    const fallback = !fromTemplate;
    if (!used.has(key(`${base}.pdf`))) { const name = `${base}.pdf`; used.add(key(name)); return { name, conflict: false, fallback }; }
    if (policy === 'skip') return { name: null, conflict: true, fallback };
    const name = policy === 'original' && !used.has(key(`${originalBase}.pdf`)) ? `${originalBase}.pdf` : free(policy === 'original' ? originalBase : base);
    used.add(key(name));
    return { name, conflict: true, fallback };
  });
}

export function renameFiles(fields: RenameFields[], originals: string[], template: string): string[] {
  return planRenames(fields, originals, template, 'number').map(item => item.name!);
}

/** Sparse text layers can be page numbers or watermarks over a scanned page. */
export function needsRenameOcr(text: string): boolean {
  return text.replace(/\s/g, '').length < 80;
}
