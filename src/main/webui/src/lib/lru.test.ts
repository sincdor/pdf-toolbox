import { describe, expect, it } from 'vitest';
import { createLru } from './lru';

describe('cache LRU', () => {
  it('descarta a entrada mais antiga ao exceder o limite', () => {
    const evicted: [number, string][] = [];
    const c = createLru<number, string>(2, (k, v) => evicted.push([k, v]));
    c.set(1, 'um');
    c.set(2, 'dois');
    expect(c.has(1)).toBe(true);
    c.set(3, 'três');
    expect(c.has(1)).toBe(false);
    expect(c.has(2)).toBe(true);
    expect(evicted).toEqual([[1, 'um']]);
  });

  it('refresca a ordem ao ler (o lido não é o próximo a sair)', () => {
    const c = createLru<number, string>(2);
    c.set(1, 'um');
    c.set(2, 'dois');
    expect(c.get(1)).toBe('um');
    c.set(3, 'três');
    expect(c.has(1)).toBe(true);
    expect(c.has(2)).toBe(false);
  });

  it('volta a inserir uma chave existente refresca a ordem', () => {
    const c = createLru<number, string>(2);
    c.set(1, 'um');
    c.set(2, 'dois');
    c.set(1, 'um!'); // atualização: 1 passa para o fim
    c.set(3, 'três');
    expect(c.get(1)).toBe('um!');
    expect(c.has(2)).toBe(false);
  });

  it('get em chave ausente devolve undefined', () => {
    const c = createLru<string, number>(3);
    expect(c.get('nada')).toBeUndefined();
    expect(c.has('nada')).toBe(false);
  });

  it('entries devolve da mais antiga para a mais recente e delete/clear apagam', () => {
    const c = createLru<string, number>(3);
    c.set('a', 1);
    c.set('b', 2);
    c.set('c', 3);
    c.get('a');
    expect(c.entries()).toEqual([['b', 2], ['c', 3], ['a', 1]]);
    expect(c.delete('b')).toBe(true);
    expect(c.delete('b')).toBe(false);
    c.clear();
    expect(c.entries()).toEqual([]);
    expect(c.has('a')).toBe(false);
  });

  it('rejeita limites sem sentido', () => {
    expect(() => createLru(0)).toThrow();
    expect(() => createLru(-1)).toThrow();
    expect(() => createLru(1.5)).toThrow();
  });

  it('nunca excede o limite (simulação de ciclos)', () => {
    const c = createLru<number, number>(16);
    for (let i = 0; i < 500; i++) c.set(i % 64, i);
    expect(c.entries().length).toBe(16);
  });
});
