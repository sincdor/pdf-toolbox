import { validNif } from './personalData';
import { detectRenameFields } from './smartRename';

export type ReceiptField = 'merchant' | 'date' | 'total' | 'vat' | 'currency' | 'number' | 'atcud' | 'nif';
/** `validated`: a checksum or format rule passed; `qr`: read from the signed AT QR payload. Neither confirms ownership. */
export type ReceiptSuggestion = { value: string; confidence: 'uncertain' | 'validated' | 'qr' };
export type ReceiptFields = Partial<Record<ReceiptField, ReceiptSuggestion>>;

/**
 * Parses an amount written in Portuguese ("1.234,56", "1 234,56") or English ("1,234.56") style. A single separator followed
 * by exactly three digits is a thousands separator. Returns null when the text is not an unambiguous amount.
 */
export function parseAmount(raw: string): number | null {
  const text = raw.trim().replace(/[\s  ]/g, '');
  const m = /^([+-]?)(\d[\d.,]*)$/.exec(text);
  if (!m) return null;
  const body = m[2], last = body.search(/[.,][^.,]*$/);
  let value: string;
  if (last < 0) value = body;
  else {
    const sep = body[last], other = sep === '.' ? ',' : '.', head = body.slice(0, last), tail = body.slice(last + 1);
    const grouped = (s: string, g: string) => new RegExp(`^\\d{1,3}(?:\\${g}\\d{3})+$`).test(s);
    if (head.includes(sep)) { if (head.includes(other) || !grouped(body, sep)) return null; value = body.replace(/[.,]/g, ''); }
    else if (head.includes(other)) { if (!grouped(head, other) || tail.length < 1 || tail.length > 2) return null; value = `${head.replace(/[.,]/g, '')}.${tail}`; }
    else if (tail.length === 3) { if (head.length > 3 || head === '0') return null; value = head + tail; }
    else if (tail.length >= 1 && tail.length <= 2) value = `${head}.${tail}`;
    else return null;
  }
  const n = Number(m[1] + value);
  return Number.isFinite(n) ? n : null;
}

/** Formats an amount using the decimal separator of the source text. */
export function formatAmount(n: number, comma: boolean): string {
  const text = n.toFixed(2);
  return comma ? text.replace('.', ',') : text;
}

const AMOUNT = String.raw`[+-]?\d[\d., \u00a0]*?`;
const CURRENCY = String.raw`€|EUR|USD|GBP|\$|£`;
const lineAmount = (line: string, labels: RegExp): { amount: string; currency?: string } | null => {
  const m = new RegExp(String.raw`(?:${labels.source})\s*:?\s*(${CURRENCY})?\s*(${AMOUNT})\s*(${CURRENCY})?\s*$`, 'i').exec(line);
  if (!m) return null;
  return { amount: m[2].trim(), currency: m[1] && m[3] && m[1].toUpperCase() !== m[3].toUpperCase() ? undefined : m[1] ?? m[3] };
};

const LEGAL_FORM = /\b(?:lda\.?|limitada|s\.?a\.?|unipessoal|sociedade|ltd|inc|gmbh|s\.?l\.?|e\.?i\.?)\b/i;
const NOT_MERCHANT = /^(?:fatura|factura|recibo|invoice|receipt|original|duplicado|triplicado|nif|nipc|contribuinte|vat|data|date|total|iva|atcud|cliente|n\.?[º°o]|www\.|https?:)/i;

/** First plausible issuer line: prefers a line with a company legal form in the first lines of the document. */
export function guessMerchant(lines: string[]): string | undefined {
  const ok = (s: string) => s.length >= 3 && s.length <= 100 && /\p{L}{2}/u.test(s) && !NOT_MERCHANT.test(s) && !/@|^\d[\d\s./-]*$/.test(s);
  return lines.slice(0, 12).find(s => ok(s) && LEGAL_FORM.test(s)) ?? lines.find(ok);
}

export interface AtQr {
  nif: string; buyerNif?: string; country?: string; docType?: string; date?: string; docId: string; atcud?: string;
  totalVat?: string; total: string; hash?: string; certificate?: string; valid: boolean;
}

const qrDate = (v: string): string | undefined => {
  if (!/^\d{8}$/.test(v)) return undefined;
  const y = Number(v.slice(0, 4)), m = Number(v.slice(4, 6)), d = Number(v.slice(6));
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : undefined;
};

/**
 * Parses the Portuguese tax-authority (AT) invoice QR payload ("A:508000000*B:999999990*C:PT*D:FT*...").
 * Needs the emitter NIF (A), document id (G) and total (O); `valid` also requires a checksum-valid emitter NIF,
 * a real date (F) and numeric amounts. The payload is unsigned text: it proves nothing about the document.
 */
export function parseAtQr(payload: string): AtQr | null {
  const map = new Map<string, string>();
  for (const part of payload.trim().split('*')) {
    const i = part.indexOf(':');
    if (i < 1) return null;
    const key = part.slice(0, i);
    if (!/^[A-Z][A-Z0-9]?$/.test(key) || map.has(key)) return null;
    map.set(key, part.slice(i + 1));
  }
  const nif = map.get('A'), docId = map.get('G'), total = map.get('O');
  if (!nif || !docId || !total || !/^\d{1,12}(?:\.\d{1,2})?$/.test(total)) return null;
  const date = qrDate(map.get('F') ?? '');
  const vat = map.get('N');
  const valid = validNif(nif) && !!date && (vat === undefined || /^\d{1,12}(?:\.\d{1,2})?$/.test(vat)) && /^[A-Z]{2}$/.test(map.get('D') ?? '') && /\d/.test(docId);
  return { nif, buyerNif: map.get('B'), country: map.get('C'), docType: map.get('D'), date, docId, atcud: map.get('H'), totalVat: vat, total, hash: map.get('Q'), certificate: map.get('R'), valid };
}

/** Finds an AT QR payload written as text (for example from a text layer) and parses the first valid one. */
export function findAtQrInText(text: string): AtQr | null {
  for (const line of text.split(/\r?\n/)) {
    const m = /A:\d{9}\*B:.*$/.exec(line);
    // The payload may be followed by other words on the line: try progressively shorter tails.
    if (!m) continue;
    const parts = m[0].trim().split(/\s+/);
    for (let n = parts.length; n >= 1; n--) {
      const qr = parseAtQr(parts.slice(0, n).join(' '));
      if (qr?.valid) return qr;
    }
  }
  return null;
}

/** Receipt suggestions from a parsed QR payload. Amounts use a decimal point, as in the payload. */
export function qrReceiptFields(qr: AtQr): ReceiptFields {
  const out: ReceiptFields = {};
  const add = (key: ReceiptField, value: string | undefined) => { if (value) out[key] = { value, confidence: 'qr' }; };
  add('nif', qr.nif); add('date', qr.date); add('number', qr.docId); add('atcud', qr.atcud); add('total', qr.total); add('vat', qr.totalVat);
  if (qr.total) add('currency', 'EUR');
  return out;
}

/** Applies QR values over text suggestions: signed-format data beats OCR guesses, but the user can still edit. */
export function mergeQrFields(fields: ReceiptFields, qr: AtQr | null): ReceiptFields {
  return qr ? { ...fields, ...qrReceiptFields(qr) } : fields;
}

const ATCUD_RE = /\bATCUD\s*[:#-]?\s*([A-Z0-9]{1,20}-\d{1,10})\b/i;

/** Suggestions are never confirmation of document facts, including checksum-valid NIFs. */
export function extractReceiptFields(text: string): ReceiptFields {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  let out: ReceiptFields = {};
  const add = (key: ReceiptField, value: string | undefined, confidence: ReceiptSuggestion['confidence'] = 'uncertain') => {
    if (value) out[key] = { value, confidence };
  };
  add('merchant', guessMerchant(lines));
  const rename = detectRenameFields(text);
  add('date', rename.data);
  add('number', rename.numero);
  const nifs = [...text.matchAll(/(?:\bnif\b|\bnipc\b|\bvat\b|\bcontribuinte(?:\s+n\.?[º°o]?)?)\s*[:#-]?\s*(?:PT\s*)?(\d{9})\b/gi)].map(m => m[1]).filter(validNif);
  if (new Set(nifs).size === 1) add('nif', nifs[0], 'validated');
  const atcud = ATCUD_RE.exec(text)?.[1];
  if (atcud) add('atcud', atcud.toUpperCase(), 'validated');
  // Total: labelled lines; identical amounts under several labels are one total, differing ones need a decisive label.
  const totalLabels = /\b(?:total\s+(?:a\s+pagar|due|geral|da\s+fatura|do\s+documento|c\/\s*iva|com\s+iva|\(?iva\s+incl\w*\)?)|valor\s+total|amount\s+due|total\s+amount|grand\s+total|total)\b/i;
  const found = lines.flatMap(line => {
    const hit = lineAmount(line, totalLabels);
    const n = hit ? parseAmount(hit.amount) : null;
    return hit && n !== null ? [{ ...hit, n, strong: /a\s+pagar|due|geral|grand|c\/\s*iva|com\s+iva|incl|valor\s+total/i.test(line) }] : [];
  });
  const amounts = new Set(found.map(f => f.n));
  const strong = found.filter(f => f.strong);
  const chosen = amounts.size === 1 ? found[0] : new Set(strong.map(f => f.n)).size === 1 ? strong[0] : undefined;
  if (chosen) {
    add('total', chosen.amount);
    const symbol = chosen.currency?.toUpperCase();
    add('currency', symbol === '€' ? 'EUR' : symbol === '$' ? 'USD' : symbol === '£' ? 'GBP' : symbol);
  }
  // VAT: a "Total IVA" line wins; otherwise sum the per-rate lines (IVA 23%: 1,23).
  const vatLines = lines.flatMap(line => {
    const total = lineAmount(line, /\btotal\s+(?:de\s+|do\s+)?(?:iva|vat|imposto|tax)\b/i);
    const rate = total ? null : lineAmount(line, /\b(?:iva|vat)\b[^\d\n]*\d{1,2}(?:[.,]\d+)?\s*%/i);
    const hit = total ?? rate;
    const n = hit ? parseAmount(hit.amount) : null;
    return hit && n !== null ? [{ n, total: !!total, comma: hit.amount.includes(',') }] : [];
  });
  const totalVat = vatLines.filter(v => v.total);
  if (totalVat.length && new Set(totalVat.map(v => v.n)).size === 1) add('vat', formatAmount(totalVat[0].n, totalVat[0].comma));
  else if (!totalVat.length && vatLines.length) add('vat', formatAmount(vatLines.reduce((s, v) => s + v.n, 0), vatLines[0].comma));
  out = mergeQrFields(out, findAtQrInText(text));
  return out;
}

/** CSV fields are quoted and spreadsheet formula prefixes neutralized. */
export function receiptCsv(rows: string[][], separator: ',' | ';'): Uint8Array {
  const escape = (value: string) => {
    const safe = /^[\s\u0000-\u001f]*[=+@\-]/.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  return new TextEncoder().encode('\ufeff' + rows.map(row => row.map(escape).join(separator)).join('\r\n') + '\r\n');
}

/** Stable date ordering: missing or invalid dates follow dated receipts. */
export function sortReceipts<T extends { fields: ReceiptFields }>(rows: T[]): T[] {
  const date = (row: T) => {
    const value = row.fields.date?.value ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    const d = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : '';
  };
  return rows.slice().sort((a, b) => { const x = date(a), y = date(b); return x && y ? x.localeCompare(y) : x ? -1 : y ? 1 : 0; });
}

/** Merge complete receipt PDFs in their reviewed date order. */
export async function mergeReceiptPdfs<T extends { fields: ReceiptFields; bytes: Uint8Array }>(rows: T[], cancelled: () => boolean = () => false, progress: (n: number, total: number) => void = () => {}): Promise<Uint8Array | null> {
  const { PDFDocument } = await import('pdf-lib');
  const sorted = sortReceipts(rows), output = await PDFDocument.create();
  for (const [i, row] of sorted.entries()) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (cancelled()) return null;
    progress(i + 1, sorted.length);
    const input = await PDFDocument.load(row.bytes, { updateMetadata: false });
    const pages = await output.copyPages(input, input.getPageIndices());
    pages.forEach(page => output.addPage(page));
  }
  if (cancelled()) return null;
  const result = await output.save();
  return cancelled() ? null : result;
}

/** Encode rows separately while retaining the same CSV format. */
export async function receiptCsvCooperative(rows: string[][], separator: ',' | ';', signal: AbortSignal, progress: (n: number, total: number) => void = () => {}): Promise<Uint8Array> {
  const { forEachCooperative } = await import('./cooperative');
  const chunks: Uint8Array[] = [];
  await forEachCooperative(rows, signal, (row, i) => {
    const encoded = receiptCsv([row], separator);
    chunks.push(i === 0 ? encoded : encoded.subarray(3));
    progress(i + 1, rows.length);
  });
  signal.throwIfAborted();
  if (!chunks.length) return receiptCsv([], separator);
  const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

/** Replace the corrected preview page without dropping the rest of a collection. */
export async function replaceReceiptFirstPage(original: Uint8Array, corrected: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const source = await PDFDocument.load(original, { updateMetadata: false });
  const replacement = await PDFDocument.load(corrected, { updateMetadata: false });
  if (!source.getPageCount() || replacement.getPageCount() !== 1) throw new Error('Invalid corrected receipt');
  const result = await PDFDocument.create();
  const [first] = await result.copyPages(replacement, [0]); result.addPage(first);
  const remaining = await result.copyPages(source, source.getPageIndices().slice(1));
  for (const page of remaining) result.addPage(page);
  return result.save();
}
