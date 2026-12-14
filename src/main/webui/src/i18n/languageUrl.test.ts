import { describe, expect, it } from 'vitest';
import { initialLanguage, languageUrl } from './languageUrl';

describe('initial language precedence', () => {
  it('uses a valid saved choice before a conflicting query', () => {
    expect(initialLanguage('en', 'pt', 'pt-PT')).toBe('en');
    expect(initialLanguage('pt', 'en', 'en-US')).toBe('pt');
  });
  it('uses a valid query only when no valid choice was saved', () => {
    expect(initialLanguage(null, 'pt', 'en-US')).toBe('pt');
    expect(initialLanguage('invalid', 'en', 'pt-PT')).toBe('en');
  });
  it('falls back to the browser language when neither value is valid', () => {
    expect(initialLanguage(null, 'invalid', 'pt-PT')).toBe('pt');
    expect(initialLanguage(null, null, 'fr')).toBe('en');
  });
});

describe('language URL', () => {
  it('updates the requested language while preserving other URL state', () => {
    expect(languageUrl('https://example.test/?tool=split&lang=pt#page', 'en')).toBe('https://example.test/?tool=split&lang=en#page');
  });
  it('leaves URLs without a language parameter alone', () => {
    expect(languageUrl('https://example.test/?tool=split', 'en')).toBeNull();
  });
  it('keeps an explicit choice on reload even when a later link requests another language', () => {
    const first = initialLanguage(null, 'pt', 'en');
    expect(first).toBe('pt');
    const switched = 'en';
    const url = languageUrl('https://example.test/?lang=pt&tool=split#page', switched)!;
    expect(initialLanguage(switched, new URL(url).searchParams.get('lang'), 'pt')).toBe('en');
    expect(initialLanguage(switched, 'pt', 'pt')).toBe('en');
  });
  it('replaces duplicate language parameters with the chosen language', () => {
    const url = new URL(languageUrl('https://example.test/?lang=pt&lang=en#page', 'en')!);
    expect(url.searchParams.getAll('lang')).toEqual(['en']);
    expect(url.hash).toBe('#page');
  });
});
