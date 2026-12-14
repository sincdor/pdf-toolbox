import { describe, expect, it } from 'vitest';
import { chunk, groupLabel, parseRanges } from './ranges';

describe('parseRanges', () => {
  it('interpreta intervalos, páginas soltas e intervalos abertos', () => {
    expect(parseRanges('1-3, 5, 8-', 9)).toEqual([[0, 1, 2], [4], [7, 8]]);
    expect(parseRanges('-2', 5)).toEqual([[0, 1]]);
  });
  it('rejeita intervalos inválidos ou fora do documento', () => {
    expect(() => parseRanges('abc', 5)).toThrow(/inválido/);
    expect(() => parseRanges('4-9', 5)).toThrow(/fora do documento/);
    expect(() => parseRanges('3-1', 5)).toThrow(/fora do documento/);
    expect(() => parseRanges(' ', 5)).toThrow();
  });
});

describe('chunk / groupLabel', () => {
  it('divide em grupos de N', () => {
    expect(chunk(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
    expect(() => chunk(5, 0)).toThrow();
  });
  it('gera etiquetas para nomes de ficheiro', () => {
    expect(groupLabel([0, 1, 2])).toBe('p1-3');
    expect(groupLabel([4])).toBe('p5');
    expect(groupLabel([0, 4])).toBe('p1_p5');
  });
});
