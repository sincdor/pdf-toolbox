import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, pt, type Messages } from './messages';
import { initialLanguage, languageUrl } from './languageUrl';

export type Lang = 'pt' | 'en';
export type { Messages };

const LS_LANG = 'pdf-toolbox.lang';
const DICTS: Record<Lang, Messages> = { pt, en };

function detect(): Lang {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('lang');
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LS_LANG);
  } catch { /* sem armazenamento */ }
  return initialLanguage(saved, requested, navigator.language ?? '');
}

interface Ctx { t: Messages; lang: Lang; setLang: (l: Lang) => void }
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(detect);
  useEffect(() => {
    document.documentElement.lang = lang === 'pt' ? 'pt-PT' : 'en';
    document.title = DICTS[lang].appName;
    document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.setAttribute('href', lang === 'pt' ? '/manifest.webmanifest' : '/manifest.en.webmanifest');
    try { localStorage.setItem(LS_LANG, lang); } catch { /* ignora */ }
  }, [lang]);
  const value = useMemo(() => ({ t: DICTS[lang], lang, setLang: (next: Lang) => {
    const url = languageUrl(window.location.href, next);
    if (url) window.history.replaceState(window.history.state, '', url);
    try { localStorage.setItem(LS_LANG, next); } catch { /* ignora */ }
    setLang(next);
  } }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18nContext);
  if (!c) throw new Error('useI18n fora do I18nProvider');
  return c;
}
