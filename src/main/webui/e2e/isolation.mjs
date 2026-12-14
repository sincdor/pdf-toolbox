// Run with a locally installed playwright-core and Chromium; see README.md.
import { chromium } from 'playwright-core';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const appOrigin = 'http://localhost:10090', siteOrigin = 'http://localhost:10092';
const root = await mkdtemp(join(tmpdir(), 'pdf-isolation-'));
const app = join(root, 'app'), site = join(root, 'site');
const env = { ...process.env, VITE_PARENT_ORIGINS: siteOrigin, VITE_APP_ORIGIN: appOrigin, VITE_SITE_URL: siteOrigin, VITE_ADS_PROVIDER: 'fake' };
const servers = [];
let browser;
try {
  for (const [config, out] of [['vite.config.ts', app], ['vite.site.config.ts', site]]) {
    execFileSync('node', ['node_modules/vite/bin/vite.js', 'build', '--config', config, '--outDir', out], { env, stdio: 'inherit' });
  }
  async function serve(dir, port) {
    const lines = (await readFile(join(dir, '_headers'), 'utf8')).split('\n').slice(1);
    const headers = Object.fromEntries(lines.filter(line => line.includes(':')).map(line => { const i = line.indexOf(':'); return [line.slice(0, i).trim(), line.slice(i + 1).trim()]; }));
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        let path = resolve(dir, `.${decodeURIComponent(url.pathname)}`);
        if (path !== dir && !path.startsWith(dir + sep)) throw new Error('Invalid path');
        if (!extname(path)) path = join(path, 'index.html');
        const data = await readFile(path);
        res.writeHead(200, { ...headers, 'Content-Type': mime[extname(path)] || 'application/octet-stream' }); res.end(data);
      } catch { res.writeHead(404, headers); res.end(); }
    });
    await new Promise((ok, fail) => server.listen(port, '127.0.0.1', ok).on('error', fail));
    servers.push(server);
  }
  await serve(app, 10090); await serve(site, 10092);
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
  const context = await browser.newContext();
  const external = [], violations = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== appOrigin && url.origin !== siteOrigin) { external.push(url.href); return route.abort(); }
    return route.continue();
  });
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', e => { (window.__cspViolations ??= []).push(`${e.violatedDirective}: ${e.blockedURI}`); }));
  const page = await context.newPage();
  const siteResponse = await page.goto(`${siteOrigin}/ocr-pdf/`);
  assert.match(siteResponse.headers()['content-security-policy'], /frame-src http:\/\/localhost:10090/);
  const frameElement = page.locator('iframe');
  await frameElement.waitFor();
  const frame = await frameElement.elementHandle().then(h => h.contentFrame());
  assert.ok(frame);
  await frame.waitForLoadState();
  assert.equal(await frameElement.evaluate(el => el.contentDocument), null, 'parent must not access the app document');
  assert.equal(await frameElement.evaluate(el => { try { void el.contentWindow.document; return false; } catch (e) { return e.name === 'SecurityError'; } }), true, 'cross-origin document access must throw');
  const response = await context.request.get(`${appOrigin}/`);
  assert.match(response.headers()['content-security-policy'], /frame-ancestors http:\/\/localhost:10092/);
  const pdf = await PDFDocument.create();
  const pdfPage = pdf.addPage([400, 200]);
  pdfPage.drawText('HELLO PDF TOOLBOX', { x: 30, y: 100, size: 24, font: await pdf.embedFont(StandardFonts.Helvetica) });
  await frame.locator('input[type=file]').first().setInputFiles({ name: 'test.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  const skipTour = frame.getByRole('button', { name: /saltar|skip/i });
  if (await skipTour.isVisible({ timeout: 5000 }).catch(() => false)) await skipTour.click();
  await frame.locator('img[src^="blob:"]').first().waitFor({ timeout: 30000 });
  const dialog = frame.getByRole('dialog').filter({ hasText: /reconhecer texto|recognize text/i });
  await dialog.waitFor({ timeout: 10000 });
  await dialog.locator('select').first().selectOption('eng');
  await dialog.getByRole('button', { name: /^(reconhecer|recognize)$/i }).click();
  await dialog.getByRole('status').getByText(/reconhecimento concluído|recognition complete/i).waitFor({ timeout: 120000 });
  violations.push(...await frame.evaluate(() => window.__cspViolations || []));
  const standalone = await context.newPage();
  await standalone.goto(appOrigin);
  await standalone.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker startup timed out')), 30000))]));
  assert.ok(await standalone.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r?.active)), 'service worker must start');
  violations.push(...await standalone.evaluate(() => window.__cspViolations || []));
  assert.deepEqual(violations, [], 'CSP violations');
  assert.deepEqual(external, [], 'third-party requests');
  console.log('Isolation, PDF rendering, OCR and service-worker startup passed.');
} finally {
  await browser?.close();
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  await rm(root, { recursive: true, force: true });
}
