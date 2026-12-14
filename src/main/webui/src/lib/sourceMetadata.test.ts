import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { combinePresence, hasAssociatedFiles, inspectPresence, metadataValues } from './sourceMetadata';

function pdfMock(overrides: Record<string, unknown> = {}): PDFDocumentProxy {
  return {
    numPages: 1,
    getJSActions: async () => null,
    hasJSActions: async () => false,
    getAttachments: async () => null,
    getPage: async () => ({ getJSActions: async () => null, getAnnotations: async () => [] }),
    ...overrides,
  } as unknown as PDFDocumentProxy;
}
describe('source metadata inspection', () => {
  it('shows XMP values, including conflicting sensitive values and arrays', () => {
    const xmp: Record<string, unknown> = { 'dc:creator': ['XMP author', 'Second author'], 'xmp:creatortool': 'Private path', 'dc:title': 'XMP title' };
    expect(metadataValues({ Author: 'Info author' }, { get: (key) => xmp[key] })).toMatchObject({
      Author: 'Info author; XMP author; Second author', Creator: 'Private path', Title: 'XMP title',
    });
  });
  it('detects page file annotations and form JavaScript even when catalog checks are empty', async () => {
    const pdf = pdfMock({ hasJSActions: async () => true, getPage: async () => ({ getJSActions: async () => null, getAnnotations: async () => [{ subtype: 'FileAttachment' }] }) });
    expect(await inspectPresence(pdf, Promise.resolve(false))).toEqual({ js: true, attachments: true });
  });
  it('detects page JavaScript independently', async () => {
    const pdf = pdfMock({ getPage: async () => ({ getJSActions: async () => ({ Open: ['script'] }), getAnnotations: async () => [] }) });
    expect(await inspectPresence(pdf, Promise.resolve(false))).toEqual({ js: true, attachments: false });
  });
  it('reports unknown on failed checks unless another check finds a positive', async () => {
    const pdf = pdfMock({ getPage: async () => { throw new Error('failure'); } });
    expect(await inspectPresence(pdf, Promise.resolve(false))).toEqual({ js: null, attachments: null });
    expect(combinePresence([null, true, false])).toBe(true);
    expect(combinePresence([false, false])).toBe(false);
  });
  it('finds associated files on a page even without a name tree', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.node.set(PDFName.of('AF'), doc.context.obj([{ Type: 'Filespec' }]));
    expect(hasAssociatedFiles(doc)).toBe(true);
    page.node.delete(PDFName.of('AF'));
    expect(hasAssociatedFiles(doc)).toBe(false);
  });
});
