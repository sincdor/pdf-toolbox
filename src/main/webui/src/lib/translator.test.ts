import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./translationPacks', () => ({ loadPack: vi.fn(async () => [new ArrayBuffer(0), new ArrayBuffer(0), new ArrayBuffer(0)]) }));
import { translateParagraphs } from './translator';

afterEach(() => vi.unstubAllGlobals());

it('rejects when progress aborts between paragraphs without posting another request', async () => {
  const calls: string[] = [];
  class MockWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: { id: number; name: string }) {
      calls.push(message.name);
      queueMicrotask(() => this.onmessage?.({ data: { id: message.id, result: message.name === 'translate' ? [{ target: { text: 'translated' } }] : null } }));
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', MockWorker);
  vi.stubGlobal('location', { origin: 'https://example.test' });
  const controller = new AbortController();
  await expect(translateParagraphs('enpt', ['First.', 'Second.'], { signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({ name: 'AbortError' });
  expect(calls).toEqual(['initialize', 'loadTranslationModel', 'translate']);
});
