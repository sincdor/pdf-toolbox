/** Gesto de pinçar com dois dedos (zoom do editor em ecrãs táteis): matemática pura. */
export type Pt = { x: number; y: number };

/** Distância entre os dois dedos (amplitude do gesto). */
export function pinchDist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Centro do gesto (ponto médio entre os dois dedos). */
export function pinchMid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Zoom resultante: proporcional à variação da distância entre os dedos, com limites. */
export function pinchZoom(startDist: number, startZoom: number, dist: number, min: number, max: number): number {
  if (!(startDist > 0)) return Math.max(min, Math.min(max, startZoom));
  return Math.max(min, Math.min(max, startZoom * (dist / startDist)));
}

/** Ponto do conteúdo (px com zoom 1) que estava diretamente sob o centro do gesto. */
export function pinchAnchor(scroll: Pt, mid: Pt, view: Pt, zoom: number): Pt {
  return { x: (scroll.x + mid.x - view.x) / zoom, y: (scroll.y + mid.y - view.y) / zoom };
}

/** Scroll que mantém o ponto `anchor` do conteúdo sob o centro atual do gesto. */
export function pinchScroll(anchor: Pt, mid: Pt, view: Pt, zoom: number): Pt {
  return { x: anchor.x * zoom - (mid.x - view.x), y: anchor.y * zoom - (mid.y - view.y) };
}

/**
 * P10: decide se um pointerdown passa a pertencer ao pinçar.
 * `activeTouches` conta os toques ativos no viewpoint das páginas, incluindo o
 * toque atual: o toque atual insere-se no mapa no handler de captura (fase
 * 'capture') ANTES de o handler da página/marca correr na fase de destino. Por
 * isso 1 toque é ainda uma interação de dedo único com a marca/página, e só 2+
 * toques (existe já outro dedo em terra) é que formam um pinçar.
 */
export function pinchOwnsTouch(activeTouches: number): boolean {
  return activeTouches >= 2;
}
