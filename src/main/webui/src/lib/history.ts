import { useCallback, useReducer } from 'react';
import type { Doc } from './types';

const LIMIT = 100;

/** Alterações com a mesma chave só se agrupam se ocorrerem com menos de isto entre si. */
export const MERGE_WINDOW_MS = 1000;

export interface HistoryState { past: Doc[]; present: Doc; future: Doc[]; key: string | null; at?: number }
type Action =
  | { type: 'commit'; fn: (d: Doc) => Doc; key?: string; /** Date.now() */ now?: number }
  | { type: 'reset'; doc: Doc }
  | { type: 'undo' }
  | { type: 'redo' };

export function historyReducer(s: HistoryState, a: Action): HistoryState {
  switch (a.type) {
    case 'commit': {
      const next = a.fn(s.present);
      if (next === s.present) return s;
      // alterações contínuas (ex.: arrastar um slider) agrupam-se numa só entrada
      if (a.key && a.key === s.key && a.now !== undefined && s.at !== undefined && a.now - s.at < MERGE_WINDOW_MS) {
        return { ...s, present: next, future: [], at: a.now };
      }
      return { past: [...s.past, s.present].slice(-LIMIT), present: next, future: [], key: a.key ?? null, at: a.now };
    }
    case 'reset': return { past: [], present: a.doc, future: [], key: null };
    case 'undo':
      if (!s.past.length) return s;
      return { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], key: null, at: undefined };
    case 'redo':
      if (!s.future.length) return s;
      return { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), key: null, at: undefined };
  }
}

export type Commit = (fn: (d: Doc) => Doc, key?: string) => void;

export function useHistory(initial: Doc) {
  const [s, dispatch] = useReducer(historyReducer, { past: [], present: initial, future: [], key: null });
  const commit: Commit = useCallback((fn, key) => dispatch({ type: 'commit', fn, key, now: Date.now() }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const reset = useCallback((doc: Doc) => dispatch({ type: 'reset', doc }), []);
  return { doc: s.present, historyDocs: [...s.past, s.present, ...s.future], commit, reset, undo, redo, canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
}

/** Source IDs needed by any reachable undo or redo state. */
export function historySourceIds(docs: Doc[]): Set<string> {
  return new Set(docs.flatMap(d => [...d.pages.flatMap(p => p.src ? [p.src] : []), ...(d.sensitiveSources ?? [])]));
}
