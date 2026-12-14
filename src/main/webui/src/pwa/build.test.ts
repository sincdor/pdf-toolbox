import { describe, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import { assetList, cacheName, serviceWorker } from './build';

describe('offline build', () => {
  it('deduplicates and sorts app assets including the root', () => {
    expect(assetList(['assets/app.js', '/index.html', 'assets/app.js'])).toEqual(['/', '/assets/app.js', '/index.html']);
  });
  it('caches OCR files on demand instead of precaching them', () => {
    const sw = serviceWorker(assetList(['index.html']), 'cache', ['assets/ocr.js']);
    expect(sw).toContain('const ASSETS = ["/","/index.html"]');
    expect(sw).toContain('assets/ocr.js');
    expect(sw).toContain("new URL('ocr/', self.registration.scope)");
    expect(sw).toContain('cache.put(event.request, fetched.clone())');
  });
  it('excludes translation model files from the precache manifest', () => {
    expect(assetList(['index.html', 'translation-models/enpt/model.bin'])).toEqual(['/', '/index.html']);
  });
  it('serves precached navigation assets before falling back to the app shell', async () => {
    const handlers: Record<string, (event: any) => void> = {};
    const cache = { match: async (request: string | { url: string }) => {
      const url = typeof request === 'string' ? request : new URL(request.url).pathname;
      return ({ '/': 'app shell', '/libheif/LICENSE.txt': 'license text' } as Record<string, string>)[url];
    } };
    runInNewContext(serviceWorker(assetList(['libheif/LICENSE.txt']), 'cache'), {
      URL, self: { location: { origin: 'https://app.test' }, registration: { scope: 'https://app.test/' }, addEventListener: (name: string, fn: (event: any) => void) => { handlers[name] = fn; } },
      caches: { open: async () => cache }, fetch: async () => { throw new Error('unexpected network request'); },
    });
    const navigate = (path: string) => {
      let response: Promise<string> | undefined;
      handlers.fetch({ request: { method: 'GET', mode: 'navigate', url: `https://app.test${path}` }, respondWith: (value: Promise<string>) => { response = value; } });
      return response;
    };
    await expect(navigate('/libheif/LICENSE.txt')).resolves.toBe('license text');
    await expect(navigate('/unknown-route')).resolves.toBe('app shell');
  });
  it('versions content and paths independently of input order', () => {
    const assets = [{ path: 'index.html', content: 'html' }, { path: 'icon.png', content: new Uint8Array([1, 2]) }];
    expect(cacheName(assets)).toBe(cacheName([...assets].reverse()));
    expect(cacheName(assets)).not.toBe(cacheName([{ ...assets[0], content: 'changed' }, assets[1]]));
    expect(cacheName(assets)).not.toBe(cacheName([assets[0], { ...assets[1], path: 'other.png' }]));
    expect(serviceWorker(assetList(['index.html']), cacheName(assets))).toContain('/index.html');
  });
});
