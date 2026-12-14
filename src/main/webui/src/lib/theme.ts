import { useEffect, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const LS_THEME = 'pdf-toolbox.theme';

/** Aceita apenas os três valores válidos; devolve null para tudo o resto. */
export function parseTheme(value: string | null): Theme | null {
  return value === 'system' || value === 'light' || value === 'dark' ? value : null;
}

export type StorageChange = { op: 'keep' } | { op: 'remove' } | { op: 'set'; theme: Theme };

/**
 * Que escrita o tema justifica no armazenamento. Um tema vindo de ?theme= só
 * vale para esta visita: não toca na preferência guardada. Uma escolha
 * explícita do utilizador grava sempre.
 */
export function storageChange(forcedByUrl: boolean, theme: Theme): StorageChange {
  if (forcedByUrl) return { op: 'keep' };
  return theme === 'system' ? { op: 'remove' } : { op: 'set', theme };
}

function storedTheme(): Theme {
  try {
    const v = localStorage.getItem(LS_THEME);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch { return 'system'; }
}

/** Tema forçado por ?theme=, aplicado uma única vez ao carregar a página. */
let urlTheme: Theme | null = null;
try {
  urlTheme = parseTheme(new URLSearchParams(window.location.search).get('theme'));
} catch { /* sem URL acessível */ }

function initial(): Theme {
  return urlTheme ?? storedTheme();
}

/** Tema escolhido pelo utilizador; "system" segue a preferência do sistema operativo. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initial);
  /** Mudança explícita do utilizador: passa a gravar em vez de seguir ?theme=. */
  const apply = (next: Theme) => {
    urlTheme = null;
    setTheme(next);
  };
  useEffect(() => {
    const root = document.documentElement;
    const url = new URL(window.location.href);
    if (url.searchParams.has('theme')) { url.searchParams.delete('theme'); window.history.replaceState(window.history.state, '', url); }
    if (theme === 'system') delete root.dataset.theme; else root.dataset.theme = theme;
    const change = storageChange(urlTheme !== null, theme);
    try {
      if (change.op === 'set') localStorage.setItem(LS_THEME, change.theme);
      else if (change.op === 'remove') localStorage.removeItem(LS_THEME);
    } catch { /* sem armazenamento */ }
  }, [theme]);
  return [theme, apply] as const;
}
