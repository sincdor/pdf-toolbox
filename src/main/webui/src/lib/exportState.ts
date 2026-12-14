import type { PageRef } from './types';

export function exportScope(scope: 'all' | 'selection', pages: PageRef[], selection: Set<string>): 'all' | 'selection' {
  return scope === 'selection' && pages.some(page => selection.has(page.id)) ? 'selection' : 'all';
}

export function exportDocumentKey(pages: PageRef[]): string {
  return [...new Set(pages.map(page => page.src).filter((id): id is string => id !== null))].sort().join('|') || (pages.length ? 'blank:' + pages[0].id : '');
}

/** Changes when the document or its redaction filename policy changes. */
export function exportNameKey(pages: PageRef[], redacted: boolean): string {
  return JSON.stringify([exportDocumentKey(pages), redacted]);
}

export function exportNameForPolicy(currentName: string, defaultName: string, previousKey: string, nextKey: string): string {
  return previousKey === nextKey ? currentName : defaultName;
}
