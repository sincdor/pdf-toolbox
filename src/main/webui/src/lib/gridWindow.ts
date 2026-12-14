/** P15: grelha do organizador renderiza por lotes, à medida que se desce. */
export const INITIAL_PAGE_LIMIT = 60;
export const PAGE_BATCH = 48;

/** O limite cresce um lote até cobrir todas as páginas (nunca recua nem ultrapassa o total). */
export function nextLimit(limit: number, total: number): number {
  if (limit >= total) return total;
  return Math.min(total, limit + PAGE_BATCH);
}

export const hasMore = (limit: number, total: number) => limit < total;

/** Half-open item window aligned to whole rows, with overscan on both sides. */
export function gridWindow(total: number, columns: number, rowHeight: number, scrollTop: number, height: number, overscan = 2) {
  columns = Math.max(1, Math.floor(columns));
  const rows = Math.ceil(total / columns);
  const startRow = Math.min(rows, Math.max(0, Math.floor(Math.max(0, scrollTop) / rowHeight) - overscan));
  const endRow = Math.min(rows, Math.max(startRow, Math.ceil((Math.max(0, scrollTop) + height) / rowHeight) + overscan));
  return { start: startRow * columns, end: Math.min(total, endRow * columns), before: startRow * rowHeight, after: (rows - endRow) * rowHeight };
}
