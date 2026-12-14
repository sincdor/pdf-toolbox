/** Validation primitives for personal-data detection. Input is untrusted PDF text. */
export function validNif(value: string): boolean {
  if (!/^[0-9]{9}$/.test(value) || !/^[1235689]/.test(value)) return false;
  const sum = [...value.slice(0, 8)].reduce((n, digit, i) => n + Number(digit) * (9 - i), 0);
  const check = 11 - sum % 11;
  return Number(value[8]) === (check >= 10 ? 0 : check);
}

// ISO 13616 country lengths. Reject unknown countries and malformed lengths before mod-97.
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29,
  BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29,
  ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28,
  HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20,
  LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22,
  MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, OM: 23, PK: 24, PL: 28,
  PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24,
  SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29,
  VA: 22, VG: 24, XK: 20,
};

export function validIban(value: string): boolean {
  const iban = value.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(iban) || IBAN_LENGTHS[iban.slice(0, 2)] !== iban.length) return false;
  let remainder = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const digits = char >= 'A' && char <= 'Z' ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Portuguese social security number (NISS): 11 digits, prefix 1 or 2, weighted check digit. */
export function validNiss(value: string): boolean {
  if (!/^[12][0-9]{10}$/.test(value)) return false;
  const weights = [29, 23, 19, 17, 13, 11, 7, 5, 3, 2];
  const sum = weights.reduce((n, w, i) => n + w * Number(value[i]), 0);
  return Number(value[10]) === 9 - (sum % 10);
}

const alnumValue = (c: string) => (c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 55 : Number(c));
/** Portuguese Cartão de Cidadão document number: 8 digits, 1 digit, 2 letters, 1 check digit (ICAO-style mod 10). */
export function validCcNumber(value: string): boolean {
  const v = value.replace(/[ -]/g, '').toUpperCase();
  if (!/^[0-9]{9}[A-Z]{2}[0-9]$/.test(v)) return false;
  let sum = 0;
  for (let i = v.length - 1, second = false; i >= 0; i--, second = !second) {
    let n = alnumValue(v[i]);
    if (second) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

/** Luhn checksum for payment-card numbers (13-19 digits). */
export function luhn(value: string): boolean {
  if (!/^[0-9]{13,19}$/.test(value)) return false;
  let sum = 0;
  for (let i = value.length - 1, second = false; i >= 0; i--, second = !second) {
    let n = Number(value[i]);
    if (second) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

/** Real calendar date from day, month, year; two-digit years are rejected. */
export function validDate(d: number, m: number, y: number): boolean {
  if (y < 1900 || y > 2100) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export type PersonalDataCategory = 'nif' | 'niss' | 'cc' | 'iban' | 'card' | 'email' | 'phone' | 'postal' | 'date' | 'address';
export interface PersonalDataMatch {
  category: PersonalDataCategory;
  start: number;
  end: number;
  confidence: 'confirmed' | 'uncertain';
  /** 0..1: checksum validity plus nearby keywords. A guide for the review list, never proof. */
  score: number;
}

const CONTEXT: Partial<Record<PersonalDataCategory, RegExp>> = {
  nif: /(?:\bnif\b|\bnipc\b|\bcontribuinte\b|\bvat\b|\btax\s*id)[^\n]{0,20}$/i,
  niss: /(?:\bniss\b|seguran[cç]a\s+social|social\s+security)[^\n]{0,20}$/i,
  cc: /(?:\bcc\b|cart[aã]o\s+de\s+cidad[aã]o|identifica[cç][aã]o|\bcivil\b|\bid\s*(?:card|number)\b|\bbi\b)[^\n]{0,20}$/i,
  iban: /(?:\biban\b|\bnib\b|conta|account)[^\n]{0,20}$/i,
  card: /(?:cart[aã]o|card|visa|mastercard|multibanco)[^\n]{0,20}$/i,
  phone: /(?:tel|telem[oó]vel|telefone|phone|mobile|contacto|contact)[^\n]{0,20}$/i,
  date: /(?:nascimento|nasc\.?|birth|born|validade|expir)[^\n]{0,20}$/i,
};

/**
 * Candidate offsets refer to the original string, including spaces. Matches are suggestions, not proof of anonymisation.
 * Overlapping candidates are resolved in favour of the higher score, then the longer match.
 */
export function detectPersonalData(text: string): PersonalDataMatch[] {
  const all: PersonalDataMatch[] = [];
  const add = (category: PersonalDataCategory, pattern: RegExp, accept: (s: string) => boolean, base: number) => {
    for (const m of text.matchAll(pattern)) {
      if (!accept(m[0])) continue;
      const before = text.slice(Math.max(0, m.index - 40), m.index);
      const score = Math.min(1, base + (CONTEXT[category]?.test(before) ? 0.25 : 0));
      all.push({ category, start: m.index, end: m.index + m[0].length, confidence: score >= 0.9 ? 'confirmed' : 'uncertain', score });
    }
  };
  const digits = (s: string) => s.replace(/\D/g, '');
  add('nif', /(?<![\w.-])\d{3}[ ]?\d{3}[ ]?\d{3}(?![\w.-]|[ ]\d)/g, s => validNif(digits(s)), 0.9);
  add('niss', /(?<![\w.-])[12]\d{10}(?![\w.-])/g, validNiss, 0.9);
  add('cc', /(?<![\w.-])\d{8}[ -]?\d[ -]?[A-Za-z]{2}[ -]?\d(?![\w.-])/g, validCcNumber, 0.9);
  // IBANs may contain spaces, but must end at the exact length for their country.
  add('iban', /\b[A-Za-z]{2}\d{2}(?:[ ]?[A-Za-z0-9]){11,30}\b/g, validIban, 0.95);
  add('card', /(?<![\w.-])\d{4}(?:[ -]?\d{4}){2}[ -]?\d{1,7}(?![\w.-])/g, s => { const n = digits(s); return luhn(n) && /^(?:4|5[1-5]|2[2-7]|3[47]|6)/.test(n); }, 0.8);
  add('email', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, () => true, 0.7);
  add('phone', /(?<![\d+])(?:\+\d{1,3}[ .-]?)?(?:\d[ .-]?){8,14}\d(?!\d)/g,
    s => { const n = s.replace(/\D/g, ''); return s.startsWith('+') ? n.length >= 10 && n.length <= 15 : n.length === 9 && /^[239]/.test(n); }, 0.5);
  add('postal', /(?<![\d-])\d{4}-\d{3}(?![\d-])/g, () => true, 0.4);
  add('date', /(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\d/.-])/g, s => { const [d, m, y] = s.split(/[/.-]/).map(Number); return validDate(d, m, y); }, 0.3);
  add('address', /\b(?:Rua|R\.|Avenida|Av\.|Travessa|Tv\.)\s+[^\n,]{2,100},?\s+(?:n\.?[ºo.]?\s*)?\d+[^\n]{0,80}?\b\d{4}-\d{3}\b/giu, () => true, 0.6);
  const ranked = all.slice().sort((a, b) => b.score - a.score || (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const kept: PersonalDataMatch[] = [];
  for (const m of ranked) if (!kept.some(k => m.start < k.end && k.start < m.end)) kept.push(m);
  return kept.sort((a, b) => a.start - b.start || a.end - b.end);
}
