import { describe, expect, it } from 'vitest';
import { AppError, errorText } from '../lib/errors';
import { parseRanges } from '../lib/ranges';
import { en, pt } from './messages';

function shape(o: unknown): unknown {
  if (Array.isArray(o)) return o.map(shape);
  if (typeof o === 'function') return `fn${o.length}`;
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).sort().map(([k, v]) => [k, shape(v)]));
  return typeof o;
}

describe('traduções', () => {
  it('português e inglês têm exatamente as mesmas chaves', () => {
    expect(shape(en)).toEqual(shape(pt));
  });
  it('os guias apontam para os mesmos elementos nas duas línguas', () => {
    for (const id of ['organize', 'sign'] as const) {
      expect(en.tours[id].map((s) => s.target)).toEqual(pt.tours[id].map((s) => s.target));
    }
  });
  it('os erros são mostrados no idioma ativo', () => {
    let err: unknown;
    try { parseRanges('9', 3); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(AppError);
    expect(errorText(err, pt)).toMatch(/fora do documento/);
    expect(errorText(err, en)).toMatch(/outside the document/);
    expect(errorText(new Error('x'), en)).toBe(en.errors.generic);
  });
});
