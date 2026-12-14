import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { pages, renderNotFound, renderPage, sitemap } from './site/generator';
import { siteHeaders, validateOrigins } from './security/headers';
import { buildOrigins } from "./security/origins";
import { adConfig, publisherAdsTxt } from './site/adConfig';

// Static files served from the site origin (favicons, manifests and social images; no runtime network).
const staticFiles: Record<string, { from: string; type: string }> = {
  '/icon-192.png': { from: 'public/icon-192.png', type: 'image/png' },
  '/icon-512.png': { from: 'public/icon-512.png', type: 'image/png' },
  '/apple-touch-icon.png': { from: 'site/assets/apple-touch-icon.png', type: 'image/png' },
  '/og-pt.png': { from: 'site/assets/og-pt.png', type: 'image/png' },
  '/og-en.png': { from: 'site/assets/og-en.png', type: 'image/png' },
  '/site.webmanifest': { from: 'site/assets/site.webmanifest', type: 'application/manifest+json' },
  '/site.en.webmanifest': { from: 'site/assets/site.en.webmanifest', type: 'application/manifest+json' },
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const ads = adConfig(env);
  const origins = mode === "production" ? buildOrigins("site", env) : undefined;
  const site = origins?.site || env.VITE_SITE_URL || 'http://localhost:10092';
  const app = origins?.app || env.VITE_APP_ORIGIN || 'http://localhost:10091';
  if (!origins) validateOrigins(site, app, false);
  const plugin: Plugin = {
    name: 'static-site',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = ((req as unknown as { url?: string }).url ?? '').split('?')[0];
        if (path === '/theme-init.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(readFileSync('public/theme-init.js')); return; }
        const file = staticFiles[path];
        if (file) { res.setHeader('Content-Type', file.type); res.end(readFileSync(file.from)); return; }
        if (path === '/404.html') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(renderNotFound(site, '/site/runtime.ts', '/site/site.css')); return; }
        const page = pages().find(p => p.path === path || (p.path !== '/' && p.path.slice(0, -1) === path));
        if (!page) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(renderPage(page, site, app, '/site/runtime.ts', '/site/site.css', ads, mode !== 'production'));
      });
    },
    generateBundle(_, bundle) {
      const script = Object.values(bundle).find(x => x.type === 'chunk' && x.isEntry);
      const css = Object.values(bundle).find(x => x.type === 'asset' && x.fileName.endsWith('.css'));
      if (!script || !css) throw new Error('Missing site assets');
      for (const page of pages()) this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}index.html`, source: renderPage(page, site, app, `/${script.fileName}`, `/${css.fileName}`, ads, false) });
      this.emitFile({ type: 'asset', fileName: '404.html', source: renderNotFound(site, `/${script.fileName}`, `/${css.fileName}`) });
      for (const [path, file] of Object.entries(staticFiles)) this.emitFile({ type: 'asset', fileName: path.slice(1), source: readFileSync(file.from) });
      this.emitFile({ type: 'asset', fileName: 'theme-init.js', source: readFileSync('public/theme-init.js', 'utf8') });
      this.emitFile({ type: 'asset', fileName: '_headers', source: siteHeaders(ads) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(site) });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\nSitemap: ${new URL('/sitemap.xml', site).href}\n` });
      const adsFile = publisherAdsTxt(ads.publisher);
      if (adsFile) this.emitFile({ type: 'asset', fileName: 'ads.txt', source: adsFile });
    },
  };
  return { define: { __ADS_ENABLED__: JSON.stringify(ads.enabled) }, plugins: [plugin], publicDir: false, server: { port: 10092, strictPort: true }, build: { outDir: 'dist-site', rollupOptions: { input: 'site/runtime.ts' } } };
});
