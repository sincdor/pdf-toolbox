import { PDFDocument } from 'pdf-lib';
import { applyOutputMetadata } from './metadata';
import { exportRasterPageIds } from './redact';
import type { Doc, PageRef, Sources } from './types';

/** Apply the same sensitive-source policy after all export transformations. */
export async function finalizeExportMetadata(bytes: Uint8Array, doc: Doc, pages: PageRef[], sources: Sources): Promise<Uint8Array> {
  const output = await PDFDocument.load(bytes, { updateMetadata: false });
  applyOutputMetadata(output, doc.outputMeta, exportRasterPageIds(doc, pages, sources).size > 0);
  return output.save();
}
