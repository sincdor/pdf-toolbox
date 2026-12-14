import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Source } from './types';

export type Presence = boolean | null;
export const hasEntries = (value: unknown): boolean => value instanceof Map ? value.size > 0 : !!value && Object.keys(value).length > 0;
/** A positive finding wins; otherwise an incomplete inspection must not be reported as absent. */
export function combinePresence(values: Presence[]): Presence {
  return values.includes(true) ? true : values.includes(null) ? null : false;
}

const xmpKeys: Record<string, string[]> = {
  Title: ['dc:title'], Author: ['dc:creator'], Subject: ['dc:description'], Keywords: ['pdf:keywords', 'dc:subject'],
  Creator: ['xmp:creatortool'], Producer: ['pdf:producer'], CreationDate: ['xmp:createdate'], ModDate: ['xmp:modifydate'],
};
function strings(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(strings);
  return [];
}
/** Preserve differing Info and XMP values so potentially sensitive values remain visible. */
export function metadataValues(info: Record<string, unknown>, xmp: { get(name: string): unknown } | null): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of [...Object.keys(xmpKeys), 'PDFFormatVersion']) {
    const values = [...strings(info[key]), ...(xmpKeys[key] ?? []).flatMap((name) => strings(xmp?.get(name)))];
    result[key] = [...new Set(values)].join('; ');
  }
  return result;
}

/** Associated files can occur on the catalog, pages, annotations, or other PDF objects. */
export function hasAssociatedFiles(doc: PDFDocument): boolean {
  const seen = new Set<object>();
  const visit = (object: unknown): boolean => {
    if (!(object instanceof PDFDict) && !(object instanceof PDFArray)) return false;
    if (seen.has(object)) return false;
    seen.add(object);
    if (object instanceof PDFDict) {
      const af = object.get(PDFName.of('AF'));
      if (af) {
        const resolved = doc.context.lookup(af);
        if (!(resolved instanceof PDFArray)) throw new Error('Invalid associated files');
        if (resolved.size() > 0) return true;
      }
      return object.entries().some(([, value]) => visit(value));
    }
    return object.asArray().some(visit);
  };
  return visit(doc.catalog) || doc.context.enumerateIndirectObjects().some(([, obj]) => visit(obj));
}

const check = async (fn: () => Promise<boolean>): Promise<Presence> => {
  try { return await fn(); } catch { return null; }
};
export async function inspectPresence(pdf: PDFDocumentProxy, associated: Promise<Presence>): Promise<{ js: Presence; attachments: Presence }> {
  const jsChecks: Promise<Presence>[] = [check(async () => hasEntries(await pdf.getJSActions())), check(() => pdf.hasJSActions())];
  const attachmentChecks: Promise<Presence>[] = [check(async () => hasEntries(await pdf.getAttachments())), associated];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = pdf.getPage(i);
    jsChecks.push(check(async () => hasEntries(await (await page).getJSActions())));
    attachmentChecks.push(check(async () => (await (await page).getAnnotations()).some((a) => a.subtype === 'FileAttachment' || !!a.file)));
  }
  const [js, attachments] = await Promise.all([Promise.all(jsChecks), Promise.all(attachmentChecks)]);
  return { js: combinePresence(js), attachments: combinePresence(attachments) };
}
export async function inspectSource(source: Source) {
  if (!source.pdf) throw new Error('Missing PDF');
  const loaded = PDFDocument.load(source.bytes, { ignoreEncryption: true, updateMetadata: false });
  const associated = check(async () => hasAssociatedFiles(await loaded));
  const [metadata, encrypted, presence] = await Promise.all([
    source.pdf.getMetadata(),
    loaded.then((d) => d.isEncrypted).catch(() => null),
    inspectPresence(source.pdf, associated),
  ]);
  const info = metadata.info as Record<string, unknown>;
  return { info, values: metadataValues(info, metadata.metadata), encrypted, ...presence };
}
