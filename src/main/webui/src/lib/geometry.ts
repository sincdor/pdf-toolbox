import { isBox } from './marks';
import type { Box, PageRef, Placement, Sources } from './types';

export const A4: [number, number] = [595.28, 841.89];
export const norm = (r: number) => ((r % 360) + 360) % 360;

export interface PageGeom {
  box: Box;
  /** rotação total (PDF + utilizador) */
  rotation: number;
  /** dimensões como a página é mostrada, em pontos */
  width: number;
  height: number;
}

export function pageGeom(page: PageRef, sources: Sources): PageGeom {
  let box: Box;
  let rotation: number;
  if (page.src !== null) {
    const info = sources.get(page.src)?.pages[page.index];
    if (!info) throw new Error('Página sem origem');
    box = info.view;
    rotation = norm(info.rotate + page.rot);
  } else {
    box = [0, 0, page.w, page.h];
    rotation = norm(page.rot);
  }
  const bw = box[2] - box[0];
  const bh = box[3] - box[1];
  const swap = rotation % 180 !== 0;
  return { box, rotation, width: swap ? bh : bw, height: swap ? bw : bh };
}

/** Converte um ponto do ecrã (origem no canto superior esquerdo, página rodada) para coordenadas PDF. */
export function displayToPdf(x: number, y: number, box: Box, rotation: number): [number, number] {
  const [x0, y0, x1, y1] = box;
  switch (norm(rotation)) {
    case 90: return [x0 + y, y0 + x];
    case 180: return [x1 - x, y0 + y];
    case 270: return [x1 - y, y1 - x];
    default: return [x0 + x, y1 - y];
  }
}

/** Inverso de `displayToPdf`: ponto PDF → ponto do ecrã (página rodada, origem no canto superior esquerdo). */
export function pdfToDisplay(px: number, py: number, box: Box, rotation: number): [number, number] {
  const [x0, y0, x1, y1] = box;
  switch (norm(rotation)) {
    case 90: return [py - y0, px - x0];
    case 180: return [x1 - px, py - y0];
    case 270: return [y1 - py, x1 - px];
    default: return [px - x0, y1 - py];
  }
}

/** Retângulo PDF [x0,y0,x1,y1] → retângulo no ecrã, em pontos. */
export function pdfRectToDisplay(r: Box, box: Box, rotation: number): { x: number; y: number; w: number; h: number } {
  const [ax, ay] = pdfToDisplay(r[0], r[1], box, rotation);
  const [bx, by] = pdfToDisplay(r[2], r[3], box, rotation);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/** Ângulo visual da assinatura no ecrã, em graus no sentido dos ponteiros do relógio. */
export const placementAngle = (p: Placement) => p.tilt + p.jitter + p.rot;

/** Canto inferior esquerdo da imagem já rodada, em coordenadas do ecrã. */
export function placementBottomLeft(p: Placement): [number, number] {
  const t = (placementAngle(p) * Math.PI) / 180;
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;
  const lx = -p.w / 2;
  const ly = p.h / 2;
  return [cx + lx * Math.cos(t) - ly * Math.sin(t), cy + lx * Math.sin(t) + ly * Math.cos(t)];
}

/** Acompanha a rotação da página (sentido horário). W×H são as dimensões mostradas antes de rodar. */
export function rotatePlacement(p: Placement, W: number, H: number, delta: number): Placement {
  if (isBox(p)) return rotateBox(p, W, H, delta);
  let { x, y, rot } = p;
  let w0 = W;
  let h0 = H;
  for (let k = 0; k < norm(delta) / 90; k++) {
    const cx = x + p.w / 2;
    const cy = y + p.h / 2;
    const ncx = h0 - cy;
    const ncy = cx;
    x = ncx - p.w / 2;
    y = ncy - p.h / 2;
    rot += 90;
    [w0, h0] = [h0, w0];
  }
  return { ...p, x, y, rot: norm(rot) };
}

/** Retângulos (ocultar/corretor) ficam alinhados com os eixos: a rotação da página troca largura e altura em vez de os inclinar. */
function rotateBox(p: Placement, W: number, H: number, delta: number): Placement {
  let { x, y, w, h } = p;
  let ph = H, pw = W;
  for (let k = 0; k < norm(delta) / 90; k++) {
    const ncx = ph - (y + h / 2);
    const ncy = x + w / 2;
    [w, h] = [h, w];
    x = ncx - w / 2;
    y = ncy - h / 2;
    [pw, ph] = [ph, pw];
  }
  return { ...p, x, y, w, h, rot: 0 };
}
