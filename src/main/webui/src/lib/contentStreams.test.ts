import { expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { decodePageContent } from './contentStreams';
import { textShowOperations } from './contentText';

it('decodes and joins an array of compressed streams in order', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const a = doc.context.register(doc.context.flateStream('BT /F1 12 Tf'));
  const b = doc.context.register(doc.context.flateStream('(Hello) Tj ET'));
  page.node.set(PDFName.of('Contents'), doc.context.obj([a, b]));
  const reloaded = await PDFDocument.load(await doc.save());
  const data = decodePageContent(reloaded.getPage(0));
  expect(textShowOperations(data)[0].operands[0].bytes).toEqual([72, 101, 108, 108, 111]);
});

it('can replace a known Helvetica operand and extract the replacement after saving', async () => {
  const { StandardFonts } = await import('pdf-lib');
  const { replaceStringOperand } = await import('./contentText');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Original', { font, x: 50, y: 100, size: 12 });
  const reloaded = await PDFDocument.load(await doc.save());
  const loadedPage = reloaded.getPage(0);
  const content = decodePageContent(loadedPage);
  const op = textShowOperations(content).find(x => x.operator === 'Tj')!;
  const updated = replaceStringOperand(content, op.operands[0], Uint8Array.from('Changed', c => c.charCodeAt(0)));
  loadedPage.node.set(PDFName.of('Contents'), reloaded.context.register(reloaded.context.flateStream(updated)));
  const task = pdfjs.getDocument({ data: await reloaded.save(), useSystemFonts: true, verbosity: 0 });
  const loaded = await task.promise;
  const text = (await (await loaded.getPage(1)).getTextContent()).items.map(x => 'str' in x ? x.str : '').join(' ');
  expect(text).toContain('Changed');
  expect(text).not.toContain('Original');
  await task.destroy();
});
