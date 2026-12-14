/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { appHeaders } from './security/headers';
import { buildOrigins } from "./security/origins";
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { assetList, cacheName, serviceWorker } from './src/pwa/build';

function translationAssets(): Plugin {
  const files: Record<string, string> = { 'worker.js': 'src/workers/translation-worker.js', 'translator-worker.js': 'node_modules/@browsermt/bergamot-translator/worker/translator-worker.js', 'bergamot-translator-worker.js': 'node_modules/@browsermt/bergamot-translator/worker/bergamot-translator-worker.js', 'bergamot-translator-worker.wasm': 'node_modules/@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm' };
  let building = false;
  return { name: 'translation-engine-assets', configResolved(config) { building = config.command === 'build'; }, configureServer(server) { server.middlewares.use(async (req, res, next) => { const name = req.url?.split('?')[0].replace(/^\/translation-engine\//, ''); if (!name || !files[name]) return next(); try { const { readFile } = await import('node:fs/promises'); res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'); res.end(await readFile(files[name])); } catch { next(); } }); }, async buildStart() { if (!building) return; const { readFile } = await import('node:fs/promises'); for (const [name, path] of Object.entries(files)) this.emitFile({ type: 'asset', fileName: `translation-engine/${name}`, source: await readFile(path) }); } };
}

function offline(): Plugin {
  return {
    name: 'offline-assets', enforce: 'post', apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        // Fetch the lazy encryption module during the initial page load, so using it
        // later does not require a network connection (including the first visit).
        const chunk = Object.values(context.bundle ?? {}).find(item => item.type === 'chunk' && Object.keys(item.modules).some(id => id.includes('/@cantoo/pdf-lib/')));
        return chunk ? [{ tag: 'link', attrs: { rel: 'modulepreload', href: `${context.server ? '/' : './'}${chunk.fileName}` }, injectTo: 'head' }] : [];
      },
    },
    async generateBundle(_, bundle) {
      // Public assets are copied by Vite, so include their contents in the version too.
      const { readFile } = await import('node:fs/promises');
      const publicPaths = ['theme-init.js', 'manifest.en.webmanifest', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'libheif/LICENSE.txt'];
      const entries = Object.values(bundle).map(item => ({ path: item.fileName, content: item.type === 'chunk' ? item.code : item.source }));
      const publicEntries = await Promise.all(publicPaths.map(async path => ({ path, content: new Uint8Array(await readFile(`public/${path}`)) })));
      const lazy = Object.values(bundle).filter(item => item.type === 'chunk' && Object.keys(item.modules).some(id => id.includes('/tesseract.js/'))).map(item => item.fileName);
      lazy.push(...entries.filter(item => item.path.startsWith('translation-engine/')).map(item => item.path));
      const all = [...entries.filter(item => item.path !== '_headers' && !lazy.includes(item.path)), ...publicEntries];
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(assetList(all.map(a => a.path)), cacheName([...entries, ...publicEntries, { path: 'sw.js', content: serviceWorker([], '') }]), lazy) });
    },
  };
}

// OCR assets are deliberately excluded from the precache manifest.
function ocrAssets(): Plugin {
  const files: Record<string, string> = {
    'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
    'tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
    'tesseract-core-lstm.wasm': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm',
    'por.traineddata.gz': 'node_modules/@tesseract.js-data/por/4.0.0/por.traineddata.gz',
    'eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz',
  };
  const read = async (name: string) => {
    const { readFile } = await import('node:fs/promises');
    const data: Uint8Array = await readFile(files[name]);
    // Remove unused library CDN defaults as a defence against accidental fallback.
    if (name === 'worker.min.js') return new TextEncoder().encode(new TextDecoder().decode(data).replaceAll('https://cdn.jsdelivr.net/npm/', '/ocr/'));
    return data;
  };
  return {
    name: 'local-ocr-assets',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = (req as unknown as { url?: string }).url?.split('?')[0].replace(/^\/ocr\//, '');
        if (!name || !files[name]) return next();
        try { const data = await read(name); res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); res.end(data); } catch { next(); }
      });
    },
    async writeBundle(options) {
      const { mkdir, writeFile } = await import('node:fs/promises');
      const dir = `${options.dir ?? 'dist'}/ocr`;
      await mkdir(dir, { recursive: true });
      await Promise.all(Object.keys(files).map(async name => writeFile(`${dir}/${name}`, await read(name))));
    },
    transform(code, id) {
      if (id.includes('/tesseract.js/src/createWorker.js')) {
        const marker = 'let worker = spawnWorker(options);';
        if (!code.includes(marker)) throw new Error('Unsupported Tesseract worker implementation');
        return code.replace(marker, `${marker}\n  if (_options.onWorkerCreated) _options.onWorkerCreated(worker);`);
      }
      if (id.includes('/tesseract.js/src/worker/browser/defaultOptions.js')) return code.replace('https://cdn.jsdelivr.net/npm/', '/ocr/');
    },
  };
}

// PDF libraries can include document values in diagnostics. Remove library console
// calls at bundle time without muting unrelated application or browser logs.
function privatePdfDiagnostics(): Plugin {
  return {
    name: 'private-pdf-diagnostics', enforce: 'pre',
    transform(code, id) {
      if (!/node_modules\/(?:@cantoo\/)?pdf-lib\/(?:es|cjs)\//.test(id)) return;
      return code.replace(/console\.(warn|log|error)\(/g, 'void (');
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  if (mode === "production") buildOrigins("app", env);
  const headers: Plugin = { name: 'app-security-headers', apply: 'build', generateBundle() { this.emitFile({ type: 'asset', fileName: '_headers', source: appHeaders() }); } };
  return {
  plugins: [privatePdfDiagnostics(), react(), ocrAssets(), translationAssets(), headers, offline()],
  // Development needs the PDF libraries prebundled: serving their large ES module
  // graphs individually can prevent the app from starting within the browser test.
  // The optimizer has its own plugin pipeline, separate from Vite transforms.
  ...(command === 'serve' && mode !== 'test' ? {
    optimizeDeps: { include: ['pdf-lib', '@cantoo/pdf-lib'], rolldownOptions: { plugins: [privatePdfDiagnostics()] } },
  } : {
    resolve: { alias: [{ find: /^pdf-lib$/, replacement: fileURLToPath(new URL('./node_modules/pdf-lib/es/index.js', import.meta.url)) }] },
    optimizeDeps: { exclude: ['pdf-lib', '@cantoo/pdf-lib'] },
  }),
  server: { port: 10091, strictPort: true },
  test: { server: { deps: { inline: ['pdf-lib', '@cantoo/pdf-lib'] } }, environment: 'node', include: ['src/**/*.test.ts'] },
};
});
