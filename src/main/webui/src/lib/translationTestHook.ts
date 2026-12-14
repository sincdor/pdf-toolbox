import type { Direction } from './translationPacks';
import type { translateParagraphs } from './translator';

type Translator = typeof translateParagraphs;

/** Page-level acceptance hook; translation remains entirely local to the browser. */
export function createTranslationTestHook(load: () => Promise<Translator>) {
  return {
    async translate(direction: Direction, input: string | string[]): Promise<string | string[]> {
      const result = await (await load())(direction, typeof input === 'string' ? [input] : input);
      return typeof input === 'string' ? result[0] : result;
    },
  };
}
