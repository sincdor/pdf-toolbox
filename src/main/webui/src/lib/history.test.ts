import { it, expect } from "vitest";

it('retains sources from undo, redo, and sensitive-source history', async () => {
  const { historySourceIds } = await import('./history');
  const docs = [{ pages: [{ id: 'p', src: 'old', index: 0, rot: 0 }], placements: [], sensitiveSources: ['sensitive'] }, { pages: [], placements: [] }] as import('./types').Doc[];
  expect(historySourceIds(docs)).toEqual(new Set(['old', 'sensitive']));
  expect(historySourceIds(docs.slice(1)).size).toBe(0);
});


it('undoes an import as a normal history entry after undoing an edit', async () => {
  const { historyReducer } = await import('./history');
  const empty = { pages: [], placements: [] };
  const imported = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [] };
  let state = { past: [], present: empty, future: [], key: null } as import('./history').HistoryState;
  state = historyReducer(state, { type: 'commit', fn: () => imported });
  state = historyReducer(state, { type: 'commit', fn: d => ({ ...d, pages: d.pages.map(p => ({ ...p, rot: 90 })) }) });
  state = historyReducer(state, { type: 'undo' });
  expect(state.present).toEqual(imported);
  state = historyReducer(state, { type: 'undo' });
  expect(state.present).toEqual(empty);
  state = historyReducer(state, { type: 'redo' });
  expect(state.present).toEqual(imported);
});
