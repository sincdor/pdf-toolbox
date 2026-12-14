import { describe, expect, it } from 'vitest';
import { pinchAnchor, pinchDist, pinchMid, pinchOwnsTouch, pinchScroll, pinchZoom } from './pinch';

describe('gesto de pinçar', () => {
  it('amplitude e centro dos dedos', () => {
    expect(pinchDist({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(pinchMid({ x: 0, y: 10 }, { x: 20, y: 20 })).toEqual({ x: 10, y: 15 });
  });

  it('zoom proporcional ao afastamento dos dedos', () => {
    expect(pinchZoom(100, 1, 200, 0.3, 4)).toBe(2);
    expect(pinchZoom(200, 1, 100, 0.3, 4)).toBe(0.5);
    expect(pinchZoom(100, 1, 100, 0.3, 4)).toBe(1);
  });

  it('o zoom fica limitado à vista', () => {
    expect(pinchZoom(100, 1, 1000, 0.3, 4)).toBe(4);
    expect(pinchZoom(100, 1, 0.1, 0.3, 4)).toBe(0.3);
    expect(pinchZoom(0, 1, 50, 0.3, 4)).toBe(1); // dedos em cima um do outro:fica como está
  });

  it('a âncora mantém-se fixa sob o centro do gesto', () => {
    for (const zoom of [0.3, 0.5, 1, 2.4, 4]) {
      for (const scroll of [{ x: 0, y: 120 }, { x: 45, y: 0 }]) {
        for (const view of [{ x: 0, y: 0 }, { x: 30, y: 70 }]) {
          const mid = { x: 200, y: 300 };
          const anchor = pinchAnchor(scroll, mid, view, zoom);
          const got = pinchScroll(anchor, mid, view, zoom);
          expect(got.x).toBeCloseTo(scroll.x, 9);
          expect(got.y).toBeCloseTo(scroll.y, 9);
        }
      }
    }
  });

  it('duplicar o zoom dobra a posição do scroll da âncora', () => {
    const scroll = { x: 0, y: 120 }, mid = { x: 200, y: 300 }, view = { x: 30, y: 70 };
    const anchor = pinchAnchor(scroll, mid, view, 0.5);
    expect(pinchScroll(anchor, mid, view, 1)).toEqual({ x: 2 * scroll.x + (mid.x - view.x), y: 2 * scroll.y + (mid.y - view.y) });
  });

  // Regressão P10: o toque atual regista-se no handler de captura da vista
  // (fase 'capture') antes de o handler da marca correr na fase de destino.
  // Por isso 1 toque no mapa é ainda interação de dedo único com a marca: com a
  // condição antiga (> 0) o próprio toque elevava o total a 1 e bloqueava TODAS
  // as interações de dedo único (selecionar, mover, redimensionar, editar).
  it('1 toque ativo continua a pertencer à marca (o próprio toque já está contado)', () => {
    expect(pinchOwnsTouch(1)).toBe(false);
    expect(pinchOwnsTouch(0)).toBe(false);
  });

  it('a partir de 2 toques ativos, o toque pertence ao pinçar', () => {
    expect(pinchOwnsTouch(2)).toBe(true);
    expect(pinchOwnsTouch(3)).toBe(true);
    expect(pinchOwnsTouch(-1)).toBe(false);
  });
});
