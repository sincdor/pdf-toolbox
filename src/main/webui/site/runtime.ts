declare const __ADS_ENABLED__: boolean;
import './site.css';
import { matchesTool } from '../src/lib/toolSearch';

const selectors = [...document.querySelectorAll<HTMLSelectElement>('.theme-select')];
const appLinks = [...document.querySelectorAll<HTMLAnchorElement>('.app-cta, [data-tool-id]')];
function applyTheme(theme: string) {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  for (const selector of selectors) selector.value = theme;
  for (const link of appLinks) {
    try { const url = new URL(link.href); url.searchParams.set('theme', theme); link.href = url.href; } catch { /* Leave the link untouched. */ }
  }
}
const saved = document.documentElement.dataset.theme;
applyTheme(saved === 'light' || saved === 'dark' ? saved : 'system');
for (const selector of selectors) selector.addEventListener('change', () => {
  const theme = selector.value;
  applyTheme(theme);
  try { if (theme === 'light' || theme === 'dark') localStorage.setItem('pdf-toolbox.theme', theme); else localStorage.removeItem('pdf-toolbox.theme'); } catch { /* Storage can be unavailable. */ }
});

// Homepage: client-side tool catalog search (all tools stay visible without JavaScript).
const search = document.querySelector<HTMLInputElement>('#tool-search');
const cards = [...document.querySelectorAll<HTMLElement>('.tool-card')];
const status = document.querySelector<HTMLElement>('.tool-status');
if (search && cards.length && status) {
  const total = cards.length;
  search.addEventListener('input', () => {
    let shown = 0;
    for (const card of cards) {
      const hit = matchesTool(search.value, card.dataset.name ?? '', card.dataset.detail ?? '', card.dataset.keywords ?? '');
      card.hidden = !hit;
      if (hit) shown += 1;
    }
    if (shown === total) status.textContent = '';
    else if (shown === 0) status.textContent = search.dataset.empty ?? '';
    else status.textContent = (search.dataset.some ?? '').replace('{n}', String(shown)).replace('{total}', String(total));
  });
}

if (__ADS_ENABLED__ && document.body.dataset.adPublisher) {
  void import('./adRuntime').then(({ startAds }) => startAds(document.body.dataset.adPublisher!)).catch(() => { document.querySelectorAll<HTMLElement>('[data-ad-slot]').forEach(slot => { slot.hidden = true; }); });
}
