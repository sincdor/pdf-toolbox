import { describe, expect, it } from 'vitest';
import { adConfig, publisherAdsTxt } from '../../site/adConfig';
import { hasConsent } from '../../site/consent';
import { pages, renderPage } from '../../site/generator';
import { appHeaders, siteHeaders } from '../../security/headers';

const env = { VITE_ADS_ENABLED: 'true', VITE_ADSENSE_PUBLISHER_ID: 'ca-pub-1234567890123456', VITE_ADSENSE_UNIT_A: '123', VITE_ADSENSE_UNIT_B: '456' };
describe('homepage advertising', () => {
  it('validates configuration and emits ads.txt only for valid publishers', () => {
    expect(adConfig({}).enabled).toBe(false);
    expect(adConfig({ ...env, VITE_ADSENSE_PUBLISHER_ID: 'bad' }).enabled).toBe(false);
    expect(adConfig({ ...env, VITE_ADSENSE_UNIT_A: 'bad', VITE_ADSENSE_UNIT_B: '' }).enabled).toBe(false);
    expect(publisherAdsTxt('bad')).toBeNull();
    expect(publisherAdsTxt(adConfig(env).publisher)).toContain('pub-1234567890123456');
  });
  it('places configured slots exclusively between homepage sections', () => {
    for (const page of pages()) {
      const html = renderPage(page, 'https://site.example', 'https://app.example', '/runtime.js', '/site.css', adConfig(env));
      if (page.home) {
        expect(html.match(/data-ad-slot=/g)).toHaveLength(2);
        expect(html.indexOf('data-ad-slot="A"')).toBeGreaterThan(html.indexOf('class="tool-catalog"'));
        expect(html).not.toContain('ad-placeholder');
      } else expect(html).not.toContain('data-ad-slot=');
    }
  });
  it('fails closed for rejection, pending and CMP failure', () => {
    const accepted = { eventStatus: 'useractioncomplete', gdprApplies: true, purpose: { consents: { 1: true, 7: true } }, vendor: { consents: { 755: true } } };
    expect(hasConsent(accepted, true)).toBe(true);
    expect(hasConsent(accepted, false)).toBe(false);
    expect(hasConsent({ ...accepted, purpose: { consents: { 1: false, 7: true } } }, true)).toBe(false);
    expect(hasConsent({ ...accepted, eventStatus: 'cmpuishown' }, true)).toBe(false);
  });
  it('keeps app and disabled site headers free of ad domains', () => {
    const domain = /googlesyndication|doubleclick|fundingchoices/;
    expect(appHeaders()).not.toMatch(domain);
    expect(siteHeaders(adConfig({}))).not.toMatch(domain);
    expect(siteHeaders(adConfig(env))).toMatch(domain);
  });
});
