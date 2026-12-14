export type AdConfig = { enabled: boolean; publisher: string; units: { A: string; B: string; C: string } };
type Env = Record<string, string | undefined>;
export function adConfig(env: Env): AdConfig {
  const publisher = /^ca-pub-\d{16}$/.test(env.VITE_ADSENSE_PUBLISHER_ID ?? '') ? env.VITE_ADSENSE_PUBLISHER_ID! : '';
  const unit = (value?: string) => /^\d+$/.test(value ?? '') ? value! : '';
  const units = { A: unit(env.VITE_ADSENSE_UNIT_A), B: unit(env.VITE_ADSENSE_UNIT_B), C: unit(env.VITE_ADSENSE_UNIT_C) };
  return { enabled: env.VITE_ADS_ENABLED === 'true' && !!publisher && Object.values(units).some(Boolean), publisher, units };
}
export function publisherAdsTxt(publisher: string): string | null {
  return /^ca-pub-\d{16}$/.test(publisher) ? `google.com, ${publisher.slice(3)}, DIRECT, f08c47fec0942fa0\n` : null;
}
