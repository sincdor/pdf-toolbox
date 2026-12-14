import { describe, expect, it } from 'vitest';
import { clampPaneBox, MIN_PANE_SIZE, paneResize, paneSizeMode, parsePaneInput } from './placementEdit';

const BOUNDS = { x: 10, y: 20, w: 300, h: 400 };

describe('paneSizeMode', () => {
  it('texto e carimbos editam-se pelo tamanho da letra', () => {
    expect(paneSizeMode('text')).toBe('font');
    expect(paneSizeMode('stamp')).toBe('font');
  });
  it('ocultações e corretores são retângulos livres', () => {
    expect(paneSizeMode('redact')).toBe('box');
    expect(paneSizeMode('whiteout')).toBe('box');
  });
  it('assinaturas e vistos mantêm a forma', () => {
    expect(paneSizeMode('signature')).toBe('aspect');
    expect(paneSizeMode('check')).toBe('aspect');
    expect(paneSizeMode('cross')).toBe('aspect');
  });
});

describe('paneResize', () => {
  it('rejeita largura/altura nas marcas dimensionadas pela letra', () => {
    expect(paneResize('text', 50, 14, 'w', 100)).toBeNull();
    expect(paneResize('stamp', 80, 26, 'h', 100)).toBeNull();
  });
  it('mantém vistos e cruzes quadrados', () => {
    expect(paneResize('check', 16, 16, 'w', 24)).toEqual({ w: 24, h: 24 });
    expect(paneResize('cross', 16, 16, 'h', 5)).toEqual({ w: MIN_PANE_SIZE, h: MIN_PANE_SIZE });
  });
  it('assinaturas mantêm a proporção original', () => {
    expect(paneResize('signature', 100, 50, 'w', 120)).toEqual({ w: 120, h: 60 });
    expect(paneResize('signature', 100, 50, 'h', 25)).toEqual({ w: 50, h: 25 });
  });
  it('ocultações mudam largura e altura em separado, com mínimo', () => {
    expect(paneResize('redact', 140, 18, 'h', 2)).toEqual({ w: 140, h: MIN_PANE_SIZE });
    expect(paneResize('whiteout', 140, 18, 'w', 90)).toEqual({ w: 90, h: 18 });
  });
  it('rejeita valores não numéricos', () => {
    expect(paneResize('redact', 140, 18, 'w', Number.NaN)).toBeNull();
    expect(paneResize('signature', 100, 50, 'h', Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('parsePaneInput', () => {
  it('rejeita texto vazio ou só com espaços, em vez de o ler como 0', () => {
    expect(parsePaneInput('', 6, 60)).toBeNull();
    expect(parsePaneInput('   ', 6, 60)).toBeNull();
  });
  it('rejeita texto não numérico e números impossíveis', () => {
    expect(parsePaneInput('abc', 6, 60)).toBeNull();
    expect(parsePaneInput('12abc', 6, 60)).toBeNull();
    expect(parsePaneInput('1e999', 6, 60)).toBeNull();
  });
  it('aceita vírgula decimal e limita aos extremos', () => {
    expect(parsePaneInput('12,5', 6, 60)).toBe(12.5);
    expect(parsePaneInput(' 20 ', 6, 60)).toBe(20);
    expect(parsePaneInput('999', 6, 60)).toBe(60);
    expect(parsePaneInput('-4', 6, 60)).toBe(6);
  });
  it('não rejeita o 0 quando é um valor válido (posição)', () => {
    expect(parsePaneInput('0', -50, 250)).toBe(0);
  });
});

describe('clampPaneBox', () => {
  it('mantém a maior parte da marca dentro da página', () => {
    expect(clampPaneBox({ x: -60, y: 600, w: 100, h: 60 }, { x: 0, y: 0, w: 300, h: 400 }))
      .toEqual({ x: -50, y: 370, w: 100, h: 60 });
  });
  it('reduz marcas maiores do que a página, com metade fora permitida', () => {
    expect(clampPaneBox({ x: -200, y: -100, w: 1000, h: 900 }, { x: 0, y: 0, w: 300, h: 400 }))
      .toEqual({ x: -150, y: -100, w: 300, h: 400 });
  });
  it('respeita o deslocamento do recorte da página', () => {
    expect(clampPaneBox({ x: 200, y: 80, w: 100, h: 40 }, BOUNDS))
      .toEqual({ x: 200, y: 80, w: 100, h: 40 });
    expect(clampPaneBox({ x: 500, y: 80, w: 100, h: 40 }, BOUNDS))
      .toEqual({ x: 260, y: 80, w: 100, h: 40 });
  });
  it('impõe o tamanho mínimo mesmo com páginas pequenas', () => {
    expect(clampPaneBox({ x: -10, y: -10, w: 2, h: 2 }, { x: 0, y: 0, w: 20, h: 20 }))
      .toEqual({ x: -MIN_PANE_SIZE / 2, y: -MIN_PANE_SIZE / 2, w: MIN_PANE_SIZE, h: MIN_PANE_SIZE });
  });
});
