import { expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { hasSignatureDictionary, invokesXObject, standardWinAnsiFont } from './contentSafety';

it('rejects XObject invocations while ignoring their names inside strings and comments', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  expect(invokesXObject(bytes('BT (Do) Tj ET % Do\n /Shared Do'))).toBe(true);
  expect(invokesXObject(bytes('BT (Do) Tj ET % Do'))).toBe(false);
});

it('accepts only built-in WinAnsi fonts without custom mappings', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Hello', { font });
  await doc.save();
  const fonts = page.node.Resources()!.lookup(PDFName.of('Font'));
  const key = (fonts as import('pdf-lib').PDFDict).keys()[0];
  expect(standardWinAnsiFont(page, key.decodeText())).toBe('Helvetica');
  const dict = (fonts as import('pdf-lib').PDFDict).lookup(key) as import('pdf-lib').PDFDict;
  dict.set(PDFName.of('ToUnicode'), doc.context.obj({}));
  expect(standardWinAnsiFont(page, key.decodeText())).toBeUndefined();
});

it('detects a signature dictionary', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  expect(hasSignatureDictionary(page)).toBe(false);
  doc.context.register(doc.context.obj({ Type: 'Sig', ByteRange: [0, 1, 2, 3] }));
  expect(hasSignatureDictionary(page)).toBe(true);
});

it('encodes WinAnsi glyphs and rejects missing characters', async () => {
  const { encodeStandardReplacement } = await import('./contentSafety');
  const result = await encodeStandardReplacement('Helvetica', 'Café');
  expect(Array.from(result!.bytes)).toEqual([67, 97, 102, 233]);
  expect(result!.width).toBeGreaterThan(0);
  expect(await encodeStandardReplacement('Helvetica', '🙂')).toBeUndefined();
});

it('detects use of a shared form XObject on each page', async () => {
  const { decodePageContent } = await import('./contentStreams');
  const source = await PDFDocument.create();
  source.addPage().drawText('Shared');
  const target = await PDFDocument.create();
  const [embedded] = await target.embedPdf(await source.save());
  target.addPage().drawPage(embedded);
  target.addPage().drawPage(embedded);
  const reloaded = await PDFDocument.load(await target.save());
  expect(reloaded.getPages().map(page => invokesXObject(decodePageContent(page)))).toEqual([true, true]);
});

it('detects AcroForm signature flags and unsigned signature fields', async () => {
  const doc = await PDFDocument.create(); const page = doc.addPage();
  const form = doc.context.obj({ SigFlags: 1, Fields: [] });
  doc.catalog.set(PDFName.of('AcroForm'), form);
  expect(hasSignatureDictionary(page)).toBe(true);
  form.delete(PDFName.of('SigFlags'));
  doc.context.register(doc.context.obj({ FT: 'Sig' }));
  expect(hasSignatureDictionary(page)).toBe(true);
});
