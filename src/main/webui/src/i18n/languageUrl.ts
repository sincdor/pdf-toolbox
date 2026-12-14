/** Keep an explicit language in shared links in sync with a user's choice. */
export function initialLanguage(saved: string | null, requested: string | null, browserLanguage: string): 'pt' | 'en' {
  if (saved === 'pt' || saved === 'en') return saved;
  if (requested === 'pt' || requested === 'en') return requested;
  return browserLanguage.toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

export function languageUrl(href: string, lang: 'pt' | 'en'): string | null {
  const url = new URL(href);
  if (!url.searchParams.has('lang')) return null;
  url.searchParams.set('lang', lang);
  return url.href;
}
