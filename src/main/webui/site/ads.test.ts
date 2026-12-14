import { describe, expect, it } from 'vitest';
import { adProvider, adScriptUrl, adsTxt, placeholders } from './ads';
import { hasConsent } from './consent';
import { analyticsEnabled } from './analytics';
import { siteHeaders } from '../security/headers';

describe('site advertising configuration', () => {
  it('defaults to fake and selects supported providers', () => {
    expect(adProvider(undefined)).toBe('fake'); expect(adProvider('unknown')).toBe('fake');
    for (const name of ['none', 'fake', 'adsense', 'ezoic'] as const) expect(adProvider(name)).toBe(name);
  });
  it('uses the configured provider scripts and validates publisher IDs', () => {
    expect(adScriptUrl('adsense', 'ca-pub-1234')).toBe('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234');
    expect(adScriptUrl('adsense', 'bad')).toBeNull();
    expect(adScriptUrl('ezoic')).toBe('https://www.ezojs.com/ezoic/sa.min.js');
    expect(adScriptUrl('fake')).toBeNull();
    expect(adsTxt('ca-pub-1234')).toBe('google.com, pub-1234, DIRECT, f08c47fec0942fa0\n');
    expect(adsTxt('ca-pub-1234\nmalicious')).not.toContain('google.com');
  });
  it('accepts only valid Ezoic placement IDs', () => {
    expect(placeholders('{"top":123,"side":"456","overlay":"bad","other":42}')).toEqual({ top: 123, side: 456 });
    expect(placeholders('{')).toEqual({});
  });
  it('does not allow ad domains in the current site policy', () => {
    expect(siteHeaders()).not.toContain('googlesyndication');
    expect(siteHeaders()).not.toContain('google-analytics');
  });
  it('fails closed until valid TCF consent and gates analytics', () => {
    expect(hasConsent({}, false)).toBe(false);
    expect(hasConsent({ eventStatus: 'cmpuishown', gdprApplies: false }, true)).toBe(false);
    expect(hasConsent({ eventStatus: 'tcloaded', gdprApplies: true, purpose: { consents: { 1: true, 7: true } }, vendor: { consents: { 755: true } } }, true)).toBe(true);
    expect(hasConsent({ eventStatus: 'useractioncomplete', gdprApplies: true, purpose: { consents: { 1: true, 7: false } }, vendor: { consents: { 755: true } } }, true)).toBe(false);
    expect(analyticsEnabled('G-ABC123', false)).toBe(false); expect(analyticsEnabled(undefined, true)).toBe(false);
    expect(analyticsEnabled('G-ABC123', true)).toBe(true);
  });
});
