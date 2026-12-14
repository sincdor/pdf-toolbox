import { enabled } from './storage';
import type { Placement, PlacementKind, StampColor, TextStyle } from './types';

export type Tool = 'signature' | 'text' | 'date' | 'check' | 'cross' | 'stamp' | 'redact' | 'whiteout';

/** Dados antigos não têm `kind`: são assinaturas. */
export const kindOf = (p: Pick<Placement, 'kind'>): PlacementKind => p.kind ?? 'signature';
export const isSignature = (p: Pick<Placement, 'kind'>) => kindOf(p) === 'signature';
export const isText = (p: Pick<Placement, 'kind'>) => kindOf(p) === 'text';
export const isStamp = (p: Pick<Placement, 'kind'>) => kindOf(p) === 'stamp';
/** Ocultação segura: a página é convertida em imagem na exportação. */
export const isRedact = (p: Pick<Placement, 'kind'>) => kindOf(p) === 'redact';
/** Corretor: retângulo branco opaco, só esconde visualmente. */
export const isWhiteout = (p: Pick<Placement, 'kind'>) => kindOf(p) === 'whiteout';
/** Retângulos sem tinta: ficam sempre direitos e redimensionam-se livremente. */
export const isBox = (p: Pick<Placement, 'kind'>) => isRedact(p) || isWhiteout(p);
export const DEFAULT_BOX_SIZE = { w: 140, h: 18 };
export const isTypedText = (p: Pick<Placement, 'kind' | 'style'>) => isText(p) && (p.style ?? 'typed') === 'typed';

export const DEFAULT_MARK_SIZE = 16;
export const DEFAULT_FONT_SIZE = 14;
export const LINE_HEIGHT = 1.2;
/** distância do baseline ao topo da linha, em múltiplos do corpo da letra */
export const BASELINE = 0.86;

export const FONT_STACKS: Record<TextStyle, string> = {
  typed: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  hand: '"Segoe Script", "Bradley Hand", "Brush Script MT", "URW Chancery L", "Z003", cursive',
};

export const textLines = (text: string) => text.replace(/\r/g, '').split('\n');

export interface TextLayout { lines: string[]; w: number; h: number; pad: number; lh: number }

/** Caixa de um texto, a partir de uma função que mede a largura de uma linha (já no corpo da letra pedido). */
export function layoutText(text: string, fontSize: number, measure: (line: string) => number): TextLayout {
  const lines = textLines(text);
  const pad = fontSize * 0.15;
  const lh = fontSize * LINE_HEIGHT;
  const w = Math.max(fontSize * 1.5, ...lines.map(measure)) + pad * 2;
  return { lines, w, h: lines.length * lh + pad * 2, pad, lh };
}

/** Todos os caracteres do texto existem na fonte (as quebras de linha e tabs são tratadas à parte). */
export function isEncodable(text: string, allowed: { has(cp: number): boolean }): boolean {
  for (const ch of text.replace(/[\r\n\t]/g, '').normalize('NFC')) if (!allowed.has(ch.codePointAt(0)!)) return false;
  return true;
}

/** Substitui os caracteres que a fonte não consegue codificar (WinAnsi), em vez de falhar. */
export function sanitizeText(text: string, allowed: { has(cp: number): boolean }): string {
  let out = '';
  for (const ch of text.replace(/\r/g, '').replace(/\t/g, ' ').normalize('NFC')) {
    out += ch === '\n' || allowed.has(ch.codePointAt(0)!) ? ch : '?';
  }
  return out;
}

const MONTHS = {
  pt: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
export type DateFormat = 'long' | 'short';

/** `4 de novembro de 2026` / `4 November 2026` / `04/11/2026`, com `Cidade, ` à frente se indicada. */
export function formatDate(d: Date, lang: 'pt' | 'en', fmt: DateFormat, city = ''): string {
  const day = d.getDate(), m = d.getMonth(), y = d.getFullYear();
  const body = fmt === 'short'
    ? `${String(day).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`
    : lang === 'pt' ? `${day} de ${MONTHS.pt[m]} de ${y}` : `${day} ${MONTHS.en[m]} ${y}`;
  const c = city.trim();
  return c ? `${c}, ${body}` : body;
}

const LS_CITY = 'pdf-toolbox.dateCity';
const LS_DATEFMT = 'pdf-toolbox.dateFormat';
export function loadCity(): string { try { return enabled(localStorage) ? localStorage.getItem(LS_CITY) ?? '' : ''; } catch { return ''; } }
export function saveCity(c: string) { try { if (enabled(localStorage)) localStorage.setItem(LS_CITY, c); } catch { /* ignora */ } }
export function loadDateFormat(): DateFormat { try { return enabled(localStorage) && localStorage.getItem(LS_DATEFMT) === 'short' ? 'short' : 'long'; } catch { return 'long'; } }
export function saveDateFormat(f: DateFormat) { try { if (enabled(localStorage)) localStorage.setItem(LS_DATEFMT, f); } catch { /* ignora */ } }

export const STAMP_COLORS: StampColor[] = ['red', 'blue', 'green'];
export const STAMP_RGB: Record<StampColor, [number, number, number]> = { red: [196, 32, 38], blue: [28, 70, 170], green: [30, 128, 62] };
export const STAMP_PRESETS = {
  pt: ['PAGO', 'RECEBIDO', 'ORIGINAL', 'CÓPIA', 'URGENTE', 'APROVADO'],
  en: ['PAID', 'RECEIVED', 'ORIGINAL', 'COPY', 'URGENT', 'APPROVED'],
};
/**
 * Ao mudar de idioma, só o texto do carimbo que ficou por escolher acompanha o idioma novo
 * (alinha-se com a data e o texto por omissão, que são recomputados na hora); o texto,
 * escolhido ou escrito pelo utilizador, mantém-se.
 */
export function migrateStampDefault(text: string, from: 'pt' | 'en', to: 'pt' | 'en'): string {
  return from !== to && text === STAMP_PRESETS[from][0] ? STAMP_PRESETS[to][0] : text;
}

export const DEFAULT_STAMP_SIZE = 22;
export const STAMP_FONT = '"Arial Black", "Helvetica Neue", Impact, Helvetica, Arial, sans-serif';
/** Os carimbos são sempre em maiúsculas e numa só linha. */
export const stampLabel = (text: string) => text.replace(/\s+/g, ' ').trim().normalize('NFC').toUpperCase();

export interface StampLayout { w: number; h: number; fs: number; padX: number }

/** Caixa de um carimbo com o texto no corpo `fontSize`; `measure` mede a largura do texto em negrito nesse corpo. */
export function layoutStamp(text: string, fontSize: number, measure: (s: string) => number): StampLayout {
  const label = stampLabel(text) || ' ';
  const padX = fontSize * 0.85;
  const w = Math.max(fontSize * 3, measure(label)) + padX * 2;
  return { w, h: fontSize * 2, fs: fontSize, padX };
}
