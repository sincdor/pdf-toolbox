import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./translation', () => ({ verifyTranslationHash: vi.fn(async () => true) }));
import { deletePack, downloadPack, packInstalled, onPacksChanged } from './translationPacks';

afterEach(() => { vi.unstubAllGlobals(); });

it('aborts and awaits a download already writing to cache before deleting and notifying', async () => {
  const entries = new Map<string, Response>();
  let release!: () => void;
  let started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  let puts = 0;
  const cache = {
    match: async (key: string) => entries.get(key),
    delete: async (key: string) => entries.delete(key),
    put: async (key: string, value: Response) => { puts++; if (puts === 1) { started(); await gate; } entries.set(key, value); },
  };
  vi.stubGlobal('location', { origin: 'https://example.test' });
  vi.stubGlobal('caches', { open: async () => cache });
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1])));
  const changed = vi.fn(); const unsubscribe = onPacksChanged(changed);
  const download = downloadPack('pten', new AbortController().signal, () => {});
  const rejected = expect(download).rejects.toMatchObject({ name: 'AbortError' });
  await writing;
  const deletion = deletePack('pten');
  await expect(downloadPack('pten', new AbortController().signal, () => {})).rejects.toMatchObject({ name: 'AbortError' });
  release();
  await Promise.all([rejected, deletion]);
  expect(entries.size).toBe(0);
  expect(await packInstalled('pten')).toBe(false);
  expect(changed).toHaveBeenCalled();
  unsubscribe();
});
