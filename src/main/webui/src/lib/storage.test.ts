import { describe, expect, it, vi } from 'vitest';
import { browserSavingEnabled, clearKeys, deserializeSession, enabled, migrateLegacy, serializeSession, sessionSnapshot, startChoice, storageCoordinator, withCurrentConsent, writeIfEnabled, type SavedSession, type StorageLike } from './storage';
import { emptyDoc } from './workspace';
import { DEFAULT_INK } from './signatures';

function fakeStorage(initial: Record<string, string>): StorageLike {
  const m = new Map(Object.entries(initial));
  return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); } };
}
describe('browser storage policy', () => {
  it('rechecks consent after opening the database and closes it when revoked', async () => {
    let finish!: (value: string) => void;
    let allowed = true;
    const write = vi.fn().mockResolvedValue(undefined), close = vi.fn();
    const pending = withCurrentConsent(() => new Promise<string>(resolve => { finish = resolve; }), () => allowed, write, close);
    allowed = false; finish('database'); await pending;
    expect(write).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith('database');
  });
  it('rechecks consent when a queued write starts', async () => {
    let allowed = true;
    const adapter = { write: vi.fn().mockResolvedValue(undefined), clear: vi.fn().mockResolvedValue(undefined) };
    const coordinator = storageCoordinator(adapter, () => allowed);
    const pending = coordinator.write('private');
    allowed = false;
    await pending;
    expect(adapter.write).not.toHaveBeenCalled();
  });
  it('writes only after opt-in', async () => {
    const adapter = { write: vi.fn().mockResolvedValue(undefined) };
    await writeIfEnabled(false, adapter, 1); expect(adapter.write).not.toHaveBeenCalled();
    await writeIfEnabled(true, adapter, 2); expect(adapter.write).toHaveBeenCalledWith(2);
  });
  it('serializes a session and migrates missing document fields', () => {
    const session = serializeSession(emptyDoc, new Map(), [], DEFAULT_INK);
    const old = { ...session, doc: { pages: [] } } as unknown as SavedSession;
    expect(deserializeSession(old).doc).toEqual({ pages: [], placements: [], formValues: {} });
    expect(deserializeSession(session)).toEqual(session);
  });
  it('clears only application keys while keeping chosen preferences', () => {
    const s = fakeStorage({ 'pdf-toolbox.lang': 'pt', 'pdf-toolbox.theme': 'dark', 'pdf-toolbox.dateCity': 'Porto', 'other': 'x' });
    clearKeys(s, true); expect(s.getItem('pdf-toolbox.lang')).toBe('pt'); expect(s.getItem('pdf-toolbox.theme')).toBe('dark'); expect(s.getItem('pdf-toolbox.dateCity')).toBeNull(); expect(s.getItem('other')).toBe('x');
    clearKeys(s, false); expect(s.getItem('pdf-toolbox.lang')).toBeNull(); expect(s.getItem('other')).toBe('x');
  });
  it('starts a new document when there is no work and respects the choice otherwise', () => {
    expect(startChoice(false, 'add')).toBe('new'); expect(startChoice(true, 'add')).toBe('add'); expect(startChoice(true, 'new')).toBe('new');
  });
  it('defaults to memory-only if storage access is denied', () => {
    const storage = fakeStorage({});
    storage.getItem = () => { throw new Error('SecurityError'); };
    expect(enabled(storage)).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    expect(browserSavingEnabled()).toBe(false);
    vi.unstubAllGlobals();
  });
  it('retains session settings and supplies defaults for older sessions', () => {
    const settings = { city: 'Porto', dateFmt: 'short' as const };
    const session = serializeSession(emptyDoc, new Map(), [], DEFAULT_INK, settings);
    expect(deserializeSession(session).settings).toEqual(settings);
    const old = { ...session, settings: undefined } as unknown as SavedSession;
    expect(deserializeSession(old).settings).toEqual({ city: '', dateFmt: 'long' });
  });
  it('invalidates queued writes and orders deletion after an in-flight save', async () => {
    let release!: () => void;
    const values: string[] = [];
    const coordinator = storageCoordinator({
      write: async (v: string) => { if (v === 'in flight') await new Promise<void>(r => { release = r; }); values.push(v); },
      clear: async () => { values.length = 0; },
    });
    const first = coordinator.write('in flight');
    await Promise.resolve();
    const stale = coordinator.write('stale');
    const deletion = coordinator.replace('empty');
    release();
    await Promise.all([first, stale, deletion]);
    expect(values).toEqual(['in flight', 'empty']);
  });
  it('keeps legacy signatures if the replacement write fails', async () => {
    const remove = vi.fn();
    await expect(migrateLegacy(async () => { throw new Error('quota'); }, 'signatures', remove)).rejects.toThrow('quota');
    expect(remove).not.toHaveBeenCalled();
    await migrateLegacy(async () => {}, 'signatures', remove);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('does not restore an open or saved document in a background snapshot after deletion', () => {
    const doc = { pages: [{ id: 'p', src: null, w: 10, h: 10, rot: 0 as const }], placements: [] };
    const saved = serializeSession(doc, new Map(), [], DEFAULT_INK);
    expect(sessionSnapshot(doc, saved, true, new Map(), [], DEFAULT_INK, saved.settings).doc.pages).toEqual([]);
    expect(sessionSnapshot(emptyDoc, saved, true, new Map(), [], DEFAULT_INK, saved.settings).doc.pages).toEqual([]);
    expect(sessionSnapshot(doc, null, false, new Map(), [], DEFAULT_INK, saved.settings).doc.pages).toHaveLength(1);
  });

  it('keeps a pending saved workspace when another document is open', () => {
    const savedDoc = { pages: [{ id: 'saved', src: null, w: 10, h: 20, rot: 0 as const }], placements: [] };
    const activeDoc = { pages: [{ id: 'active', src: null, w: 20, h: 10, rot: 0 as const }], placements: [] };
    const saved = serializeSession(savedDoc, new Map(), [], DEFAULT_INK);
    expect(sessionSnapshot(activeDoc, saved, false, new Map(), [], DEFAULT_INK, saved.settings).doc).toEqual(savedDoc);
  });

});

it('persists only archived signatures referenced by the saved document', async () => {
  const { snapshotWithArchived } = await import('./storage');
  const snapshot = { version: 1, date: 0, doc: { pages: [], placements: [{ sigId: 'used' }] }, sources: [], sigs: [], ink: {}, settings: {} } as unknown as import('./storage').SavedSession;
  const assets = [{ id: 'used', dataUrl: 'data:1', w: 1, h: 1 }, { id: 'unused', dataUrl: 'data:2', w: 1, h: 1 }];
  expect(snapshotWithArchived(snapshot, assets).archivedSigs).toEqual([assets[0]]);
});

it('retains an image fingerprint in the opted-in session snapshot', () => {
  const doc = { pages: [{ id: 'p', src: 's', index: 0, rot: 0 }], placements: [] };
  const source = { id: 's', name: 'image.png', bytes: new Uint8Array([1]), originalFingerprint: 'ab'.repeat(32), pdf: null, pages: [], color: '' };
  expect(serializeSession(doc, new Map([['s', source]]), [], DEFAULT_INK).sources[0].originalFingerprint).toBe(source.originalFingerprint);
});
