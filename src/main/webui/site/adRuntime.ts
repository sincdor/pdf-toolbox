import { initConsent, manageConsent } from './consent';

export function startAds(publisher: string): void {
  const slots = [...document.querySelectorAll<HTMLElement>('[data-ad-slot]')];
  const button = document.querySelector<HTMLButtonElement>('#manage-consent');
  button?.addEventListener('click', manageConsent);
  let allowed = false;
  let script: HTMLScriptElement | undefined;
  let failed = false;
  const collapse = (slot: HTMLElement) => { slot.hidden = true; slot.querySelector('ins')?.remove(); };
  const load = (slot: HTMLElement) => {
    if (!allowed || failed || slot.dataset.loaded === 'true') return;
    slot.dataset.loaded = 'true';
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.display = 'block';
    ins.dataset.adClient = publisher;
    ins.dataset.adSlot = slot.dataset.unit ?? '';
    ins.dataset.adFormat = 'auto';
    ins.dataset.fullWidthResponsive = 'true';
    slot.querySelector('.ad-placeholder')?.remove();
    slot.append(ins);
    const observer = new MutationObserver(() => { if (ins.dataset.adStatus === 'unfilled') { observer.disconnect(); collapse(slot); } });
    observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
    const push = () => {
      if (!allowed || slot.hidden) return;
      try { ((window as Window & { adsbygoogle?: object[] }).adsbygoogle ||= []).push({}); }
      catch { collapse(slot); }
    };
    if (!script) {
      script = document.createElement('script'); script.async = true; script.crossOrigin = 'anonymous';
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(publisher)}`;
      script.onerror = () => { failed = true; slots.forEach(collapse); };
      document.head.append(script);
    }
    push();
    window.setTimeout(() => { observer.disconnect(); if (!ins.dataset.adStatus || ins.dataset.adStatus === 'unfilled') collapse(slot); }, 15000);
  };
  const visible = new Set<HTMLElement>();
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { const slot = entry.target as HTMLElement; visible.add(slot); observer.unobserve(slot); load(slot); }
    }), { rootMargin: '100px' });
    slots.forEach(slot => observer.observe(slot));
  } else slots.forEach(slot => visible.add(slot));
  initConsent(publisher, true, value => {
    allowed = value;
    if (!value) { slots.forEach(slot => { collapse(slot); delete slot.dataset.loaded; }); return; }
    slots.forEach(slot => { if (slot.dataset.loaded !== 'true') slot.hidden = false; });
    visible.forEach(load);
  });
}
