import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument as Reader } from '@cantoo/pdf-lib';
import { defaultProtection, protectPdf, validateProtection } from './encryption';

const options = { ...defaultProtection(), enabled: true, password: 'secret', confirm: 'secret', owner: 'owner', printing: false, copying: false, editing: false };

describe('PDF protection', () => {
  it('validates both passwords', () => {
    expect(() => validateProtection({ ...options, password: '' })).toThrow();
    expect(() => validateProtection({ ...options, confirm: 'wrong' })).toThrow();
    expect(() => validateProtection({ ...options, owner: 'secret' })).toThrow();
    expect(() => validateProtection({ ...options, password: 'é'.repeat(64), confirm: 'é'.repeat(64) })).toThrow();
    expect(() => validateProtection(options)).not.toThrow();
  });
  it('encrypts and reopens only with a correct password', async () => {
    const original = await PDFDocument.create();
    original.addPage();
    const bytes = await original.save();
    expect(await protectPdf(bytes, defaultProtection())).toBe(bytes);
    const protectedBytes = await protectPdf(bytes, options);
    await expect(Reader.load(protectedBytes, { password: 'wrong' })).rejects.toThrow();
    const reopened = await Reader.load(protectedBytes, { password: 'secret' });
    expect(reopened.getPageCount()).toBe(1);
    expect((await Reader.load(protectedBytes, { password: 'owner' })).getPageCount()).toBe(1);
    const raw = await PDFDocument.load(protectedBytes, { ignoreEncryption: true });
    expect(raw.isEncrypted).toBe(true);
  });
  it('protects inline annotation strings and preserves them for PDF.js', async () => {
    const source = await PDFDocument.create();
    const page = source.addPage();
    const annotation = source.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 40, 40],
      Contents: PDFString.of('Customer account 123456789'), T: PDFString.of('Private author') });
    page.node.set(PDFName.of('Annots'), source.context.obj([annotation]));
    const exported = await PDFDocument.create();
    const [copied] = await exported.copyPages(source, [0]);
    exported.addPage(copied);
    const protectedBytes = await protectPdf(await exported.save(), options);
    const raw = new TextDecoder('latin1').decode(protectedBytes);
    expect(raw).not.toContain('Customer account 123456789');
    expect(raw).not.toContain('Private author');
    const loading = getDocument({ data: protectedBytes.slice(), password: 'secret' });
    try {
      const pdf = await loading.promise;
      const annotations = await (await pdf.getPage(1)).getAnnotations();
      expect(annotations).toHaveLength(1);
      expect(annotations[0].contentsObj.str).toBe('Customer account 123456789');
      expect(annotations[0].titleObj.str).toBe('Private author');
    } finally {
      await loading.destroy();
    }
  });
});
