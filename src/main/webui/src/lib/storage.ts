import type { Doc, InkStyle, Sources } from './types';
import type { Signature } from './signatures';
import type { DateFormat } from './marks';

export const OPT_IN = 'pdf-toolbox.storage.enabled';
export const LEGACY_SIGS = 'pdf-toolbox.signatures.v1';
export interface StorageLike { length: number; key(i: number): string | null; getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export const enabled = (s: StorageLike) => { try { return s.getItem(OPT_IN) === 'true'; } catch { return false; } };
export function browserSavingEnabled(): boolean { try { return enabled(localStorage); } catch { return false; } }

// Serialize writes and invalidate queued snapshots when stored data is deleted.
export function storageCoordinator<T>(adapter: { write(value: T): Promise<void>; clear(): Promise<void> }, allowed: () => boolean = () => true) {
  let tail = Promise.resolve();
  let generation = 0;
  const enqueue = (op: () => Promise<void>) => { const result = tail.then(op); tail = result.catch(() => {}); return result; };
  return {
    write(value: T) { const version = generation; return enqueue(() => version === generation && allowed() ? adapter.write(value) : Promise.resolve()); },
    replace(value: T) { ++generation; return enqueue(() => allowed() ? adapter.write(value) : Promise.resolve()); },
    clear() { ++generation; return enqueue(() => adapter.clear()); },
    invalidate() { ++generation; },
  };
}
export async function migrateLegacy<T>(write: (value: T) => Promise<void>, value: T, remove: () => void) { await write(value); remove(); }
export function clearKeys(s: StorageLike, keepPrefs: boolean) {
  const keys = Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => !!k && k.startsWith('pdf-toolbox.'));
  keys.forEach(k => { if (!keepPrefs || !['pdf-toolbox.lang', 'pdf-toolbox.theme'].includes(k)) s.removeItem(k); });
}
export function writeIfEnabled<T>(on: boolean, adapter: { write(value: T): Promise<void> }, value: T): Promise<void> { return on ? adapter.write(value) : Promise.resolve(); }
export type StartChoice = 'add' | 'new' | 'cancel';
export const startChoice = (hasWork: boolean, choice: StartChoice) => choice === 'cancel' ? choice : hasWork ? choice : 'new';
export interface SessionSettings { city: string; dateFmt: DateFormat }
export const DEFAULT_SESSION_SETTINGS: SessionSettings = { city: '', dateFmt: 'long' };
export interface SavedSession { version: number; date: number; doc: Doc; sources: { id: string; name: string; bytes: Uint8Array; originalFingerprint?: string }[]; sigs: Signature[]; archivedSigs?: Signature[]; ink: InkStyle; settings: SessionSettings }
export function serializeSession(doc: Doc, sources: Sources, sigs: Signature[], ink: InkStyle, settings: SessionSettings = DEFAULT_SESSION_SETTINGS): SavedSession {
  const ids = new Set([...doc.pages.flatMap(p => p.src ? [p.src] : []), ...(doc.sensitiveSources ?? [])]);
  const unique: Uint8Array[] = [];
  const files = [...ids].map(id => sources.get(id)!).filter(Boolean).map(s => {
    const bytes = unique.find(b => b.length === s.bytes.length && b.every((v, i) => v === s.bytes[i])) ?? s.bytes;
    if (bytes === s.bytes) unique.push(bytes);
    return { id: s.id, name: s.name, bytes, ...(s.originalFingerprint ? { originalFingerprint: s.originalFingerprint } : {}) };
  });
  return { version: 1, date: Date.now(), doc, sources: files, sigs, ink, settings };
}
export function sessionSnapshot(doc: Doc, saved: SavedSession | null, blocked: boolean, sources: Sources, sigs: Signature[], ink: InkStyle, settings: SessionSettings): SavedSession {
  if (!blocked && saved) return { ...saved, sigs, ink, settings };
  return serializeSession(blocked ? { pages: [], placements: [] } : doc, sources, sigs, ink, settings);
}
export function deserializeSession(value: SavedSession): SavedSession {
  if (!value || !value.doc || !Array.isArray(value.doc.pages) || !Array.isArray(value.sources)) throw new Error('Invalid session');
  return { ...value, doc: { ...value.doc, placements: value.doc.placements ?? [], formValues: value.doc.formValues ?? {} }, sigs: value.sigs ?? [], settings: { ...DEFAULT_SESSION_SETTINGS, ...value.settings } };
}
const DB = 'pdf-toolbox.storage.v1';
function openDB(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('data'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
export async function withCurrentConsent<T>(open: () => Promise<T>, allowed: () => boolean, write: (resource: T) => Promise<void>, close: (resource: T) => void): Promise<void> {
  const resource = await open();
  try { if (allowed()) await write(resource); } finally { close(resource); }
}
async function transaction<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  try { return await new Promise<T>((resolve, reject) => { const tx = db.transaction('data', mode); const req = op(tx.objectStore('data')); tx.oncomplete = () => resolve(req.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); }); } finally { db.close(); }
}
export const sessionStore = {
  write: async (v: SavedSession) => {
    await withCurrentConsent(openDB, browserSavingEnabled, db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction('data', 'readwrite');
      tx.objectStore('data').put(v, 'session');
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    }), db => db.close());
  },
  read: async () => (await transaction('readonly', s => s.get('session'))) as SavedSession | undefined,
  clear: async () => { await transaction('readwrite', s => s.clear()); },
};

/** Keep archived assets needed by the saved document without restoring them to the signature picker. */
export function snapshotWithArchived(snapshot: SavedSession, archived: Signature[]): SavedSession {
  const used = new Set(snapshot.doc.placements.flatMap(p => p.sigId ? [p.sigId] : []));
  return { ...snapshot, archivedSigs: archived.filter(s => used.has(s.id)) };
}
