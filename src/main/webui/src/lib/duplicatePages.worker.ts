import { fingerprint, groupDuplicates, matchComparison, measurePages, type Comparison, type PageFingerprint } from './duplicatePages';

type Input = { id: string; width: number; height: number; pixels: Uint8ClampedArray; marked: boolean; text?: string; content?: string };
let pages: PageFingerprint[] = [];
let cache = new Map<string, Comparison | null>();
const key = (a: string, b: string) => JSON.stringify([a, b]);
self.onmessage = (event: MessageEvent<{ type: 'analyze'; pages: Input[] } | { type: 'group'; sensitivity: number; revision: number }>) => {
  const message = event.data;
  if (message.type === 'analyze') {
    pages = message.pages.map(p => fingerprint(p.id, p.pixels, p.width, p.height, p.marked, p.text, p.content));
    cache = new Map();
    for (let i = 0; i < pages.length; i++) {
      for (let j = i + 1; j < pages.length; j++) cache.set(key(pages[i].id, pages[j].id), measurePages(pages[i], pages[j]));
      self.postMessage({ type: 'progress', count: i + 1 });
    }
    self.postMessage({ type: 'ready' });
  } else {
    const groups = groupDuplicates(pages, message.sensitivity, (a, b, sensitivity) => matchComparison(cache.get(key(a.id, b.id)) ?? null, sensitivity));
    self.postMessage({ type: 'groups', revision: message.revision, groups: groups.map(g => ({ exact: g.exact, confidence: g.confidence, pages: g.pages.map(({ id, width, height, marked }) => ({ id, width, height, marked })) })) });
  }
};
