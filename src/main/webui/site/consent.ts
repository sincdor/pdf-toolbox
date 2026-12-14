
type TcfData = { eventStatus?: string; gdprApplies?: boolean; purpose?: { consents?: Record<string, boolean> }; vendor?: { consents?: Record<string, boolean> } };
type TcfApi = (command: string, version: number, callback: (data: TcfData, success: boolean) => void) => void;
type ConsentWindow = Window & { __tcfapi?: TcfApi; googlefc?: { callbackQueue?: Array<(() => void) | Record<string, () => void>>; showRevocationMessage?: () => void } };
export function hasConsent(data: TcfData, success: boolean): boolean {
  if (!success || !['tcloaded', 'useractioncomplete'].includes(data.eventStatus ?? '')) return false;
  return data.gdprApplies === false || (data.gdprApplies === true && data.purpose?.consents?.['1'] === true && data.purpose.consents['7'] === true && data.vendor?.consents?.['755'] === true);
}
export function initConsent(client: string | undefined, enabled: boolean, onChange: (allowed: boolean) => void): void {
  if (!enabled || !/^ca-pub-\d+$/.test(client ?? '')) { onChange(false); return; }
  const w = window as ConsentWindow;
  w.googlefc = w.googlefc || {}; w.googlefc.callbackQueue = w.googlefc.callbackQueue || [];
  w.googlefc.callbackQueue.push({ CONSENT_API_READY: () => {
    if (!w.__tcfapi) { onChange(false); return; }
    w.__tcfapi('addEventListener', 2, (data, success) => onChange(hasConsent(data, success)));
  } });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://fundingchoicesmessages.google.com/i/${encodeURIComponent(client!)}?ers=1`;
  script.onerror = () => onChange(false);
  document.head.append(script);
  window.setTimeout(() => { if (!w.__tcfapi) onChange(false); }, 15000);
}
export function manageConsent(): void { (window as ConsentWindow).googlefc?.showRevocationMessage?.(); }
