import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFRawStream, PDFRef, decodePDFRawStream } from 'pdf-lib';
import { decodePageContent } from './contentStreams';
import { tokenizeContent } from './contentText';
import { splitInlineImages } from './inlineImages';
import { isSafeComparisonSource } from './compareSafety';
import { requiresComposedOcr } from './textConversion';
import type { Doc, PageRef, Sources } from './types';

/** Conservative evidence: normalized stream tokens and image resource bytes, never sensitive source data. */
export async function duplicateContent(doc: Doc, page: PageRef, sources: Sources, cache: Map<string, PDFDocument>): Promise<string | undefined> {
  if (!page.src || requiresComposedOcr(doc, page)) return;
  const source = sources.get(page.src);
  if (!source || source.encrypted || !isSafeComparisonSource(source, doc, sources)) return;
  try {
    let pdf = cache.get(page.src);
    if (!pdf) { pdf = await PDFDocument.load(source.bytes, { updateMetadata: false }); cache.set(page.src, pdf); }
    const p = pdf.getPage(page.index), stream = decodePageContent(p);
    const normalized = (content: Uint8Array, resources?: PDFDict) => {
      const split = splitInlineImages(content, pdf!.context, resources);
      return [tokenizeContent(split.content).map(t => [t.kind, t.bytes ?? t.value ?? Array.from(split.content.subarray(t.start, t.end))]), split.images.map(image => [image.dict.toString(), Array.from(image.getContents())])];
    };
    const tokens = normalized(stream, p.node.Resources());
    // Resolve resource references: equal object numbers in different documents do not
    // imply equal fonts, masks, graphics states or nested resources.
    const visiting = new Set<PDFObject>();
    const binding = async (object: PDFObject): Promise<unknown> => {
      if (object instanceof PDFRef) { const resolved = pdf!.context.lookup(object); if (!resolved) throw new Error('Missing resource'); return binding(resolved); }
      if (visiting.has(object)) throw new Error('Cyclic resource');
      visiting.add(object);
      try {
        if (object instanceof PDFRawStream) {
          const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', object.getContents().slice())), b => b.toString(16).padStart(2, '0')).join('');
          return [await binding(object.dict), digest];
        }
        if (object instanceof PDFDict) {
          const entries = object.entries().sort(([a], [b]) => a.toString().localeCompare(b.toString()));
          const values = []; for (const [k, v] of entries) values.push([k.toString(), await binding(v)]); return values;
        }
        if (object instanceof PDFArray) { const values = []; for (const v of object.asArray()) values.push(await binding(v)); return values; }
        return object.toString();
      } finally { visiting.delete(object); }
    };
    const evidence: unknown[] = [], active = new Set<PDFRawStream>();
    const walk = async (resources: PDFDict | undefined, content: Uint8Array): Promise<void> => {
      const ts = tokenizeContent(splitInlineImages(content, pdf!.context, resources).content);
      const objects = resources?.lookup(PDFName.of('XObject'));
      if (!(objects instanceof PDFDict)) return;
      for (let i = 1; i < ts.length; i++) {
        if (ts[i].value !== 'Do' || ts[i - 1].kind !== 'name') continue;
        const label = PDFName.of(ts[i - 1].value!), object = objects.lookup(label);
        if (!(object instanceof PDFRawStream)) continue;
        if (active.has(object)) throw new Error('Cyclic Form');
        const subtype = object.dict.lookup(PDFName.of('Subtype'));
        if (subtype === PDFName.of('Image')) {
          const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', object.getContents().slice())), b => b.toString(16).padStart(2, '0')).join('');
          evidence.push([label.toString(), await binding(object.dict), digest]);
        } else if (subtype === PDFName.of('Form')) {
          active.add(object);
          const form = decodePDFRawStream(object).decode();
          const formResources = (object.dict.lookup(PDFName.of('Resources')) as PDFDict | undefined) ?? resources;
          evidence.push([label.toString(), await binding(object.dict), normalized(form, formResources)]);
          await walk(formResources, form);
          active.delete(object);
        }
      }
    };
    await walk(p.node.Resources(), stream);
    const resources = p.node.Resources();
    if (resources) evidence.push(await binding(resources));
    // Hash the complete evidence with SHA-256 before passing it to the worker.
    const bytes = new TextEncoder().encode(JSON.stringify([tokens, evidence]));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  } catch { return undefined; }
}
