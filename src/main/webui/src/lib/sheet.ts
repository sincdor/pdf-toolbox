/** A deliberate downward swipe on the sheet handle dismisses the sheet. */
export function shouldDismissSheet(dx: number, dy: number): boolean {
  return dy > 80 && dy > Math.abs(dx) * 1.5;
}
