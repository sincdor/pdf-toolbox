import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFStream, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, type PDFPage } from 'pdf-lib';

const name = PDFName.of;
const numbers = (array: PDFArray | undefined, count: number): number[] | undefined => {
  if (!array || array.size() !== count) return undefined;
  const values = Array.from({ length: count }, (_, i) => array.lookupMaybe(i, PDFNumber)?.asNumber());
  return values.every((v): v is number => v !== undefined && Number.isFinite(v)) ? values : undefined;
};

/** Paint printable normal appearances into page content, retaining their own Form XObject matrix. */
export function flattenPrintableAnnotations(pdf: PDFDocument, pages: PDFPage[] = pdf.getPages()): void {
  for (const page of pages) {
    const annots = page.node.lookupMaybe(name('Annots'), PDFArray);
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookupMaybe(i, PDFDict);
      if (!annot) continue;
      const flags = annot.lookupMaybe(name('F'), PDFNumber)?.asNumber() ?? 0;
      if (!(flags & 4) || (flags & 3)) continue;
      const ap = annot.lookupMaybe(name('AP'), PDFDict);
      let normal = ap?.lookup(name('N'));
      if (normal instanceof PDFDict) {
        const state = annot.lookupMaybe(name('AS'), PDFName);
        normal = state ? normal.lookup(state) : undefined;
      }
      if (!(normal instanceof PDFStream)) continue;
      const rect = numbers(annot.lookupMaybe(name('Rect'), PDFArray), 4);
      const bbox = numbers(normal.dict.lookupMaybe(name('BBox'), PDFArray), 4);
      const m = numbers(normal.dict.lookupMaybe(name('Matrix'), PDFArray), 6) ?? [1, 0, 0, 1, 0, 0];
      if (!rect || !bbox) throw new Error('Invalid printable annotation appearance');
      const xs: number[] = [], ys: number[] = [];
      for (const x of [bbox[0], bbox[2]]) for (const y of [bbox[1], bbox[3]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
      const left = Math.min(...xs), bottom = Math.min(...ys), width = Math.max(...xs) - left, height = Math.max(...ys) - bottom;
      if (width <= 0 || height <= 0) throw new Error('Invalid printable annotation appearance');
      const sx = Math.abs(rect[2] - rect[0]) / width, sy = Math.abs(rect[3] - rect[1]) / height;
      const ref = pdf.context.getObjectRef(normal) ?? pdf.context.register(normal);
      const key = page.node.newXObject('Annotation', ref);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, Math.min(rect[0], rect[2]) - left * sx, Math.min(rect[1], rect[3]) - bottom * sy), drawObject(key), popGraphicsState());
    }
  }
}
