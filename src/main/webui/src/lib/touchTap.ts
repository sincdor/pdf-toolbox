/** A touch that moves beyond this distance is navigation, not a placement tap. */
export function touchTapMoved(startX: number, startY: number, x: number, y: number): boolean {
  return Math.hypot(x - startX, y - startY) > 10;
}
