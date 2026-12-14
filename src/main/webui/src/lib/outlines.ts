import { PDFDocument, PDFHexString, PDFName, PDFRef } from 'pdf-lib';

/** A bookmark points to a page in the final document, not a source PDF. */
export interface OutlineItem {
  title: string;
  pageIndex: number;
  children: OutlineItem[];
}

/** Validate untrusted outline data before writing any PDF objects. */
export function validateOutline(items: OutlineItem[], pageCount: number): boolean {
  let count = 0;
  const seen = new Set<unknown>();
  const visit = (nodes: OutlineItem[], depth: number): boolean => {
    if (!Array.isArray(nodes) || depth > 32 || seen.has(nodes)) return false;
    seen.add(nodes);
    for (const item of nodes) {
      if (!item || typeof item !== 'object' || seen.has(item)) return false;
      seen.add(item);
      if (++count > 5000 || typeof item.title !== 'string' || !item.title.trim() || item.title.length > 1000 ||
          !Number.isInteger(item.pageIndex) || item.pageIndex < 0 || item.pageIndex >= pageCount ||
          !visit(item.children, depth + 1)) return false;
    }
    return true;
  };
  return Number.isInteger(pageCount) && pageCount >= 0 && visit(items, 0);
}

/** Write a new outline with destinations referencing pages in this document. */
export function writeOutline(pdf: PDFDocument, items: OutlineItem[]): void {
  if (!validateOutline(items, pdf.getPageCount())) throw new Error('Invalid outline');
  if (!items.length) return;
  const ctx = pdf.context;
  const root = ctx.obj({ Type: 'Outlines' });
  const rootRef = ctx.register(root);
  const pages = pdf.getPages();
  const writeLevel = (nodes: OutlineItem[], parent: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const dicts = nodes.map(() => ctx.obj({}));
    const refs = dicts.map(d => ctx.register(d));
    let count = nodes.length;
    nodes.forEach((node, i) => {
      const dict = dicts[i];
      dict.set(PDFName.of('Title'), PDFHexString.fromText(node.title));
      dict.set(PDFName.of('Parent'), parent);
      dict.set(PDFName.of('Dest'), ctx.obj([pages[node.pageIndex].ref, 'Fit']));
      if (i) dict.set(PDFName.of('Prev'), refs[i - 1]);
      if (i + 1 < refs.length) dict.set(PDFName.of('Next'), refs[i + 1]);
      if (node.children.length) {
        const child = writeLevel(node.children, refs[i]);
        dict.set(PDFName.of('First'), child.first);
        dict.set(PDFName.of('Last'), child.last);
        dict.set(PDFName.of('Count'), ctx.obj(child.count));
        count += child.count;
      }
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };
  const result = writeLevel(items, rootRef);
  root.set(PDFName.of('First'), result.first);
  root.set(PDFName.of('Last'), result.last);
  root.set(PDFName.of('Count'), ctx.obj(result.count));
  pdf.catalog.set(PDFName.of('Outlines'), rootRef);
}
