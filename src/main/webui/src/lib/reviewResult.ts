import type { DiffPart } from './wordDiff';

/** Keep the original document order when exporting a reviewed removal. */
export function remainingPageIds(pages: { id: string }[], removed: Set<string>): string[] {
  return pages.filter(page => !removed.has(page.id)).map(page => page.id);
}

export function comparisonReport(results: { diff: DiffPart[]; visualChanged: boolean; missing: boolean }[], labels: { page: (n: number, total: number) => string; visualChanged: string; visualSame: string; missing: string }): string {
  return results.map((result, index) => [labels.page(index + 1, results.length), result.missing ? labels.missing : '', result.visualChanged ? labels.visualChanged : labels.visualSame, result.diff.map(part => `${part.kind === 'add' ? '+ ' : part.kind === 'remove' ? '- ' : '  '}${part.text}`).join('\n')].filter(Boolean).join('\n')).join('\n\n') + '\n';
}
