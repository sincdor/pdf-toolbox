import { describe, expect, it } from 'vitest';
import { displayToPdf, pageGeom, placementBottomLeft, rotatePlacement } from './geometry';
import type { Placement, Source, Sources } from './types';

const sources: Sources = new Map([
  ['s', { id: 's', name: 'a.pdf', bytes: new Uint8Array(), pdf: null, color: '', pages: [
    { view: [0, 0, 600, 800], rotate: 0 },
    { view: [10, 20, 610, 820], rotate: 90 },
  ] } as Source],
]);

const pl = (o: Partial<Placement> = {}): Placement => ({
  id: 'p', pageId: 'x', sigId: 'g', x: 100, y: 200, w: 60, h: 20, color: 'blue', pressure: 50, variation: 0, tilt: 0, jitter: 0, seed: 1, rot: 0, ...o,
});

describe('pageGeom', () => {
  it('troca largura e altura quando a rotação total é 90/270', () => {
    expect(pageGeom({ id: 'a', src: 's', index: 0, rot: 0 }, sources)).toMatchObject({ width: 600, height: 800, rotation: 0 });
    expect(pageGeom({ id: 'a', src: 's', index: 0, rot: 90 }, sources)).toMatchObject({ width: 800, height: 600, rotation: 90 });
    // página já rodada no PDF + rotação do utilizador
    expect(pageGeom({ id: 'a', src: 's', index: 1, rot: 270 }, sources)).toMatchObject({ width: 600, height: 800, rotation: 0 });
    expect(pageGeom({ id: 'b', src: null, w: 100, h: 50, rot: 180 }, sources)).toMatchObject({ width: 100, height: 50 });
  });
});

describe('displayToPdf', () => {
  const box: [number, number, number, number] = [10, 20, 610, 820];
  it('mapeia os cantos do ecrã para os cantos corretos da página em cada rotação', () => {
    // canto superior esquerdo do ecrã
    expect(displayToPdf(0, 0, box, 0)).toEqual([10, 820]);
    expect(displayToPdf(0, 0, box, 90)).toEqual([10, 20]);
    expect(displayToPdf(0, 0, box, 180)).toEqual([610, 20]);
    expect(displayToPdf(0, 0, box, 270)).toEqual([610, 820]);
    // canto inferior direito do ecrã (dimensões mostradas: 600x800 a 0°, 800x600 a 90°)
    expect(displayToPdf(600, 800, box, 0)).toEqual([610, 20]);
    expect(displayToPdf(800, 600, box, 90)).toEqual([610, 820]);
  });
});

describe('placements', () => {
  it('canto inferior esquerdo sem inclinação', () => {
    expect(placementBottomLeft(pl())).toEqual([100, 220]);
  });
  it('acompanha a rotação da página', () => {
    // página 600x800; centro (130, 210) → após 90° horário numa página 800x600: (800-210, 130)
    const r = rotatePlacement(pl(), 600, 800, 90);
    expect(r.x + r.w / 2).toBeCloseTo(590);
    expect(r.y + r.h / 2).toBeCloseTo(130);
    expect(r.rot).toBe(90);
    // 4 rotações de 90° voltam ao início
    let q = pl();
    let [W, H] = [600, 800];
    for (let i = 0; i < 4; i++) { q = rotatePlacement(q, W, H, 90); [W, H] = [H, W]; }
    expect(q.x).toBeCloseTo(100);
    expect(q.y).toBeCloseTo(200);
    expect(q.rot).toBe(0);
  });
});
