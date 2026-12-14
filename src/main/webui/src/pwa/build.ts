/** Deterministic precache manifest and version, based on paths and emitted content. */
export function assetList(paths: string[]): string[] {
  return [...new Set(['/', ...paths.map(path => `/${path.replace(/^\/+/, '')}`).filter(path => !path.startsWith('/translation-models/'))])].sort();
}

export function cacheName(assets: { path: string; content: string | Uint8Array }[]): string {
  let a = 2166136261, b = 0x9e3779b9;
  const mix = (value: number) => { a = Math.imul(a ^ value, 16777619); b = Math.imul(b ^ value, 2246822519); };
  for (const asset of [...assets].sort((x, y) => x.path.localeCompare(y.path))) {
    for (const c of `${asset.path}\0`) mix(c.charCodeAt(0));
    if (typeof asset.content === 'string') for (let i = 0; i < asset.content.length; i++) mix(asset.content.charCodeAt(i));
    else for (const byte of asset.content) mix(byte);
    mix(0);
  }
  return `pdf-toolbox-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}

export function serviceWorker(assets: string[], cache: string, lazy: string[] = []): string {
  return `const CACHE = ${JSON.stringify(cache)};\nconst ASSETS = ${JSON.stringify(assets)};\nconst URLS = new Set(ASSETS.map(p => new URL(p, self.location.origin).href));
const LAZY = new Set(${JSON.stringify(lazy)}.map(p => new URL(p, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('pdf-toolbox-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('message', event => { if (event.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate' && url.origin === self.location.origin && !URLS.has(url.href)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match('/').then(response => response || fetch(event.request))));
    return;
  }
  const ocr = url.origin === self.location.origin && url.href.startsWith(new URL('ocr/', self.registration.scope).href);
  if (!URLS.has(url.href) && !LAZY.has(url.href) && !ocr) return;
  event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request).then(async response => {
    if (response) return response;
    const fetched = await fetch(event.request);
    if (fetched.ok && (ocr || LAZY.has(url.href))) await cache.put(event.request, fetched.clone());
    return fetched;
  })));
});\n`;
}
