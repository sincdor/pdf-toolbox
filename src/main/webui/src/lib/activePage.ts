/** Reading band for the active page: a thin strip in the upper third of the viewer
 * (30%–40% of its height), where the eye rests while reading. Pixel margins are used
 * because IntersectionObserver percentage root margins are relative to the root's width. */
export function activePageRootMargin(height: number): string {
  const h = Math.max(0, height);
  return `-${Math.round(h * 0.3)}px 0px -${Math.round(h * 0.6)}px 0px`;
}

/** Keep page actions on the visible editor page; fall back after a deletion. */
export function editorPageTarget(pageIds: string[], activeId: string | null): string | null {
  return activeId && pageIds.includes(activeId) ? activeId : pageIds[0] ?? null;
}
