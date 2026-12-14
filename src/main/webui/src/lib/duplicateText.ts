import { isSafeComparisonSource } from './compareSafety';
import { requiresComposedOcr } from './textConversion';
import type { Doc, PageRef, Sources } from './types';

/** Do not read source text from cropped, marked, or redaction-sensitive content. */
export async function duplicateSourceText(doc: Doc, page: PageRef, sources: Sources): Promise<string | undefined> {
  if (page.src === null || requiresComposedOcr(doc, page)) return undefined;
  const source = sources.get(page.src);
  if (!source?.pdf || !isSafeComparisonSource(source, doc, sources)) return undefined;
  const content = await (await source.pdf.getPage(page.index + 1)).getTextContent();
  return content.items.flatMap(item => 'str' in item ? [item.str] : []).join(' ');
}
