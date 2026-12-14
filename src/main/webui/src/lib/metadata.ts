import { PDFDict, PDFName, type PDFDocument } from 'pdf-lib';
import type { Doc, OutputMetadata } from './types';

export const DEFAULT_OUTPUT_METADATA: OutputMetadata = { title: '', author: '', subject: '', keywords: '', strip: true, producer: false };

export function outputMetadata(meta?: OutputMetadata, forceStrip = false): OutputMetadata {
  const result = { ...DEFAULT_OUTPUT_METADATA, ...meta };
  if (result.strip || forceStrip) return { ...result, strip: true, author: '', subject: '', keywords: '' };
  return result;
}

export function patchOutputMetadata(doc: Doc, patch: Partial<OutputMetadata>): Doc {
  const current = { ...DEFAULT_OUTPUT_METADATA, ...doc.outputMeta };
  const next = { ...current, ...patch };
  if (doc.outputMeta && (Object.keys(next) as (keyof OutputMetadata)[]).every((k) => next[k] === current[k])) return doc;
  return { ...doc, outputMeta: next };
}

export function applyOutputMetadata(pdf: PDFDocument, meta?: OutputMetadata, forceStrip = false) {
  const m = outputMetadata(meta, forceStrip);
  const ref = pdf.context.trailerInfo.Info;
  const info = ref && pdf.context.lookup(ref);
  if (info instanceof PDFDict) {
    for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']) info.delete(PDFName.of(key));
  }
  pdf.catalog.delete(PDFName.of('Metadata'));
  if (m.title.trim()) pdf.setTitle(m.title);
  if (m.author.trim()) pdf.setAuthor(m.author);
  if (m.subject.trim()) pdf.setSubject(m.subject);
  if (m.keywords.trim()) pdf.setKeywords([m.keywords]);
  if (m.producer) pdf.setProducer('Ferramentas PDF');
}
