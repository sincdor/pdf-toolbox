import { loadScript } from './ads';
export function analyticsEnabled(id: string | undefined, consent: boolean): boolean { return consent && /^G-[A-Z0-9]+$/.test(id ?? ''); }
type AnalyticsWindow = Window & { dataLayer?: unknown[][]; gtag?: (...args: unknown[]) => void };
export function startAnalytics(id: string | undefined, consent: boolean): void {
  if (!analyticsEnabled(id, consent)) return;
  const w = window as AnalyticsWindow;
  if (w.gtag) return;
  w.dataLayer = w.dataLayer || []; w.gtag = (...args: unknown[]) => w.dataLayer!.push(args);
  w.gtag('js', new Date()); w.gtag('config', id, { send_page_view: true });
  loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id!)}`);
}
export function exported(id: string | undefined, consent: boolean, tool: string): void {
  if (analyticsEnabled(id, consent)) (window as AnalyticsWindow).gtag?.('event', 'pdf_exported', { tool });
}
