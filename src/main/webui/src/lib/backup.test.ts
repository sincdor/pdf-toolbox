import { describe, expect, it } from 'vitest';
import { BACKUP_LIMIT, backupConsent, backupSession, backupSettings, backupSignatures, commitBackupStorage, makeBackup, mergeBackupSignatures, parseBackup } from './backup';
import { DEFAULT_INK } from './signatures';
import { emptyDoc } from './workspace';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';
const sig = { id: 'one', dataUrl: png, w: 1, h: 1 };
const session = { version: 1, date: 1700000000000, doc: emptyDoc, sources: [{ id: 'src', name: 'file.pdf', bytes: new Uint8Array([0, 1, 255]) }], sigs: [sig], ink: DEFAULT_INK, settings: { city: '', dateFmt: 'long' as const } };
describe('backup validation', () => {
  it('round trips signatures, preferences and workspace bytes', () => {
    const value = makeBackup([sig], { lang: 'en', tours: { organize: true } }, session);
    const parsed = parseBackup(JSON.stringify(value));
    expect(parsed.signatures).toEqual([sig]);
    expect(parsed.preferences.lang).toBe('en');
    expect(backupSession(parsed.session)).toEqual(session);
  });
  it('round trips existing text edits and accepts older edits without originalText', () => {
    const edit = { formPath: [10, 22], pageId: 'p', start: 4, original: [49], originalText: '1', font: 'Helvetica', originalAdvance: 500, replacementAdvance: 500, charSpacing: 0, wordSpacing: 0, fontSize: 12, originalWidth: 6, text: '2', bytes: [50] };
    const edited = { ...session, doc: { pages: [{ id: 'p', src: 'src', index: 0, rot: 0 }], placements: [], contentEdits: [edit] } };
    expect(backupSession(parseBackup(JSON.stringify(makeBackup([sig], {}, edited))).session)).toEqual(edited);
    const { originalText: _originalText, ...oldEdit } = edit;
    const backup = makeBackup([sig], {}, edited);
    expect(parseBackup(JSON.stringify({ ...backup, session: { ...backup.session, doc: { ...backup.session!.doc, contentEdits: [oldEdit] } } })).session?.doc.contentEdits).toEqual([oldEdit]);
  });
  it('accepts the full range of generated placement seeds', () => {
    const doc = { pages: [{ id: 'p', src: null, w: 595, h: 842, rot: 0 }], placements: [{ id: 'm', pageId: 'p', sigId: 'one', ...DEFAULT_INK, x: 0, y: 0, w: 20, h: 10, jitter: 0, seed: 999999999, rot: 0 }] };
    expect(makeBackup([sig], {}, { ...session, doc }).session?.doc).toEqual(doc);
  });
  it('accepts only quarter-turn rotations on blank and source pages', () => {
    const good = makeBackup([sig], {}, session);
    for (const page of [{ id: 'p', src: null, w: 595, h: 842 }, { id: 'p', src: 'src', index: 0 }]) {
      for (const rot of [45, -45, 90.5]) {
        const value = { ...good, session: { ...good.session, doc: { pages: [{ ...page, rot }], placements: [] } } };
        expect(() => parseBackup(JSON.stringify(value))).toThrow();
      }
      for (const rot of [-90, 0, 90, 360]) {
        const value = { ...good, session: { ...good.session, doc: { pages: [{ ...page, rot }], placements: [] } } };
        expect(() => parseBackup(JSON.stringify(value))).not.toThrow();
      }
    }
  });
  it('rejects malformed, oversized, unknown and unsafe input', () => {
    const good = makeBackup([sig], {}, session);
    for (const bad of ['{', ' '.repeat(BACKUP_LIMIT + 1), JSON.stringify({ ...good, version: 2 }), JSON.stringify({ ...good, extra: true }), JSON.stringify({ ...good, signatures: [{ ...sig, dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] }), JSON.stringify({ ...good, signatures: [{ ...sig, w: 200 }] }), JSON.stringify({ ...good, session: { ...good.session, doc: { ...emptyDoc, surprise: 1 } } }), JSON.stringify({ ...good, session: { ...good.session, sources: [{ id: 'x', name: 'x', bytes: '!!' }] } })]) expect(() => parseBackup(bad)).toThrow();
  });
  it('rejects non-positive and oversized page and rectangle dimensions', () => {
    const page = { id: 'p', src: null, w: 595, h: 842, rot: 0 };
    const mark = { id: 'm', pageId: 'p', sigId: 'one', ...DEFAULT_INK, x: -5, y: 0, w: 20, h: 10, jitter: 0, seed: 1, rot: 0 };
    for (const invalid of [-1, 0, 10000001]) for (const axis of ['w', 'h']) {
      for (const doc of [
        { pages: [{ ...page, [axis]: invalid }], placements: [] },
        { pages: [{ ...page, crop: { x: 0, y: 0, w: 10, h: 10, [axis]: invalid } }], placements: [] },
        { pages: [page], placements: [{ ...mark, [axis]: invalid }] },
        { pages: [page], placements: [], newFields: [{ name: 'field', type: 'text', required: false, widgets: [{ pageId: 'p', x: 0, y: 0, w: 10, h: 10, [axis]: invalid }] }] },
      ]) expect(() => makeBackup([sig], {}, { ...session, doc } as typeof session)).toThrow();
    }
  });
});

it('handles multi-megabyte PDF sources without recursive base64 matching', () => {
  const bytes = new Uint8Array(6 * 1024 * 1024).fill(123);
  const result = makeBackup([], {}, { ...session, sigs: [], sources: [{ id: 'src', name: 'large.pdf', bytes }] });
  expect(backupSession(result.session)?.sources[0].bytes).toEqual(bytes);
});
it('rejects missing PNG data, corrupt CRC and invalid compressed data', () => {
  const binary = atob(png.slice(22));
  const broken = (bytes: string) => ({ ...sig, dataUrl: 'data:image/png;base64,' + btoa(bytes) });
  const missing = binary.slice(0, 33) + binary.slice(-12);
  const corrupt = binary.slice(0, 42) + String.fromCharCode(binary.charCodeAt(42) ^ 1) + binary.slice(43);
  for (const image of [broken(missing), broken(corrupt)]) expect(() => makeBackup([image], {}, null)).toThrow();
});
it('uses session settings and applies explicit preference precedence', () => {
  const current = { ...session, settings: { city: 'Porto', dateFmt: 'short' as const }, ink: { ...DEFAULT_INK, color: 'black' as const } };
  const imported = { ...session, settings: { city: 'Lisboa', dateFmt: 'long' as const } };
  const defaults = { settings: session.settings, ink: DEFAULT_INK };
  expect(backupSettings('merge', current, imported, { city: 'Faro' }, defaults)).toEqual({ settings: current.settings, ink: current.ink });
  expect(backupSettings('replace', current, imported, {}, defaults)).toEqual({ settings: imported.settings, ink: imported.ink });
  expect(backupSettings('replace', current, imported, { city: 'Faro', dateFormat: 'short', ink: current.ink }, defaults)).toEqual({ settings: { city: 'Faro', dateFmt: 'short' }, ink: current.ink });
});

it('accepts signature placements backed by archived assets and valid dropdowns', () => {
  const page = { id: 'p', src: null, w: 595, h: 842, rot: 0 };
  const mark = { id: 'm', pageId: 'p', sigId: 'one', ...DEFAULT_INK, x: 0, y: 0, w: 20, h: 10, jitter: 0, seed: 1, rot: 0 };
  const doc = { pages: [page], placements: [mark], newFields: [{ name: 'choice', type: 'dropdown' as const, required: false, widgets: [{ pageId: 'p', x: 0, y: 0, w: 10, h: 10 }], options: ['Yes', 'No'] }] };
  expect(makeBackup([], {}, { ...session, doc, sigs: [], archivedSigs: [sig] }).session?.doc).toEqual(doc);
});

it('rejects invalid fonts, opacity, signature references and form fields', () => {
  const page = { id: 'p', src: null, w: 595, h: 842, rot: 0 };
  const mark = { id: 'm', pageId: 'p', sigId: 'one', ...DEFAULT_INK, x: 0, y: 0, w: 20, h: 10, jitter: 0, seed: 1, rot: 0 };
  const watermark = { enabled: true, text: 'test', opacity: 0.5, angle: 0, fontSize: 30, color: '#000000' };
  const numbers = { enabled: true, position: 'bottom-center', format: 'n', startAt: 1, skipFirst: false, fontSize: 12 };
  const widget = { pageId: 'p', x: 0, y: 0, w: 10, h: 10 };
  const base = { pages: [page], placements: [] };
  const invalid = [
    { ...base, placements: [{ ...mark, fontSize: -1 }] },
    { ...base, placements: [{ ...mark, sigId: 'missing' }] },
    { ...base, decorations: { watermark: { ...watermark, opacity: -0.1 } } },
    { ...base, decorations: { watermark: { ...watermark, opacity: 1.1 } } },
    { ...base, decorations: { watermark: { ...watermark, fontSize: -1 } } },
    { ...base, decorations: { pageNumbers: { ...numbers, fontSize: -1 } } },
    { ...base, newFields: [{ name: 'f', type: 'text', required: false, widgets: [{ ...widget, pageId: 'missing' }] }] },
    { ...base, newFields: [{ name: 'f', type: 'dropdown', required: false, widgets: [widget], options: [] }] },
    { ...base, outline: [{ id: 'o', title: 'x', pageId: 'missing', children: [] }] },
    { ...base, newFields: [{ name: 'f', type: 'text', required: false, widgets: [widget], maxLength: 2, defaultValue: 'abc' }] },
  ];
  const valid = [
    { ...base, outline: [{ id: 'o', title: 'x', pageId: 'p', children: [{ id: 'o2', title: 'y', pageId: 'p', children: [] }] }], flattenNewFields: true },
    { ...base, newFields: [{ name: 'd', type: 'date', required: false, widgets: [widget], defaultValue: '2025-01-01', fontSize: 12, maxLength: 10 }, { name: 's', type: 'signature', required: true, widgets: [widget] }] },
  ];
  for (const doc of valid) expect(() => parseBackup(JSON.stringify({ ...makeBackup([sig], {}, session), session: { ...makeBackup([sig], {}, session).session, doc } }))).not.toThrow();
  for (const doc of invalid) expect(() => parseBackup(JSON.stringify({ ...makeBackup([sig], {}, session), session: { ...makeBackup([sig], {}, session).session, doc } }))).toThrow();
});

it('rolls back persisted preferences and signatures if the session write fails', async () => {
  const values = new Map([['prefs', 'old'], ['signatures', 'old signatures']]);
  const storage = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } };
  const workspace = { value: 'old workspace' };
  await expect(commitBackupStorage(storage, [['prefs', 'new'], ['signatures', 'new signatures'], ['new', 'value']], async () => { throw new Error('IndexedDB failure'); })).rejects.toThrow();
  expect([...values]).toEqual([['prefs', 'old'], ['signatures', 'old signatures']]);
  expect(workspace.value).toBe('old workspace');
});


it('exports the latest opted-in signature store, including deletions, before session autosave', () => {
  const newer = { ...sig, id: 'newer' };
  expect(makeBackup(backupSignatures(true, [sig, newer], session), {}, session).signatures).toEqual([sig, newer]);
  expect(backupSignatures(true, [], session)).toEqual([]);
  expect(backupSignatures(false, [], session)).toEqual([sig]);
});

it('backs up and restores existing collections larger than 100 signatures', () => {
  const collection = Array.from({ length: 150 }, (_, i) => ({ ...sig, id: String(i) }));
  const merged = mergeBackupSignatures(collection.slice(0, 80), collection.slice(60));
  expect(merged).toEqual(collection);
  expect(parseBackup(JSON.stringify(makeBackup(merged, {}, null))).signatures).toEqual(collection);
});

it('invalidates pending reads even when consent is re-enabled', async () => {
  let enabled = true;
  const consent = backupConsent(() => enabled);
  const allowed = consent.capture();
  let resume!: () => void;
  const pending = new Promise<void>(resolve => { resume = resolve; });
  const operation = (async () => { await pending; if (!allowed()) throw new Error('cancelled'); })();
  enabled = false; consent.invalidate(); enabled = true; resume();
  await expect(operation).rejects.toThrow('cancelled');
  expect(consent.capture()()).toBe(true);
});

it('does not resurrect staged signatures when consent is revoked during a write', async () => {
  const values = new Map([['signatures', 'old']]);
  const storage = { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } };
  let enabled = true;
  await expect(commitBackupStorage(storage, [['signatures', 'imported']], async () => { enabled = false; values.clear(); }, () => enabled)).rejects.toThrow();
  expect(values.has('signatures')).toBe(false);
});

it('validates PDF readability and page references before a restore', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const { validateBackupSources } = await import('./backup');
  const pdf = await PDFDocument.create(); pdf.addPage();
  const bytes = await pdf.save();
  const valid = makeBackup([], {}, { ...session, sigs: [], sources: [{ id: 'src', name: 'a.pdf', bytes }], doc: { pages: [{ id: 'p', src: 'src', index: 0, rot: 0 }], placements: [] } });
  const read = async (data: Uint8Array) => (await PDFDocument.load(data)).getPageCount();
  await expect(validateBackupSources(valid, read)).resolves.toBeUndefined();
  const invalidIndex = structuredClone(valid); invalidIndex.session!.doc.pages[0] = { id: 'p', src: 'src', index: 999, rot: 0 };
  await expect(validateBackupSources(invalidIndex, read)).rejects.toThrow();
  for (const bad of ['', btoa('not a pdf')]) {
    const invalid = structuredClone(valid); invalid.session!.sources[0].bytes = bad;
    await expect(validateBackupSources(invalid, read)).rejects.toThrow();
  }
});

it('retains active autosaves on merge while preserving pending imported workspaces', async () => {
  const { pendingBackupWorkspace } = await import('./backup');
  const { sessionSnapshot } = await import('./storage');
  const active = { pages: [{ id: 'p', src: null, w: 10, h: 20, rot: 90 }], placements: [] };
  const current = { ...session, doc: { ...active, pages: [{ ...active.pages[0], rot: 0 }] } };
  const pending = pendingBackupWorkspace('merge', current, null, null);
  expect(pending).toBeNull();
  expect(sessionSnapshot(active, pending, false, new Map(), [], DEFAULT_INK, session.settings).doc).toEqual(active);
  expect(pendingBackupWorkspace('merge', current, null, current)).toBe(current);
  expect(pendingBackupWorkspace('merge', current, current, null)).toBe(current);
  expect(pendingBackupWorkspace('replace', current, current, null)).toBe(current);
});

it('retains original image fingerprints through a backup', () => {
  const fingerprint = 'ab'.repeat(32);
  const withImage = { ...session, sources: [{ ...session.sources[0], name: 'image.png', originalFingerprint: fingerprint }] };
  expect(backupSession(makeBackup([], {}, withImage).session)?.sources[0].originalFingerprint).toBe(fingerprint);
});
