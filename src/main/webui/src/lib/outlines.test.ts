import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from 'pdf-lib';
import { validateOutline, writeOutline, type OutlineItem } from './outlines';

describe('PDF outlines', () => {
  it('writes a nested tree with final page references and Unicode titles', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage(); pdf.addPage();
    writeOutline(pdf, [{ title: 'Capítulo', pageIndex: 1, children: [{ title: 'Subsecção', pageIndex: 0, children: [] }] }, { title: 'End', pageIndex: 0, children: [] }]);
    const loaded = await PDFDocument.load(await pdf.save());
    const root = loaded.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    expect(root.lookup(PDFName.of('Count'), PDFNumber).asNumber()).toBe(3);
    const first = root.lookup(PDFName.of('First'), PDFDict);
    expect(first.lookup(PDFName.of('Title'), PDFHexString).decodeText()).toBe('Capítulo');
    expect(first.lookup(PDFName.of('Dest'), PDFArray).get(0)).toBe(loaded.getPage(1).ref);
    const child = first.lookup(PDFName.of('First'), PDFDict);
    expect(child.lookup(PDFName.of('Dest'), PDFArray).get(0)).toBe(loaded.getPage(0).ref);
    expect(first.lookup(PDFName.of('Next'), PDFDict).lookup(PDFName.of('Prev'), PDFDict)).toBe(first);
  });
  it('rejects invalid destinations, blank titles and cycles before mutation', async () => {
    const pdf = await PDFDocument.create(); pdf.addPage();
    expect(validateOutline([{ title: 'x', pageIndex: 1, children: [] }], 1)).toBe(false);
    expect(validateOutline([{ title: ' ', pageIndex: 0, children: [] }], 1)).toBe(false);
    const cycle: OutlineItem = { title: 'x', pageIndex: 0, children: [] }; cycle.children.push(cycle);
    expect(() => writeOutline(pdf, [cycle])).toThrow();
    expect(pdf.catalog.get(PDFName.of('Outlines'))).toBeUndefined();
  });
});
