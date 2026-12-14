export type AdProvider = 'none' | 'fake' | 'adsense' | 'ezoic';
export type Placement = 'top' | 'side' | 'content' | 'anchor' | 'overlay';
type Env = Record<string, string | undefined>;
export function adProvider(value: string | undefined): AdProvider { return value === 'none' || value === 'adsense' || value === 'ezoic' ? value : 'fake'; }
export function adScriptUrl(provider: AdProvider, client?: string): string | null {
  if (provider === 'adsense' && /^ca-pub-\d+$/.test(client ?? '')) return `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client!)}`;
  return provider === 'ezoic' ? 'https://www.ezojs.com/ezoic/sa.min.js' : null;
}
export function adsTxt(client?: string): string {
  const match = /^ca-(pub-\d+)$/.exec(client ?? '');
  return match ? `google.com, ${match[1]}, DIRECT, f08c47fec0942fa0\n` : '# No advertising network configured.\n';
}
export function placeholders(value?: string): Partial<Record<Placement, number>> {
  try {
    const parsed: unknown = JSON.parse(value ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Partial<Record<Placement, number>> = {};
    for (const [key, raw] of Object.entries(parsed)) {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
      if (['top', 'side', 'content', 'anchor', 'overlay'].includes(key) && Number.isSafeInteger(n) && n > 0) result[key as Placement] = n;
    }
    return result;
  } catch { return {}; }
}
export function loadScript(url: string, crossOrigin = false): void {
  if (document.querySelector(`script[data-external-url="${url}"]`)) return;
  const script = document.createElement('script'); script.async = true; script.src = url; script.dataset.externalUrl = url;
  if (crossOrigin) script.crossOrigin = 'anonymous';
  document.head.append(script);
}
function visible(slot: HTMLElement, callback: () => void) {
  if (!('IntersectionObserver' in window)) { callback(); return; }
  const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { observer.disconnect(); callback(); } }, { rootMargin: '100px' });
  observer.observe(slot);
}
export function renderAds(provider: AdProvider, label: string, env: Env, consent: boolean) {
  const slots = document.querySelectorAll<HTMLElement>('[data-ad]');
  if (provider === 'fake') { slots.forEach(slot => visible(slot, () => { const content = slot.querySelector('.ad-content'); if (content) content.textContent = label; })); return; }
  if (!consent || provider === 'none') return;
  const url = adScriptUrl(provider, env.VITE_ADSENSE_CLIENT); if (!url) return;
  loadScript(url, provider === 'adsense');
  const ids = placeholders(env.VITE_EZOIC_PLACEHOLDERS);
  const mapping: Record<Placement, string | undefined> = { top: env.VITE_ADSENSE_SLOT_TOP, side: env.VITE_ADSENSE_SLOT_SIDEBAR, content: env.VITE_ADSENSE_SLOT_INCONTENT, anchor: env.VITE_ADSENSE_SLOT_ANCHOR, overlay: env.VITE_ADSENSE_SLOT_READY };
  const w = window as Window & { adsbygoogle?: Record<string, unknown>[]; ezstandalone?: { cmd: (() => void)[]; showAds?: (...ids: number[]) => void } };
  slots.forEach(slot => {
    const name = slot.dataset.ad as Placement, content = slot.querySelector<HTMLElement>('.ad-content');
    if (!content || !(name in mapping)) return;
    // AdSense anchor inventory is supplied by Auto ads, never by our fixed slot.
    if (provider === 'adsense') {
      if (name === 'anchor') return;
      const id = mapping[name]; if (!id || !/^\d+$/.test(id)) return;
      const ins = document.createElement('ins'); ins.className = 'adsbygoogle'; ins.style.display = 'block'; ins.dataset.adClient = env.VITE_ADSENSE_CLIENT!; ins.dataset.adSlot = id;
      ins.dataset.adFormat = 'auto'; ins.dataset.fullWidthResponsive = 'true'; content.append(ins);
      visible(slot, () => { (w.adsbygoogle = w.adsbygoogle || []).push({}); });
    } else {
      const id = ids[name]; if (!id) return;
      const div = document.createElement('div'); div.id = `ezoic-pub-ad-placeholder-${id}`; content.append(div);
      // Standalone adapter: verify Ezoic's current integration and assigned IDs at activation.
      const api = w.ezstandalone = w.ezstandalone || { cmd: [] };
      visible(slot, () => api.cmd.push(() => api.showAds?.(id)));
    }
  });
}
