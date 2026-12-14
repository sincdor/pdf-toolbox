import { decodePDFRawStream, PDFArray, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib';

/** Decode page streams in their original order. Separators preserve token boundaries. */
export function decodePageContent(page: PDFPage): Uint8Array {
  const context = page.doc.context;
  const contents = page.node.get(PDFName.of('Contents'));
  if (!contents) return new Uint8Array();
  const value = context.lookup(contents);
  const streams = value instanceof PDFArray ? value.asArray().map(ref => context.lookup(ref)) : [value];
  const chunks = streams.map(stream => {
    if (!(stream instanceof PDFRawStream)) throw new Error('Unsupported content stream');
    return decodePDFRawStream(stream).decode();
  });
  const result = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length + 1, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; result[offset++] = 10; }
  return result;
}
