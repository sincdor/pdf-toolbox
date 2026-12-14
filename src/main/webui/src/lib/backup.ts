import type { SavedSession } from './storage';
import type { Signature } from './signatures';
import { AppError } from './errors';
import { validBackupPng } from './backupImage';
import { normalizeFields, validateNewFields } from './createForms';
import { validateOutlineTree } from './outlineTree';
import type { StorageLike } from './storage';

export const BACKUP_LIMIT = 100 * 1024 * 1024;
type Check = (v: unknown) => boolean;
const str: Check = v => typeof v === 'string' && v.length <= 10000;
const id: Check = v => typeof v === 'string' && v.length > 0 && v.length <= 256;
const num: Check = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000000;
const dimension: Check = v => num(v) && (v as number) > 0;
const pageRotation: Check = v => num(v) && Number.isInteger(v) && (v as number) % 90 === 0;
const bool: Check = v => typeof v === 'boolean';
const choice = (...values: unknown[]): Check => v => values.includes(v);
const array = (check: Check, max: number): Check => v => Array.isArray(v) && v.length <= max && v.every(check);
const shape = (required: Record<string, Check>, optional: Record<string, Check> = {}): Check => v => {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).every(k => Object.hasOwn(required, k) || Object.hasOwn(optional, k)) && Object.entries(required).every(([k, check]) => Object.hasOwn(o, k) && check(o[k])) && Object.entries(optional).every(([k, check]) => !Object.hasOwn(o, k) || check(o[k]));
};
const record = (check: Check, max = 10000): Check => v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).length <= max && Object.entries(v).every(([k, val]) => id(k) && !['__proto__', 'constructor', 'prototype'].includes(k) && check(val));
const b64: Check = v => {
  if (typeof v !== 'string' || v.length > BACKUP_LIMIT || v.length % 4 !== 0) return false;
  const padding = v.endsWith('==') ? 2 : v.endsWith('=') ? 1 : 0;
  for (let i = 0; i < v.length - padding; i++) {
    const c = v.charCodeAt(i);
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 43 || c === 47)) return false;
  }
  return true;
};
const signature: Check = v => {
  if (!shape({ id, dataUrl: v => typeof v === 'string' && v.length <= 8 * 1024 * 1024, w: num, h: num })(v)) return false;
  const s = v as Signature;
  if (!Number.isInteger(s.w) || !Number.isInteger(s.h) || s.w < 1 || s.h < 1 || s.w > 8192 || s.h > 8192 || !s.dataUrl.startsWith('data:image/png;base64,') || !b64(s.dataUrl.slice(22))) return false;
  try { return validBackupPng(atob(s.dataUrl.slice(22)), s.w, s.h); } catch { return false; }
};
// Every serialized signature occupies at least one character; the file size cap
// therefore also gives a finite, format-wide collection bound.
export const MAX_BACKUP_SIGNATURES = BACKUP_LIMIT;
const signatures = array(signature, MAX_BACKUP_SIGNATURES);
const ink = { color: choice('blue', 'black', 'navy', 'gel'), pressure: num, variation: num, tilt: num };
const rect = { x: num, y: num, w: dimension, h: dimension };
const page: Check = v => shape({ id, src: choice(null), w: dimension, h: dimension, rot: pageRotation }, { crop: shape(rect), fitA4: bool })(v) || shape({ id, src: id, index: v => num(v) && Number.isInteger(v) && (v as number) >= 0, rot: pageRotation }, { crop: shape(rect), fitA4: bool })(v);
const placement = shape({ id, pageId: id, sigId: str, ...ink, ...rect, jitter: num, seed: v => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000000000, rot: num }, { kind: choice('signature', 'text', 'check', 'cross', 'stamp', 'redact', 'whiteout'), text: str, style: choice('typed', 'hand'), stampText: str, stampColor: choice('red', 'blue', 'green'), fontSize: dimension });
const outlineNode: Check = v => shape({ id, title: str, pageId: id, children: array(outlineNode, 5000) }, { from: id })(v);
const field = shape({ name: id, type: choice('text', 'checkbox', 'radio', 'dropdown', 'date', 'signature'), required: bool, widgets: array(shape({ pageId: id, ...rect }, { option: str }), 1000) }, { options: array(str, 1000), defaultValue: v => str(v) || bool(v), fontSize: num, maxLength: num });
const doc = shape({ pages: array(page, 10000), placements: array(placement, 20000) }, {
  contentEdits: array(shape({ pageId: id, start: num, original: array(num, 100000), font: str, originalAdvance: num, replacementAdvance: num, charSpacing: num, wordSpacing: num, fontSize: dimension, originalWidth: num, text: str, bytes: array(num, 100000) }, { formPath: array(v => num(v) && Number.isInteger(v) && (v as number) >= 0, 4), signedConfirmed: bool, originalText: str, visibleAdvance: num, fontChars: array(str, 256), fontWidths: array(num, 256) }), 20000),
  outputMeta: shape({ title: str, author: str, subject: str, keywords: str, strip: bool, producer: bool }), newFields: array(field, 1000), flattenNewFields: bool, outline: array(outlineNode, 5000), formValues: record(record(v => str(v) || bool(v))), sensitiveSources: array(id, 1000),
  decorations: shape({}, { pageNumbers: shape({ enabled: bool, position: choice('bottom-center', 'bottom-right', 'bottom-left', 'top-center', 'top-right', 'top-left'), format: choice('n', 'n-of-total', 'page-n', 'page-n-of-total'), startAt: num, skipFirst: bool, fontSize: dimension }), watermark: shape({ enabled: bool, text: str, opacity: v => num(v) && (v as number) >= 0 && (v as number) <= 1, angle: num, fontSize: dimension, color: v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) }) })
});
const settings = shape({ city: str, dateFmt: choice('short', 'long') });
const session = shape({ version: choice(1), date: v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9999999999999, doc, sources: array(shape({ id, name: str, bytes: b64 }, { originalFingerprint: str }), 1000), sigs: signatures, ink: shape(ink), settings }, { archivedSigs: signatures });
const prefs = shape({}, { lang: choice('pt', 'en'), theme: choice('light', 'dark'), tours: shape({}, { organize: bool, sign: bool }), city: str, dateFormat: choice('short', 'long'), ink: shape(ink) });
export interface Backup { version: 1; signatures: Signature[]; preferences: { lang?: 'pt' | 'en'; theme?: 'light' | 'dark'; tours?: { organize?: boolean; sign?: boolean }; city?: string; dateFormat?: 'short' | 'long'; ink?: SavedSession['ink'] }; session: (Omit<SavedSession, 'sources'> & { sources: { id: string; name: string; bytes: string; originalFingerprint?: string }[] }) | null }
const backup = shape({ version: choice(1), signatures, preferences: prefs, session: v => v === null || session(v) });
export function parseBackup(text: string): Backup {
  try { if (text.length > BACKUP_LIMIT) throw 0; const v: unknown = JSON.parse(text); if (!backup(v)) throw 0; const result = v as Backup; if (new Set(result.signatures.map(s => s.id)).size !== result.signatures.length) throw 0; if (result.session) { const { doc, sources, sigs, archivedSigs = [] } = result.session; const sourceIds = new Set(sources.map(s => s.id)); const pageIds = new Set(doc.pages.map(p => p.id)); const signatureIds = new Set([...sigs, ...archivedSigs].map(s => s.id)); if (sourceIds.size !== sources.length || pageIds.size !== doc.pages.length || doc.pages.some(p => p.src !== null && !sourceIds.has(p.src)) || doc.placements.some(p => !pageIds.has(p.pageId) || ((p.kind === undefined || p.kind === 'signature') && !signatureIds.has(p.sigId))) || (doc.newFields !== undefined && (!validateNewFields(doc.newFields) || doc.newFields.some(f => f.widgets.some(w => !pageIds.has(w.pageId))))) || (doc.outline !== undefined && !validateOutlineTree(doc.outline, pageIds)) || (doc.sensitiveSources ?? []).some(id => !sourceIds.has(id))) throw 0; } return result; } catch { throw new AppError(t => t.backup.invalid); }
}
/** Validate every source with the editor's PDF reader before offering an import. */
export async function validateBackupSources(value: Backup, read: (bytes: Uint8Array, name: string) => Promise<number>): Promise<void> {
  try {
    if (!value.session) return;
    const counts = new Map<string, number>();
    for (const source of value.session.sources) {
      const bytes = decode(source.bytes);
      if (!bytes.length) throw new Error('Empty PDF');
      const count = await read(bytes, source.name);
      if (!Number.isInteger(count) || count < 1) throw new Error('Invalid PDF');
      counts.set(source.id, count);
    }
    if (value.session.doc.pages.some(page => page.src !== null && page.index >= (counts.get(page.src) ?? 0))) throw new Error('Invalid page reference');
  } catch { throw new AppError(t => t.backup.invalid); }
}

/** Only imported workspaces or an already pending workspace should override active autosaves. */
export function pendingBackupWorkspace(mode: 'merge' | 'replace', selected: SavedSession | null, imported: SavedSession | null, pending: SavedSession | null): SavedSession | null {
  return selected?.doc.pages.length && (mode === 'replace' || selected === imported || pending !== null) ? selected : null;
}
function encode(bytes: Uint8Array): string { let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(binary); }
function decode(value: string): Uint8Array { const binary = atob(value); return Uint8Array.from(binary, c => c.charCodeAt(0)); }
export function makeBackup(signatures: Signature[], preferences: Backup['preferences'], value: SavedSession | null): Backup {
  const session = value ? { ...value, doc: value.doc.newFields ? { ...value.doc, newFields: normalizeFields(value.doc.newFields) } : value.doc } : null;
  return parseBackup(JSON.stringify({ version: 1, signatures, preferences, session: session ? { ...session, sources: session.sources.map(s => ({ ...s, bytes: encode(s.bytes) })) } : null }));
}
export function backupSession(value: Backup['session']): SavedSession | null { return value ? { ...value, sources: value.sources.map(s => ({ ...s, bytes: decode(s.bytes) })) } : null; }

/** Existing saved session settings win on merge; explicit imported preferences override its session on replace. */
export function backupSettings(mode: 'merge' | 'replace', current: SavedSession | null, imported: SavedSession | null, preferences: Backup['preferences'], defaults: { settings: SavedSession['settings']; ink: SavedSession['ink'] }) {
  if (mode === 'merge' && current) return { settings: current.settings, ink: current.ink };
  const base = imported ?? defaults;
  return { settings: { city: preferences.city ?? base.settings.city, dateFmt: preferences.dateFormat ?? base.settings.dateFmt }, ink: preferences.ink ?? base.ink };
}

/** Apply local changes as a unit around the IndexedDB transaction. */
export async function commitBackupStorage(storage: StorageLike, entries: [string, string | null][], writeSession: () => Promise<void>, allowed: () => boolean = () => true): Promise<void> {
  const previous = entries.map(([key]) => [key, storage.getItem(key)] as const);
  try {
    if (!allowed()) throw new Error("Storage consent revoked");
    for (const [key, value] of entries) { if (value === null) storage.removeItem(key); else storage.setItem(key, value); }
    await writeSession();
    if (!allowed()) throw new Error("Storage consent revoked");
  } catch (error) {
    if (allowed()) {
      for (const [key, value] of previous) { if (value === null) storage.removeItem(key); else storage.setItem(key, value); }
    } else {
      // Never resurrect data cleared by a revocation in another tab.
      for (const [key, value] of entries) if (value !== null && storage.getItem(key) === value) storage.removeItem(key);
    }
    throw error;
  }
}

/** Merge by ID; the serialized backup size is checked before committing. */
export function mergeBackupSignatures(current: Signature[], imported: Signature[]): Signature[] {
  const ids = new Set(current.map(s => s.id));
  const result = [...current];
  for (const sig of imported) if (!ids.has(sig.id)) { ids.add(sig.id); result.push(sig); }
  return result;
}

/** The separately opted-in store is written before the delayed session snapshot. */
export function backupSignatures(signatureStoreEnabled: boolean, stored: Signature[], session: SavedSession | null): Signature[] {
  return signatureStoreEnabled ? stored : session?.sigs ?? [];
}

/** Cancel work begun under an earlier storage consent generation. */
export function backupConsent(allowed: () => boolean) {
  let generation = 0;
  return {
    invalidate() { generation++; },
    capture() { const version = generation; return () => version === generation && allowed(); },
  };
}
