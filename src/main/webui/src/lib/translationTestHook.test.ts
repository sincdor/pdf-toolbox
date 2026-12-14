import { expect, it, vi } from 'vitest';
import { createTranslationTestHook } from './translationTestHook';

it('exposes string and paragraph translation in both directions', async () => {
  const translate = vi.fn(async (_direction: 'pten' | 'enpt', paragraphs: string[]) => paragraphs.map(p => `translated: ${p}`));
  const hook = createTranslationTestHook(async () => translate);
  expect(await hook.translate('enpt', 'The contract is signed.')).toBe('translated: The contract is signed.');
  expect(await hook.translate('pten', ['Um.', 'Dois.'])).toEqual(['translated: Um.', 'translated: Dois.']);
  expect(translate.mock.calls).toEqual([['enpt', ['The contract is signed.']], ['pten', ['Um.', 'Dois.']]]);
});
