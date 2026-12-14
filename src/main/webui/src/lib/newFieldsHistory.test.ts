import { describe, expect, it } from 'vitest';
import { historyReducer, type HistoryState } from './history';
import { deletePages, duplicatePages, rotatePages } from './workspace';
import type { Doc } from './types';

const doc: Doc = { pages: [{ id: 'p', src: null, w: 200, h: 300, rot: 0 }], placements: [], newFields: [{ name: 'a', type: 'text', required: false, widgets: [{ pageId: 'p', x: 10, y: 20, w: 80, h: 20 }] }] };
describe('created fields and page history', () => {
  it('rotates, duplicates, deletes and restores fields through undo', () => {
    const initial: HistoryState = { past: [], present: doc, future: [], key: null };
    const rotated = historyReducer(initial, { type: 'commit', fn: d => rotatePages(d, new Set(['p']), 90, new Map()) });
    expect(rotated.present.newFields![0].widgets[0]).toMatchObject({ x: 260, y: 10, w: 20, h: 80 });
    const copied = duplicatePages(rotated.present, new Set(['p']));
    expect(copied.newFields).toHaveLength(2);
    expect(copied.newFields![1].widgets[0].pageId).toBe(copied.pages[1].id);
    expect(deletePages(copied, new Set(['p'])).newFields).toHaveLength(1);
    expect(historyReducer(rotated, { type: 'undo' }).present).toEqual(doc);
  });
});
