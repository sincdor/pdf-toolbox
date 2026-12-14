import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { translationChunks, verifyTranslationHash } from './translation';

describe('translation preparation', () => {
  it('preserves text while splitting at sentence boundaries and limiting long input', () => {
    const text = 'Hello world. Good morning!\n' + 'a'.repeat(30) + '😀 ok?';
    const chunks = translationChunks(text, 12);
    expect(chunks.join('')).toBe(text);
    expect(chunks.every(chunk => chunk.length <= 12)).toBe(true);
    expect(chunks.some(chunk => /[\uD800-\uDBFF]$/u.test(chunk))).toBe(false);
    expect(translationChunks('', 10)).toEqual([]);
    expect(() => translationChunks('a', 0)).toThrow();
  });
  it.each([
    'Visit example.com for details.',
    'Price: 1.50 EUR.',
    'Ask Dr. Silva about e.g. the U.S.A. today.',
    'Before...after!Next?word\nDone.',
  ])('never discards characters in %s', text => {
    for (const limit of [5, 12, 1000]) {
      const chunks = translationChunks(text, limit);
      expect(chunks.join('')).toBe(text);
      expect(chunks.every(chunk => chunk.length <= limit)).toBe(true);
    }
  });
  it('accepts only the correct SHA-256 digest', async () => {
    const bytes = new TextEncoder().encode('hello');
    const digest = async (data: BufferSource) => {
      const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return Uint8Array.from(createHash('sha256').update(view).digest()).buffer;
    };
    expect(await verifyTranslationHash(bytes, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824', digest)).toBe(true);
    expect(await verifyTranslationHash(bytes, '0'.repeat(64), digest)).toBe(false);
    expect(await verifyTranslationHash(bytes, 'bad', digest)).toBe(false);
  });
});

it('restricts cache keys to known files, direction and app base', async () => {
  const { packKey } = await import('./translationPacks');
  expect(packKey('enpt', 'vocab.enpt.spm', 'https://example.test/app/')).toBe('https://example.test/app/translation-models/enpt/vocab.enpt.spm');
  expect(() => packKey('pten', '../enpt/vocab.enpt.spm', 'https://example.test/')).toThrow();
});
