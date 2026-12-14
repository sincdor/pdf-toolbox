import { AppError } from './errors';

/** Interpreta "1-3, 5, 8-" (páginas a partir de 1). Cada parte separada por vírgula é um grupo (índices a partir de 0). */
export function parseRanges(text: string, total: number): number[][] {
  const parts = text.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new AppError((t) => t.errors.rangeEmpty);
  return parts.map((part) => {
    let a: number;
    let b: number;
    const m = part.match(/^(\d*)\s*-\s*(\d*)$/);
    if (m) {
      a = m[1] ? Number(m[1]) : 1;
      b = m[2] ? Number(m[2]) : total;
    } else if (/^\d+$/.test(part)) {
      a = b = Number(part);
    } else {
      throw new AppError((t) => t.errors.rangeInvalid(part));
    }
    if (a < 1 || b > total || a > b) throw new AppError((t) => t.errors.rangeOut(part, total));
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i);
  });
}

/** Divide `total` páginas em grupos de `n`. */
export function chunk(total: number, n: number): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new AppError((t) => t.errors.chunkMin);
  const out: number[][] = [];
  for (let i = 0; i < total; i += n) out.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
  return out;
}

/** "1-3" ou "5" para nomes de ficheiro. */
export function groupLabel(indices: number[]): string {
  const a = indices[0] + 1;
  const b = indices[indices.length - 1] + 1;
  const contiguous = indices.every((v, i) => i === 0 || v === indices[i - 1] + 1);
  if (!contiguous) return `p${a}_p${b}`;
  return a === b ? `p${a}` : `p${a}-${b}`;
}
