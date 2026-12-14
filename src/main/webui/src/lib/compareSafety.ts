import { redactedSourceIds } from './redact';
import type { Doc, Source, Sources } from './types';

/** Exclude sensitive sources and byte-identical copies, including newly loaded files. */
export function isSafeComparisonSource(source: Pick<Source, 'id' | 'bytes'>, doc: Doc, sources: Sources): boolean {
  const sensitive = redactedSourceIds(doc);
  if (sensitive.has(source.id)) return false;
  for (const id of sensitive) {
    const bytes = sources.get(id)?.bytes;
    if (bytes && bytes.length === source.bytes.length && bytes.every((b, i) => b === source.bytes[i])) return false;
  }
  return true;
}

/** Identify original image bytes without retaining them after conversion. */
export async function inputFingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function isSafeInput(bytes: Uint8Array, isImage: boolean, doc: Doc, sources: Sources): Promise<boolean> {
  if (!isSafeComparisonSource({ id: '', bytes }, doc, sources)) return false;
  if (!isImage) return true;
  const sensitive = [...redactedSourceIds(doc)].map(id => sources.get(id)).filter((s): s is Source => !!s);
  // Legacy restored image sources lack a fingerprint; fail closed.
  if (sensitive.some(s => !s.originalFingerprint && !/\.pdf$/i.test(s.name))) return false;
  const hash = await inputFingerprint(bytes);
  return !sensitive.some(s => s.originalFingerprint === hash);
}
