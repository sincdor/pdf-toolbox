import { parseHeaders } from '../security/parse.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { unzipSync, zlibSync } from 'fflate';
import { audits } from './a11y-perf.mjs';
import { appendAfterSigning, makeSignedPdf, tamperPdf } from './fixtures/signedPdf.mjs';

// Run from the webui directory. E2E_REUSE_DIST=1 deliberately skips both builds.
let appOrigin, siteOrigin, env;

// Choose ports before building because both origins are embedded in the assets.
// Record the chosen origins so reused builds keep matching their embedded URLs.
async function availablePort() {
  const socket = createServer();
  await new Promise((ok, fail) => { socket.once('error', fail); socket.listen(0, 'localhost', ok); });
  const port = socket.address().port;
  await new Promise((ok, fail) => socket.close(error => error ? fail(error) : ok()));
  return port;
}
async function portAvailable(port) {
  const socket = createServer();
  return new Promise((resolvePort, reject) => {
    socket.once('error', error => error.code === 'EADDRINUSE' ? resolvePort(false) : reject(error));
    socket.listen(port, 'localhost', () => socket.close(error => error ? reject(error) : resolvePort(true)));
  });
}
const screens = resolve('e2e/screenshots');
const baselines = resolve('e2e/baselines');
const children = [];
let server, browser;
let visualBaselinesAvailable = true;

function command(args, opts = {}) {
  if (args[0] === 'npm' && process.env.npm_execpath) args = [process.execPath, process.env.npm_execpath, ...args.slice(1)];
  const child = spawn(args[0], args.slice(1), { stdio: opts.background ? 'ignore' : 'inherit', env, ...opts });
  if (opts.background) { children.push(child); return child; }
  return new Promise((ok, fail) => { child.on('error', fail); child.on('exit', code => code === 0 ? ok() : fail(new Error(`${args.join(' ')} exited ${code}`))); });
}
async function ready(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child?.exitCode !== null && child?.exitCode !== undefined) throw new Error(`Server exited: ${child.exitCode}`);
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await delay(200);
  }
  throw new Error(`Server did not start: ${url}`);
}
// waitForFunction treats a returned Promise as truthy before it resolves.
async function waitForAsync(page, predicate, message) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await page.evaluate(predicate)) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${message}`);
}
async function generatedHeaders(root) {
  return parseHeaders(await readFile(resolve(root, '_headers'), 'utf8'));
}
async function staticSite() {
  const root = resolve('dist-site');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  return createServer(async (req, res) => {
    let headers = {};
    try {
      headers = await generatedHeaders('dist-site');
      const path = decodeURIComponent(new URL(req.url, siteOrigin).pathname);
      let file = resolve(root, `.${path}`);
      if (file !== root && !file.startsWith(root + sep)) throw new Error('Invalid path');
      if (path.endsWith('/')) file = resolve(file, 'index.html');
      const data = await readFile(file);
      res.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] || 'application/octet-stream' }); res.end(data);
    } catch { res.writeHead(404, headers); res.end(); }
  });
}
const labels = {
  pt: { demo: 'Experimentar com um exemplo', settings: 'Definições e privacidade', help: 'Ajuda', system: 'Tema automático (segue o sistema)', dark: 'Tema escuro', light: 'Tema claro', rotate: 'Rodar para a direita', move: 'Mover para a direita', sample: 'Usar uma assinatura de exemplo', export: 'Exportar', download: 'Descarregar' },
  en: { demo: 'Try it with a sample', settings: 'Settings and privacy', help: 'Help', system: 'Automatic theme (follows the system)', dark: 'Dark theme', light: 'Light theme', rotate: 'Rotate right', move: 'Move right', sample: 'Use a sample signature', export: 'Export', download: 'Download' },
};
const cards = page => page.locator('.grid .card[data-index]:not(.add-card)');
async function openHelp(page, lang) {
  // The layout checks below are synchronous; wait until React has mounted it.
  await page.locator('header').waitFor({ state: 'visible' });
  const compact = page.locator('.header-compact:visible');
  if (await compact.count()) {
    if (!await compact.evaluate(el => el.open)) await compact.locator('summary').click();
    await compact.getByRole('button', { name: labels[lang].help, exact: true }).click();
  } else if (await page.locator('.mobile-more:visible').count()) {
    const mobile = page.locator('.mobile-more:visible');
    if (!await mobile.evaluate(el => el.open)) await mobile.locator('summary').click();
    await mobile.getByRole('button', { name: labels[lang].help, exact: true }).click();
  } else {
    await page.getByRole('button', { name: labels[lang].help, exact: true }).click();
  }
}
async function openDemo(page, lang) {
  await page.getByRole('button', { name: labels[lang].demo, exact: true }).click();
  await cards(page).nth(3).waitFor({ state: 'visible', timeout: 30000 });
  assert.equal(await cards(page).count(), 4);
}
async function findDesktopAction(page, name) {
  const toolbar = page.locator('.grouped-toolbar:visible');
  const buttons = toolbar.locator(':scope > .toolbar-menu-wrap > button');
  for (let i = 0; i < await buttons.count(); i++) {
    await buttons.nth(i).click();
    const item = toolbar.getByRole('menuitem', { name, exact: true });
    if (await item.count()) return item;
    await buttons.nth(i).click();
  }
  throw new Error(`Toolbar action not found: ${name}`);
}
async function desktopAction(page, name) { await (await findDesktopAction(page, name)).click(); }
async function mobilePreferences(page, currentLang, nextLang, theme) {
  await page.locator('.mobile-more summary').click();
  await page.locator('.mobile-more-menu').getByRole('button', { name: labels[currentLang].settings, exact: true }).click();
  const dialog = page.locator('dialog[open]');
  assert.equal(await dialog.locator('.settings-preferences > [role=group]').count(), 2);
  await dialog.getByText(/libheif-js 1\.23\.5.*LGPL/).waitFor();
  assert.equal(await dialog.getByRole('link', { name: currentLang === 'pt' ? 'Ler o texto da licença' : 'Read the license text' }).getAttribute('href'), '/libheif/LICENSE.txt');
  if (nextLang !== currentLang) await dialog.locator(`button[lang=${nextLang}]`).click();
  if (theme) await dialog.getByRole('button', { name: labels[nextLang][theme], exact: true }).click();
  assert.equal(await dialog.locator(`.settings-preferences button[lang=${nextLang}]`).getAttribute('aria-pressed'), 'true');
  if (theme) assert.equal(await dialog.getByRole('button', { name: labels[nextLang][theme], exact: true }).getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await page.locator('.mobile-more').evaluate(el => { el.open = false; });
}
async function preferences(page, currentLang, nextLang, theme) {
  if (await page.locator('header button[lang=pt]').isVisible()) {
    if (nextLang !== currentLang) await page.locator(`header button[lang=${nextLang}]`).click();
    if (theme) await page.locator('header').getByRole('button', { name: labels[nextLang][theme], exact: true }).click();
  } else if (await page.locator('.header-compact summary').isVisible()) {
    const menu = page.locator('.header-compact');
    await menu.locator('summary').click();
    await menu.locator('.header-compact-menu').getByRole('button', { name: labels[currentLang].settings, exact: true }).click();
    const dialog = page.locator('dialog[open]');
    assert.equal(await dialog.locator('.settings-preferences > [role=group]').count(), 2);
    if (nextLang !== currentLang) await dialog.locator(`button[lang=${nextLang}]`).click();
    if (theme) await dialog.getByRole('button', { name: labels[nextLang][theme], exact: true }).click();
    assert.equal(await dialog.locator(`.settings-preferences button[lang=${nextLang}]`).getAttribute('aria-pressed'), 'true');
    if (theme) assert.equal(await dialog.getByRole('button', { name: labels[nextLang][theme], exact: true }).getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await menu.evaluate(el => { el.open = false; });
  } else await mobilePreferences(page, currentLang, nextLang, theme);
  await page.waitForFunction(([lang, theme]) => document.documentElement.lang.startsWith(lang) && (!theme || (theme === 'system' ? !document.documentElement.hasAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(document.documentElement).colorScheme.includes('dark') : document.documentElement.dataset.theme === theme)), [nextLang, theme]);
}
async function visual(page, name, options = {}) {
  if (!visualBaselinesAvailable) return;
  const screenshotOptions = options;
  await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 3000))]));
  await page.waitForTimeout(150);
  const actual = await page.screenshot({ type: 'png', ...screenshotOptions });
  const path = resolve(baselines, name);
  if (process.env.UPDATE_BASELINES === '1' || (process.env.UPDATE_HOMEPAGE_BASELINES === '1' && name.endsWith('-homepage.png')) || (process.env.UPDATE_TOOL_BASELINES === '1' && name.endsWith('-tool.png'))) { await writeFile(path, actual); return; }
  let expected;
  try { expected = await readFile(path); } catch { throw new Error(`Missing visual baseline ${path}; run UPDATE_BASELINES=1 npm run test:e2e`); }
  const result = await page.evaluate(async ([a, b]) => {
    const load = src => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = 'data:image/png;base64,' + src; });
    const [x, y] = await Promise.all([load(a), load(b)]);
    if (x.width !== y.width || x.height !== y.height) return { mismatch: 1, dimensions: false };
    const height = x.height;
    const canvas = document.createElement('canvas'); canvas.width = x.width; canvas.height = height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(x, 0, 0); const first = ctx.getImageData(0, 0, x.width, height).data;
    ctx.clearRect(0, 0, x.width, height); ctx.drawImage(y, 0, 0); const second = ctx.getImageData(0, 0, x.width, height).data;
    let changed = 0; for (let i = 0; i < first.length; i += 4) if (Math.max(...[0, 1, 2, 3].map(j => Math.abs(first[i+j] - second[i+j]))) > 32) changed++;
    return { mismatch: changed / (x.width * height), dimensions: true };
  }, [actual.toString('base64'), expected.toString('base64')]);
  if (!(result.dimensions && result.mismatch < 0.02)) await writeFile(resolve(screens, 'actual-' + name), actual);
  assert.ok(result.dimensions && result.mismatch < 0.02, `Visual difference ${name}: ${JSON.stringify(result)}`);
}
async function geometry(page) {
  return page.evaluate(() => Object.fromEntries(['header.toolbar.main', 'header.toolbar.main > *', '.mobile-workspace-nav', '.mobile-workspace-nav > button', '.mobile-workspace-nav > details', '.grouped-toolbar > .toolbar-menu-wrap > button'].map(selector => [selector, [...document.querySelectorAll(selector)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })])));
}
function compareGeometry(a, b) {
  for (const key of Object.keys(a)) {
    assert.equal(a[key].length, b[key].length, `${key} element count changed`);
    a[key].forEach((box, i) => box.forEach((v, j) => assert.ok(Math.abs(v - b[key][i][j]) <= 1, `${key}[${i}] dimension ${j}: ${v} vs ${b[key][i][j]}`)));
  }
}
async function noOverflow(page) {
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, body: document.body.scrollWidth, dialogs: [...document.querySelectorAll('dialog[open], dialog[open] .modal-body')].map(e => [e.scrollWidth, e.clientWidth]) }));
  assert.ok(widths.scroll <= widths.client + 1 && widths.body <= widths.client + 1 && widths.dialogs.every(([scroll, client]) => scroll <= client + 1), `Horizontal overflow: ${JSON.stringify(widths)}`);
}
async function editorState(page) {
  return page.evaluate(() => ({
    pages: [...document.querySelectorAll('.epage')].map(e => e.id),
    placements: [...document.querySelectorAll('.epage .placement')].map(e => [e.closest('.epage')?.id, e.getAttribute('style')]),
    active: document.querySelector('.page-rail .rail-item.on')?.getAttribute('data-id'),
    zoom: document.querySelector('.zoom-bar span')?.textContent,
    tool: [...document.querySelectorAll('.tool-picker [role=radio]')].findIndex(e => e.getAttribute('aria-checked') === 'true'),
  }));
}
async function enterSign(page, lang) {
  const tab = page.locator('[data-tour=sign-tab]');
  if (await tab.isVisible()) {
    assert.equal(await tab.locator('xpath=..').evaluate(el => el.tagName), 'NAV');
    await tab.click();
    assert.ok(await tab.evaluate(el => el.classList.contains('on')));
  }
  else await page.locator('.mobile-workspace-nav > button').nth(2).click();
  await page.locator('.epage .overlay').first().waitFor();
  const toggle = page.locator('.sheet-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.getByRole('button', { name: labels[lang].sample, exact: true }).click();
  if (await toggle.isVisible()) {
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'hidden' });
  }
  const second = page.locator('.epage').nth(1);
  await second.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await second.locator('.overlay.can-place').click({ position: { x: 100, y: 100 } });
  await page.locator('.placement').first().waitFor();
  const id = (await second.getAttribute('id')).slice(3);
  await page.waitForFunction(id => [...document.querySelectorAll('.page-rail .rail-item.on')].some(e => e.getAttribute('data-id') === id), id);
}
function watchRequests(context, origin) {
  const external = [];
  context.on('request', request => { const url = new URL(request.url()); if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) external.push(request.url()); });
  context.on('page', page => page.on('websocket', ws => { if (new URL(ws.url()).host !== new URL(origin).host) external.push(ws.url()); }));
  return external;
}
async function exportPdf(page, lang, expectedPages = 4, inspectBytes = () => {}) {
  await page.locator('header [data-tour=export]').click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor(); await noOverflow(page);
  await dialog.getByRole('button', { name: labels[lang].export, exact: true }).click();
  const downloadButton = dialog.getByRole('button', { name: labels[lang].download, exact: true });
  await downloadButton.waitFor({ timeout: 60000 });
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const path = await download.path();
  const bytes = await readFile(path);
  inspectBytes(bytes);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), expectedPages);
  await page.keyboard.press('Escape');
  return pdf;
}
async function existingTextWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  try {
    await context.addInitScript(() => {
      localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true }));
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) {
        if (window.__captureRaster && this.width > 500 && this.height > 500) window.__rasterImage = this.toDataURL('image/png');
        return original.apply(this, args);
      };
    });
    const page = await context.newPage();
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 300]).drawText('Total: 100 EUR', { x: 40, y: 200, size: 18 });
    await page.goto(appOrigin);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'text.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await page.locator('[data-tour=sign-tab]').click();
    await page.getByRole('radio', { name: 'Redact', exact: true }).click();
    await page.getByRole('radio', { name: 'Edit existing text' }).click();
    await page.locator('.epage .overlay').first().click({ position: { x: 20, y: 20 } });
    assert.equal(await page.locator('.epage .placement').count(), 0, 'Text mode must not place a redaction');
    await page.getByRole('radio', { name: 'Create form fields' }).click();
    await page.locator('.form-creator').getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('radio', { name: 'Edit existing text' }).click();
    await page.locator('.epage .overlay').first().click({ position: { x: 20, y: 20 } });
    assert.equal(await page.locator('.new-form-widget').count(), 0, 'Text mode must cancel pending form creation');
    const run = page.getByRole('button', { name: 'Total: 100 EUR: Edit existing text' });
    await run.click();
    const input = page.locator('.existing-editor input');
    await input.fill('Total: 250 EUR'); await input.press('Escape');
    await run.click(); await input.fill('Total: 250 EUR'); await input.press('Enter');
    await input.waitFor({ state: 'hidden' });
    const extract = async (pdf, pageNumber = 1) => {
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: await pdf.save(), useSystemFonts: true });
      const text = (await (await (await task.promise).getPage(pageNumber)).getTextContent()).items.map(item => item.str ?? '').join(' ');
      await task.destroy(); return text;
    };
    const text = await extract(await exportPdf(page, 'en', 1));
    assert(text.includes('250') && !text.includes('100'), `Unexpected exported text: ${text}`);
    const rasterExport = async (target, mode) => {
      await target.evaluate(() => { window.__captureRaster = true; window.__rasterImage = null; });
      await target.locator('header [data-tour=export]').click();
      const dialog = target.locator('dialog[open]'); await dialog.waitFor();
      if (mode === 'scan') {
        await dialog.getByRole('radio', { name: /Scanned/ }).check();
        await dialog.locator('input[type=range]').fill('0');
      } else await dialog.getByRole('radio', { name: /Normal/ }).check();
      await dialog.getByRole('button', { name: 'Export', exact: true }).click();
      await dialog.getByRole('button', { name: 'Download', exact: true }).waitFor({ timeout: 60000 });
      const image = await target.evaluate(() => { window.__captureRaster = false; return window.__rasterImage; });
      assert(image, `${mode}: raster canvas was not captured`);
      await target.keyboard.press('Escape'); return image;
    };
    const addRedaction = async target => {
      await target.getByRole('radio', { name: 'Redact', exact: true }).click();
      await target.locator('.epage .overlay').first().click({ position: { x: 20, y: 20 } });
      await target.locator('.epage .placement').first().waitFor();
    };
    const reference = async (value, mode) => {
      const target = await context.newPage(); const fixture = await PDFDocument.create();
      fixture.addPage([300, 300]).drawText(`Total: ${value} EUR`, { x: 40, y: 200, size: 18 });
      await target.goto(appOrigin);
      await target.locator('input[type=file]').first().setInputFiles({ name: 'reference.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fixture.save()) });
      await target.locator('[data-tour=sign-tab]').click();
      if (mode === 'redacted') await addRedaction(target);
      const image = await rasterExport(target, mode); await target.close(); return image;
    };
    for (const mode of ['scan', 'redacted']) {
      if (mode === 'redacted') await addRedaction(page);
      const edited = await rasterExport(page, mode);
      const correct = await reference('250', mode); const old = await reference('100', mode);
      const distances = await page.evaluate(async images => {
        const pixels = await Promise.all(images.map(async src => {
          const img = new Image(); img.src = src; await img.decode();
          const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
          return ctx.getImageData(100, 205, 450, 90).data;
        }));
        return [1, 2].map(i => { let sum = 0; for (let j = 0; j < pixels[0].length; j += 4) sum += Math.abs(pixels[0][j] - pixels[i][j]); return sum; });
      }, [edited, correct, old]);
      assert(distances[0] < distances[1] * 0.5, `${mode} raster does not match edited text: ${distances}`);
      if (mode === 'redacted') await page.keyboard.press('Control+z');
    }
    await page.keyboard.press('Control+z');
    const undone = await extract(await exportPdf(page, 'en', 1));
    assert(undone.includes('100') && !undone.includes('250'), `Undo did not restore text: ${undone}`);
    // PDF.js merges adjacent show operators; each must remain independently editable,
    // even when the same document contains an unrelated form field.
    let merged = await PDFDocument.create(); let mp = merged.addPage([300, 300]);
    mp.drawText('X'); merged.getForm().createCheckBox('check').addToPage(mp, { x: 10, y: 10 });
    merged = await PDFDocument.load(await merged.save()); mp = merged.getPage(0);
    const fontResources = mp.node.Resources().lookup(PDFName.of('Font'), PDFDict);
    const fontName = fontResources.keys()[0].decodeText();
    mp.node.set(PDFName.of('Contents'), merged.context.register(merged.context.flateStream(`BT /${fontName} 18 Tf 1 0 0 1 40 200 Tm (Total: ) Tj (100) Tj ( EUR) Tj ET`)));
    const mergedPage = await context.newPage(); await mergedPage.goto(appOrigin);
    await mergedPage.locator('input[type=file]').first().setInputFiles({ name: 'merged.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await merged.save()) });
    await mergedPage.locator('[data-tour=sign-tab]').click();
    await mergedPage.getByRole('radio', { name: 'Edit existing text' }).click();
    await mergedPage.getByRole('button', { name: '100: Edit existing text' }).click();
    const mergedInput = mergedPage.locator('.existing-editor input');
    await mergedInput.fill('250'); await mergedInput.press('Enter');
    const mergedText = await extract(await exportPdf(mergedPage, 'en', 1));
    assert(mergedText.includes('250') && !mergedText.includes('100'), `Merged run export: ${mergedText}`);
    await mergedPage.keyboard.press('Control+z');
    const mergedUndo = await extract(await exportPdf(mergedPage, 'en', 1));
    assert(mergedUndo.includes('100') && !mergedUndo.includes('250'), `Merged run undo: ${mergedUndo}`);
    await mergedPage.close();
    // Positioning in TJ can produce extracted spaces; leading offsets must not hide overflow.
    let positioned = await PDFDocument.create(); let pp = positioned.addPage([300, 300]);
    pp.drawText('X'); positioned = await PDFDocument.load(await positioned.save()); pp = positioned.getPage(0);
    const pr = pp.node.Resources(), pf = pr.lookup(PDFName.of('Font'), PDFDict), pk = pf.keys()[0];
    const mac = positioned.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'MacRomanEncoding' });
    pr.set(PDFName.of('ExtGState'), positioned.context.obj({ GS1: { Type: 'ExtGState', Font: [positioned.context.register(mac), 18] } }));
    pp.node.set(PDFName.of('Contents'), positioned.context.register(positioned.context.flateStream(`BT /${pk.decodeText()} 18 Tf 1 0 0 1 40 240 Tm [(Total:) -500 (100) -500 (EUR)] TJ 1 0 0 1 40 190 Tm [-500 (Hello)] TJ /GS1 gs 1 0 0 1 40 140 Tm (Unsafe) Tj ET`)));
    const positionedPage = await context.newPage(); await positionedPage.goto(appOrigin);
    await positionedPage.locator('input[type=file]').first().setInputFiles({ name: 'positioned.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await positioned.save()) });
    await positionedPage.locator('[data-tour=sign-tab]').click();
    await positionedPage.getByRole('radio', { name: 'Edit existing text' }).click();
    await positionedPage.getByRole('button', { name: 'Unsafe: Font or text is not supported for safe editing.' }).waitFor();
    await positionedPage.getByRole('button', { name: 'Hello: Edit existing text' }).click();
    const positionedInput = positionedPage.locator('.existing-editor input');
    await positionedInput.fill('World'); await positionedInput.press('Enter');
    await positionedPage.getByText('The text exceeds its original width.').waitFor();
    await positionedPage.getByRole('button', { name: 'Total: 100 EUR: Edit existing text' }).click();
    await positionedInput.fill('Total: 250 EUR'); await positionedInput.press('Enter');
    const positionedText = await extract(await exportPdf(positionedPage, 'en', 1));
    assert(positionedText.includes('250') && !positionedText.includes('100'), `Positioned TJ export: ${positionedText}`);
    await positionedPage.close();
    // Signature declarations require a blocking, explicit confirmation before editing.
    const signed = await PDFDocument.create(); signed.addPage([300, 300]).drawText('Signed text', { x: 40, y: 200 });
    signed.catalog.set(PDFName.of('AcroForm'), signed.context.obj({ SigFlags: 1, Fields: [] }));
    const signedPage = await context.newPage(); await signedPage.goto(appOrigin);
    await signedPage.locator('input[type=file]').first().setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await signed.save()) });
    await signedPage.locator('[data-tour=sign-tab]').click();
    await signedPage.getByRole('radio', { name: 'Edit existing text' }).click();
    await signedPage.getByRole('button', { name: /Signed text: Editing this PDF invalidates/ }).click();
    const confirmation = signedPage.locator('dialog[open]');
    await confirmation.getByText('Editing this PDF invalidates its signatures. Do you want to continue?').waitFor();
    assert.equal(await signedPage.locator('.existing-editor input').count(), 0);
    assert.equal(await confirmation.evaluate(el => getComputedStyle(el).pointerEvents), 'auto', 'Signature confirmation must accept pointer input');
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await confirmation.waitFor({ state: 'hidden' });
    await signedPage.getByRole('button', { name: /Signed text: Editing this PDF invalidates/ }).click();
    await confirmation.getByRole('button', { name: 'Continue editing' }).click();
    await signedPage.getByRole('button', { name: 'Signed text: Edit existing text' }).click();
    await signedPage.locator('.existing-editor input').fill('Changed text');
    await signedPage.locator('.existing-editor input').press('Enter');
    const signedText = await extract(await exportPdf(signedPage, 'en', 1));
    assert(signedText.includes('Changed text') && !signedText.includes('Signed text'));
    await signedPage.close();
    // A signature widget in another source must not block an unsigned edit.
    const unsignedMixed = await PDFDocument.create(); unsignedMixed.addPage([300, 300]).drawText('Unsigned hello', { x: 40, y: 200 });
    const signedMixed = await PDFDocument.create(); const signedMixedPage = signedMixed.addPage([300, 300]);
    const widget = signedMixed.context.register(signedMixed.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [10, 10, 100, 40], T: 'Signature' }));
    signedMixedPage.node.set(PDFName.of('Annots'), signedMixed.context.obj([widget]));
    signedMixed.catalog.set(PDFName.of('AcroForm'), signedMixed.context.obj({ Fields: [widget] }));
    const mixedPage = await context.newPage(); await mixedPage.goto(appOrigin);
    await mixedPage.locator('input[type=file]').first().setInputFiles([
      { name: 'unsigned.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await unsignedMixed.save()) },
      { name: 'signed-other.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await signedMixed.save()) },
    ]);
    await mixedPage.locator('[data-tour=sign-tab]').click();
    await mixedPage.getByRole('radio', { name: 'Edit existing text' }).click();
    await mixedPage.getByRole('button', { name: 'Unsigned hello: Edit existing text' }).click();
    await mixedPage.locator('.existing-editor input').fill('Unsigned changed');
    await mixedPage.locator('.existing-editor input').press('Enter');
    const mixedText = await extract(await exportPdf(mixedPage, 'en', 2));
    assert(mixedText.includes('Unsigned changed') && !mixedText.includes('Unsigned hello'), `Mixed source export: ${mixedText}`);
    await mixedPage.close();
    // The same Form may be used on multiple pages; edit only one invocation.
    const formSource = await PDFDocument.create(); formSource.addPage([200, 200]).drawText('Shared form', { x: 20, y: 100 });
    const formDoc = await PDFDocument.create(); const [embeddedForm] = await formDoc.embedPdf(await formSource.save());
    formDoc.addPage([300, 300]).drawPage(embeddedForm); formDoc.addPage([300, 300]).drawPage(embeddedForm);
    const formPage = await context.newPage(); await formPage.goto(appOrigin);
    await formPage.locator('input[type=file]').first().setInputFiles({ name: 'shared-form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await formDoc.save()) });
    await formPage.locator('[data-tour=sign-tab]').click();
    await formPage.getByRole('radio', { name: 'Edit existing text' }).click();
    await formPage.locator('.epage').filter({ has: formPage.locator('.pageno', { hasText: '1 / 2' }) }).getByRole('button', { name: 'Shared form: Edit existing text' }).click();
    await formPage.locator('.existing-editor input').fill('Changed form');
    await formPage.locator('.existing-editor input').press('Enter');
    const formOutput = await exportPdf(formPage, 'en', 2);
    const firstFormText = await extract(formOutput, 1), secondFormText = await extract(formOutput, 2);
    assert(firstFormText.includes('Changed form') && !firstFormText.includes('Shared form'), `First Form page: ${firstFormText}`);
    assert(secondFormText.includes('Shared form') && !secondFormText.includes('Changed form'), `Second Form page: ${secondFormText}`);
    await formPage.close();
    // Repeated text remains independently editable through deep shared Forms.
    let deepDoc = await PDFDocument.create();
    const deepInner = deepDoc.addPage([300, 300]);
    deepInner.drawText('Repeated form', { x: 20, y: 200 });
    deepInner.drawText('Repeated form', { x: 20, y: 100 });
    for (let i = 0; i < 6; i++) {
      const wrapper = await PDFDocument.create();
      const [nested] = await wrapper.embedPdf(await deepDoc.save());
      wrapper.addPage([300, 300]).drawPage(nested);
      deepDoc = wrapper;
    }
    const deepOuter = await PDFDocument.create(), [deepShared] = await deepOuter.embedPdf(await deepDoc.save());
    deepOuter.addPage([300, 300]).drawPage(deepShared); deepOuter.addPage([300, 300]).drawPage(deepShared);
    const deepPage = await context.newPage(); await deepPage.goto(appOrigin);
    await deepPage.locator('input[type=file]').first().setInputFiles({ name: 'deep-form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await deepOuter.save()) });
    await deepPage.locator('[data-tour=sign-tab]').click();
    await deepPage.getByRole('radio', { name: 'Edit existing text' }).click();
    const firstDeepPage = deepPage.locator('.epage').filter({ has: deepPage.locator('.pageno', { hasText: '1 / 2' }) });
    await firstDeepPage.getByRole('button', { name: 'Repeated form: Edit existing text' }).nth(1).click();
    await firstDeepPage.locator('.existing-editor input').fill('Changed form');
    await firstDeepPage.locator('.existing-editor input').press('Enter');
    const deepOutput = await exportPdf(deepPage, 'en', 2);
    const firstDeepText = await extract(deepOutput, 1), secondDeepText = await extract(deepOutput, 2);
    assert(firstDeepText.includes('Changed form') && firstDeepText.includes('Repeated form'), `First deep Form page: ${firstDeepText}`);
    assert.equal((secondDeepText.match(/Repeated form/g) || []).length, 2, `Second deep Form page: ${secondDeepText}`);
    assert(!secondDeepText.includes('Changed form'));
    await deepPage.close();
    // Unused aliases must not retain the original Form in the downloaded bytes.
    const aliasDoc = await PDFDocument.create(), aliasPage = aliasDoc.addPage([300, 300]);
    const aliasFont = await aliasDoc.embedFont('Helvetica');
    const aliasForm = aliasDoc.context.register(aliasDoc.context.stream('BT /F1 16 Tf 1 0 0 1 40 200 Tm (PrivateOriginal) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 300], Resources: { Font: { F1: aliasFont.ref } } }));
    aliasPage.node.set(PDFName.of('Resources'), aliasDoc.context.obj({ XObject: { Original: aliasForm, UnusedAlias: aliasForm } }));
    aliasPage.node.set(PDFName.of('Contents'), aliasDoc.context.register(aliasDoc.context.flateStream('/Original Do')));
    const aliasBrowser = await context.newPage(); await aliasBrowser.goto(appOrigin);
    await aliasBrowser.locator('input[type=file]').first().setInputFiles({ name: 'alias.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await aliasDoc.save()) });
    await aliasBrowser.locator('[data-tour=sign-tab]').click();
    await aliasBrowser.getByRole('radio', { name: 'Edit existing text' }).click();
    await aliasBrowser.getByRole('button', { name: 'PrivateOriginal: Edit existing text' }).click();
    await aliasBrowser.locator('.existing-editor input').fill('Replacement');
    await aliasBrowser.locator('.existing-editor input').press('Enter');
    let aliasBytes;
    await exportPdf(aliasBrowser, 'en', 1, bytes => { aliasBytes = bytes; assert(!bytes.includes(Buffer.from('PrivateOriginal')), 'Downloaded PDF retains the original Form bytes'); });
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const aliasTask = getDocument({ data: new Uint8Array(aliasBytes), useSystemFonts: true });
    const aliasText = (await (await (await aliasTask.promise).getPage(1)).getTextContent()).items.map(item => item.str ?? '').join(' ');
    await aliasTask.destroy();
    assert(aliasText.includes('Replacement') && !aliasText.includes('PrivateOriginal'), `Aliased Form export: ${aliasText}`);
    await aliasBrowser.close();
    // A composite Identity-H TrueType font is intentionally outside the simple-font subset.
    const composite = await PDFDocument.create(); const cp = composite.addPage([300, 300]);
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Test def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0041> <0041> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const descendant = composite.context.register(composite.context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Helvetica', CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 }, DW: 600 }));
    const font = composite.context.register(composite.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'Helvetica', Encoding: 'Identity-H', DescendantFonts: [descendant], ToUnicode: composite.context.register(composite.context.flateStream(cmap)) }));
    cp.node.set(PDFName.of('Resources'), composite.context.obj({ Font: { F1: font } }));
    cp.node.set(PDFName.of('Contents'), composite.context.register(composite.context.flateStream('BT /F1 18 Tf 1 0 0 1 40 200 Tm <0041> Tj ET')));
    const second = await context.newPage(); await second.goto(appOrigin);
    await second.locator('input[type=file]').first().setInputFiles({ name: 'identity.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await composite.save()) });
    await second.locator('[data-tour=sign-tab]').click();
    await second.getByRole('radio', { name: 'Edit existing text' }).click();
    const unsupported = second.getByRole('button', { name: /A: Font or text is not supported/ });
    await unsupported.waitFor(); await unsupported.click();
    await second.getByText('Font or text is not supported for safe editing.').waitFor();
    await second.close();
    console.log('PASS existing text edit, export and undo');
  } finally { await context.close(); }
  const mobile = await browser.newContext({ viewport: { width: 320, height: 640 } });
  try {
    await mobile.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await mobile.newPage();
    const pdf = await PDFDocument.create(); const sheet = pdf.addPage([300, 300]);
    sheet.drawText('Footer', { x: 200, y: 4, size: 12 });
    await page.goto(appOrigin);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'footer.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    const tab = page.locator('[data-tour=sign-tab]');
    if (await tab.isVisible()) await tab.click(); else await page.locator('.mobile-workspace-nav > button').nth(2).click();
    await page.getByRole('button', { name: 'Show options' }).click();
    const tool = page.getByRole('radio', { name: 'Edit existing text' });
    await tool.scrollIntoViewIfNeeded(); await tool.click();
    await page.getByRole('button', { name: 'Footer: Edit existing text' }).click();
    const input = page.locator('.existing-editor input');
    await input.fill('🙂'); await input.press('Enter');
    const alert = page.locator('.existing-editor [role=alert]'); await alert.waitFor();
    const editorBounds = await page.locator('.existing-editor').boundingBox();
    const alertBounds = await alert.boundingBox();
    const pageBounds = await page.locator('.epage').first().boundingBox();
    assert(editorBounds.y >= pageBounds.y && alertBounds.y + alertBounds.height <= pageBounds.y + pageBounds.height + 1, 'Inline editor and warning must fit within the page');
    await input.fill('A much longer footer'); await input.press('Enter');
    await page.getByText('The text exceeds its original width.').waitFor();
    console.log('PASS mobile inline text editor');
  } finally { await mobile.close(); }
}
async function groupedToolbarViewportRegression() {
  const context = await browser.newContext({ viewport: { width: 1920, height: 768 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin); await openDemo(page, 'en');
    for (const mode of ['organize', 'sign']) {
      if (mode === 'sign') await page.locator('header').getByRole('button', { name: 'Sign', exact: true }).click();
      const toolbar = page.locator('.grouped-toolbar:visible');
      const counts = [];
      for (const width of [1920, 1366, 1024]) {
        await page.setViewportSize({ width, height: 768 });
        await page.waitForTimeout(1200);
        const groups = toolbar.locator(':scope > .toolbar-menu-wrap > button:not([data-overflow])');
        counts.push(await groups.count());
        assert.equal(await toolbar.locator(':scope > .toolbar-menu-wrap > button[data-overflow]').count(), width === 1920 ? 0 : 1, `${mode} ${width}: overflow`);
        const items = [];
        for (const button of await toolbar.locator(':scope > .toolbar-menu-wrap > button').all()) {
          await button.click(); items.push(...await toolbar.getByRole('menuitem').evaluateAll(els => els.map(el => el.getAttribute('aria-label'))));
          await page.keyboard.press('Escape');
          assert(await button.evaluate(el => el === document.activeElement), 'Escape restores the group button');
        }
        for (const name of ['Add files', 'Crop', 'Text', 'Compress', 'Redact', 'Document properties']) assert(items.includes(name), `${mode} ${width}: missing ${name}`);
        if (mode === 'sign') for (const name of ['Undo (Ctrl+Z)', 'Redo (Ctrl+Shift+Z)']) assert(items.includes(name), `${width}: missing ${name}`);
      }
      assert(counts[0] > counts[1] && counts[1] > counts[2], `${mode}: expected progressive overflow: ${counts}`);
      if (mode === 'sign') {
        await desktopAction(page, 'Rotate right');
        let undo = await findDesktopAction(page, 'Undo (Ctrl+Z)');
        assert.notEqual(await undo.getAttribute('aria-disabled'), 'true'); await undo.click();
        const redo = await findDesktopAction(page, 'Redo (Ctrl+Shift+Z)');
        assert.notEqual(await redo.getAttribute('aria-disabled'), 'true'); await redo.click();
      }
    }
  } finally { await context.close(); }
  console.log('PASS grouped toolbar viewport and sign history regressions');
}

async function groupedToolbarWorkflows() {
  for (const width of [1024, 1366]) {
    const context = await browser.newContext({ viewport: { width, height: 768 }, acceptDownloads: true });
    try {
      await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      const page = await context.newPage(); await page.goto(appOrigin); await openDemo(page, 'en');
      for (const mode of ['organize', 'sign']) {
        if (mode === 'sign') await page.locator('header').getByRole('button', { name: 'Sign', exact: true }).click();
        const toolbar = page.locator('.grouped-toolbar:visible');
        const buttons = toolbar.locator(':scope > .toolbar-menu-wrap > button');
        const first = buttons.first(); await first.focus(); await page.keyboard.press('ArrowRight');
        assert.equal(await buttons.nth(1).evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown');
        assert.equal(await toolbar.getByRole('menuitem').first().evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('ArrowDown'); assert.equal(await toolbar.getByRole('menuitem').nth(1).evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('ArrowUp'); assert.equal(await toolbar.getByRole('menuitem').first().evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('End'); assert.equal(await toolbar.getByRole('menuitem').last().evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('a'); assert.equal(await toolbar.getByRole('menuitem').first().evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('Escape'); assert.equal(await first.evaluate(el => el === document.activeElement), true);
        // Reopen immediately: the previous typeahead prefix must not leak into this session.
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('End'); await page.keyboard.press('a');
        assert.equal(await toolbar.getByRole('menuitem').first().evaluate(el => el === document.activeElement), true, 'Typeahead resets between menu sessions');
        await page.keyboard.press('Escape');
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('d');
        await buttons.nth(1).click(); await page.keyboard.press('d');
        assert.equal(await toolbar.getByRole('menuitem', { name: 'Duplicate', exact: true }).evaluate(el => el === document.activeElement), true, 'Typeahead resets when switching menus');
        await page.keyboard.press('Escape');
        if (mode === 'organize') {
          const all = page.locator('.sel-info button').filter({ hasText: 'All' });
          assert((await all.getAttribute('title')).includes('Ctrl+A'));
          await all.click();
        }
        await first.focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Shift+Tab');
        assert.equal(await first.evaluate(el => el === document.activeElement), true, 'Shift+Tab returns to the group button');
        assert.equal(await first.getAttribute('aria-expanded'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await first.getAttribute('aria-expanded'), 'false');
        assert.equal(await first.evaluate(el => el === document.activeElement), true, 'Escape retains focus on the group button');
        if (mode === 'organize') assert.equal(await page.locator('.sel-info button').filter({ hasText: 'Clear' }).isVisible(), true, 'Menu Escape must not clear page selection');
        // Drive the ResizeObserver with the real toolbar container, then restore it.
        await toolbar.evaluate(el => { el.style.flex = 'none'; el.style.width = '2000px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length === 6 && !el.querySelector(':scope > .toolbar-menu-wrap > button[data-overflow]'); });
        const wideLabels = await buttons.allTextContents();
        await first.focus();
        await toolbar.evaluate(el => { el.style.width = '360px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length < 6; });
        assert.equal(await first.evaluate(el => el === document.activeElement), true, 'A surviving group retains focus when the toolbar shrinks');
        await toolbar.evaluate(el => { el.style.width = '2000px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length === 6 && !el.querySelector(':scope > .toolbar-menu-wrap > button[data-overflow]'); });
        await buttons.last().focus();
        await toolbar.evaluate(el => { el.style.width = '360px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length < 6; });
        const narrowLabels = await buttons.allTextContents();
        assert(narrowLabels.at(-1).includes('More'), `${mode}: overflow button missing`);
        assert.equal(await buttons.last().evaluate(el => el === document.activeElement), true, 'Collapsed group focus moves to More');
        assert.deepEqual(narrowLabels.slice(0, -1), wideLabels.slice(0, narrowLabels.length - 1), 'Lower priority groups must collapse first');
        await buttons.last().click();
        assert(await toolbar.getByRole('menuitem', { name: 'Document properties', exact: true }).isVisible());
        await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
        await toolbar.evaluate(el => { el.style.width = '2000px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length === 6 && !el.querySelector(':scope > .toolbar-menu-wrap > button[data-overflow]'); });
        assert.equal(await buttons.nth(narrowLabels.length - 1).evaluate(el => el === document.activeElement), true, 'Overflow menu focus moves to the first restored group');
        assert.equal(await toolbar.getByRole('menu').count(), 0, 'Resizing dismisses the menu');
        assert.deepEqual(await buttons.allTextContents(), wideLabels, 'Groups must return after widening');
        await buttons.last().click();
        await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
        await toolbar.evaluate(el => { el.style.width = '360px'; });
        await page.waitForFunction(() => { const el = [...document.querySelectorAll('.grouped-toolbar')].find(x => x.getClientRects().length); return el && el.querySelectorAll(':scope > .toolbar-menu-wrap').length < 6; });
        assert.equal(await buttons.last().evaluate(el => el === document.activeElement), true, 'Collapsed menu focus moves to More');
        await toolbar.evaluate(el => { el.style.removeProperty('width'); el.style.removeProperty('flex'); });
        await page.waitForTimeout(100);
        const names = [];
        for (let i = 0; i < await buttons.count(); i++) { await buttons.nth(i).click(); names.push(...await toolbar.getByRole('menuitem').evaluateAll(items => items.map(item => item.getAttribute('aria-label')))); await page.keyboard.press('Escape'); }
        if (mode === 'organize') {
          assert((await page.locator('.sel-info button').filter({ hasText: 'Clear' }).getAttribute('title')).includes('Esc'));
        }
        await buttons.nth(1).click();
        const deleteTitle = await toolbar.getByRole('menuitem', { name: 'Delete', exact: true }).getAttribute('title');
        assert.equal(deleteTitle.includes('(Delete)'), mode === 'organize');
        await page.keyboard.press('Escape');
        // Launch a dialog entirely by keyboard and verify its persistent opener.
        const pagesButton = buttons.nth(1);
        await pagesButton.focus(); await page.keyboard.press('ArrowDown');
        const crop = toolbar.getByRole('menuitem', { name: 'Crop', exact: true });
        await crop.focus(); await page.keyboard.press('Enter');
        await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape');
        assert.equal(await pagesButton.evaluate(el => el === document.activeElement), true, 'Dialog must restore focus to its toolbar button');
        for (const name of ['Add files', 'ID document copy', 'Rotate left', 'Rotate right', 'Duplicate', 'Delete', 'Blank page', 'Find duplicate pages', 'Remove blank pages', 'Reverse', 'Interleave', 'Crop', 'Fit to A4', 'Split / extract', 'Text', 'Sign', 'Numbering', 'Batch processing', 'Compress', 'Recognize text (OCR)', 'Images', 'Organize receipts and invoices', 'Rename PDFs', 'PDF to text', 'Extract embedded images', 'PDF to Excel', 'Redact', 'Export PDF', 'Settings and privacy', 'Document properties']) assert(names.includes(name), `${mode} ${width}: missing ${name}`);
      }
      // Activate every action in each view with four pages and a selected target.
      // Dialogs, file picker, editor tools and page mutations each have observable outcomes.
      const dialogActions = ['ID document copy', 'Find duplicate pages', 'Remove blank pages', 'Interleave', 'Crop', 'Split / extract', 'Numbering', 'Batch processing', 'Compress', 'Recognize text (OCR)', 'Images', 'Organize receipts and invoices', 'Rename PDFs', 'PDF to text', 'Extract embedded images', 'PDF to Excel', 'Export PDF', 'Settings and privacy', 'Document properties'];
      const mutations = ['Rotate left', 'Rotate right', 'Duplicate', 'Delete', 'Blank page', 'Reverse', 'Fit to A4'];
      for (const mode of ['organize', 'sign']) {
        for (const name of ['Add files', ...dialogActions, 'Text', 'Sign', 'Redact', ...mutations]) {
          await page.locator('header').getByRole('button', { name: mode === 'organize' ? 'Organize' : 'Sign', exact: true }).click();
          if (mode === 'organize') await cards(page).first().click();
          else { await page.locator('.epage').first().waitFor(); await page.locator('.page-rail:visible .rail-item').first().click(); }
          const beforeIds = mode === 'organize' ? await cards(page).evaluateAll(els => els.map(el => el.getAttribute('data-id') || el.outerHTML)) : await page.locator('.epage').evaluateAll(els => els.map(el => el.id));
          const item = await findDesktopAction(page, name);
          assert(await item.isVisible(), `${mode} ${width}: ${name} must be visible`);
          assert.notEqual(await item.getAttribute('aria-disabled'), 'true', `${mode} ${width}: ${name} must be enabled`);
          if (name === 'Add files') {
            const chooser = page.waitForEvent('filechooser'); await item.click(); await chooser;
          } else if (dialogActions.includes(name)) {
            await item.click(); await page.locator('dialog[open]').last().waitFor();
            await page.keyboard.press('Escape'); await page.locator('dialog[open]').waitFor({ state: 'hidden' });
          } else if (['Text', 'Sign', 'Redact'].includes(name)) {
            await item.click(); await page.locator('.epage .overlay').first().waitFor();
            assert(await page.locator('header [data-tour=sign-tab]').evaluate(el => el.classList.contains('on')), `${name} must open Sign`);
          } else {
            let beforePdf;
            if (name.startsWith('Rotate')) { await page.keyboard.press('Escape'); beforePdf = await exportPdf(page, 'en'); await (await findDesktopAction(page, name)).click(); }
            else await item.click();
            if (name.startsWith('Rotate')) {
              const afterPdf = await exportPdf(page, 'en');
              assert.notEqual(afterPdf.getPage(0).getRotation().angle, beforePdf.getPage(0).getRotation().angle, `${name} must rotate the target`);
            } else if (['Duplicate', 'Blank page', 'Delete'].includes(name)) {
              const pages = mode === 'organize' ? cards(page) : page.locator('.epage');
              await page.waitForFunction(([selector, count]) => document.querySelectorAll(selector).length === count, [mode === 'organize' ? '.grid .card[data-index]:not(.add-card)' : '.epage', beforeIds.length + (name === 'Delete' ? -1 : 1)]);
              assert.equal(await pages.count(), beforeIds.length + (name === 'Delete' ? -1 : 1));
            } else if (name === 'Reverse') {
              const afterIds = mode === 'organize' ? await cards(page).evaluateAll(els => els.map(el => el.getAttribute('data-id') || el.outerHTML)) : await page.locator('.epage').evaluateAll(els => els.map(el => el.id));
              assert.notDeepEqual(afterIds, beforeIds, 'Reverse must change page order');
            } else {
              const fit = await findDesktopAction(page, name);
              assert.equal(await fit.getAttribute('data-pressed'), 'true', 'Fit to A4 must toggle on');
              await page.keyboard.press('Escape');
            }
            await page.locator('header').getByRole('button', { name: /Undo/ }).click();
          }
        }
      }
      // A stale Organizer selection must never determine Sign page actions.
      await page.locator('header').getByRole('button', { name: 'Organize', exact: true }).click();
      await cards(page).first().click();
      await page.locator('header').getByRole('button', { name: 'Sign', exact: true }).click();
      await page.locator('.epage').nth(3).waitFor();
      const pageIds = await page.locator('.epage').evaluateAll(els => els.map(el => el.id));
      await page.locator('.page-rail:visible .rail-item').nth(2).click();
      await page.locator('.sign-page-target span[lang=en]:not([aria-hidden])', { hasText: 'Active page: 3' }).waitFor();
      const beforeRotation = (await exportPdf(page, 'en')).getPages().map(p => p.getRotation().angle);
      await desktopAction(page, 'Rotate right');
      const rotated = await exportPdf(page, 'en');
      const expectedRotation = [...beforeRotation];
      expectedRotation[2] = (expectedRotation[2] + 90) % 360;
      assert.deepEqual(rotated.getPages().map(p => p.getRotation().angle), expectedRotation, 'Sign rotation must affect only the visible page');
      await desktopAction(page, 'Delete');
      await page.waitForFunction(id => !document.getElementById(id), pageIds[2]);
      assert.deepEqual(await page.locator('.epage').evaluateAll(els => els.map(el => el.id)), [pageIds[0], pageIds[1], pageIds[3]], 'Sign deletion must remove the visible page');
      await exportPdf(page, 'en', 3);
    } finally { await context.close(); }
  }
  console.log('PASS grouped toolbar keyboard and action coverage');
}
async function focusedWorkflows() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage();
    await page.goto(appOrigin); await openDemo(page, 'en');
    const rotate = cards(page).first().getByRole('button', { name: 'Rotate right' });
    await rotate.focus(); await page.keyboard.press('Enter');
    const rotated = await exportPdf(page, 'en');
    assert.equal(rotated.getPage(0).getRotation().angle, 90, 'Keyboard activation must rotate the page');
    await page.locator('header').getByRole('button', { name: /Undo/ }).click();
    await desktopAction(page, 'Compress');
    let dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    const downloadButton = dialog.getByRole('button', { name: 'Download', exact: true });
    await downloadButton.waitFor({ timeout: 60000 });
    assert.match(await dialog.innerText(), /\d[\d.,]*\s*(?:B|KB|MB|GB)/);
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
    assert.equal((await PDFDocument.load(await readFile(await download.path()))).getPageCount(), 4);
    await page.keyboard.press('Escape');
    await desktopAction(page, 'Recognize text (OCR)');
    dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Recognize', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.locator('p[role=status]', { hasText: 'Processing cancelled.' }).waitFor();
    await page.keyboard.press('Escape');
    console.log('PASS compression result and OCR cancellation');
  } finally { await context.close(); }
}
async function controlRegression() {
  for (const [width, lang] of [[1366, 'pt'], [390, 'en']]) {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      await context.addInitScript(lang => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, lang);
      const page = await context.newPage();
      await page.goto(appOrigin);
      await page.locator('input[accept="application/pdf,.pdf,image/*,.heic,.heif,image/heic,image/heif"]').setInputFiles({ name: 'corrupt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
      const importError = page.getByRole('dialog', { name: lang === 'pt' ? 'Resultados da importação' : 'Import results' });
      await importError.waitFor();
      await importError.getByRole('button', { name: lang === 'pt' ? 'Fechar' : 'Close' }).click();
      await openDemo(page, lang);
      await cards(page).first().hover();
      await cards(page).first().getByRole('button', { name: labels[lang].rotate, exact: true }).click();
      const undo = width > 760 ? page.locator('[data-tour=undo] button').first() : page.locator('.organizer-phone-actions').getByRole('button', { name: 'Undo' });
      const redo = width > 760 ? page.locator('[data-tour=undo] button').nth(1) : page.locator('.organizer-phone-actions').getByRole('button', { name: 'Redo' });
      await undo.focus(); await page.keyboard.press('Enter');
      assert.equal(await cards(page).count(), 4);
      await redo.click(); assert.equal(await cards(page).count(), 4);
      if (width > 760) await page.locator('[data-tour=sign-tab]').click();
      else await page.locator('.mobile-workspace-nav > button').nth(2).click();
      const toggle = page.locator('.sheet-toggle');
      if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      await page.getByRole('button', { name: labels[lang].sample, exact: true }).click();
      if (width > 760) assert.equal(await page.locator('dialog[open]').count(), 0);
      else { await page.keyboard.press('Escape'); await toggle.click(); }
      await page.locator('.sig-list [role=radio]').first().waitFor({ state: 'visible' });
      if (width > 760) {
        const unnamed = await page.locator('button:visible').evaluateAll(buttons => buttons.filter(b => !b.getAttribute('aria-label') && !b.textContent.trim() && !b.closest('label')).map(b => b.outerHTML));
        assert.deepEqual(unnamed, [], 'Visible buttons need explicit names');
      }
    } finally { await context.close(); }
  }
  console.log('PASS control and import regressions');
}

async function heicWorkflow() {
  for (const [file, outcome] of [['h2a-1.heic', 'image'], ['h2a-ignore_1.heic', 'sequence'], ['h2a-ignore_2.heic', 'error'], ['libheif-example.heic', 'collection']]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    try {
      await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      const external = watchRequests(context, appOrigin), page = await context.newPage();
      const browserErrors = [], statuses = [];
      page.on('pageerror', error => browserErrors.push(error.message));
      await page.exposeFunction('__recordHeicStatus', text => statuses.push(text));
      await page.addInitScript(() => {
        const seen = new Set();
        new MutationObserver(() => {
          for (const el of document.querySelectorAll('[role=status], dialog[open]')) {
            const text = el.textContent?.trim();
            if (text && !seen.has(text)) { seen.add(text); void window.__recordHeicStatus(text); }
          }
        }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['open'] });
      });
      const cspViolations = [];
      await page.exposeFunction('__heicCspViolation', text => cspViolations.push(text));
      await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => void window.__heicCspViolation(e.violatedDirective)));
      const response = await page.goto(appOrigin);
      const csp = response.headers()['content-security-policy'] || '';
      assert.match(csp, /wasm-unsafe-eval/); assert.doesNotMatch(csp, /'unsafe-eval'/);
      const bytes = await readFile(resolve('e2e/fixtures/heic', file));
      await page.locator('input[type=file]').first().setInputFiles({ name: file, mimeType: 'image/heic', buffer: bytes });
      if (outcome === 'collection') {
        const dialog = page.getByRole('dialog', { name: 'HEIC collection' }); await dialog.waitFor();
        await dialog.getByRole('button', { name: 'Import all' }).click();
      }
      if (outcome === 'error') {
        await page.getByText('Could not decode this HEIC/HEIF. The format may not be supported.').waitFor();
        assert.equal(await cards(page).count(), 0);
      } else {
        try { await cards(page).first().waitFor({ timeout: 30000 }); } catch (error) {
          const status = await page.locator('[role=status], dialog[open]').allTextContents();
          throw new Error(`HEIC import failed for ${file}; visible status: ${JSON.stringify(status)}; status history: ${JSON.stringify(statuses)}; browser errors: ${JSON.stringify(browserErrors)}`, { cause: error });
        }
        assert.equal(await cards(page).count(), outcome === 'collection' ? 2 : 1);
        if (outcome === 'sequence') await page.getByText('This HEIC is an image sequence; only the still image was imported.').waitFor();
        if (outcome === 'image') {
          const pdf = await exportPdf(page, 'en', 1), size = pdf.getPage(0).getSize();
          assert.ok(size.width > size.height, 'Landscape HEIC must produce a landscape page');
          const dimensions = pdf.context.enumerateIndirectObjects().flatMap(([, object]) => {
            const dict = object.dict;
            if (!dict || dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') return [];
            const w = dict.lookup(PDFName.of('Width'), PDFNumber).asNumber();
            const h = dict.lookup(PDFName.of('Height'), PDFNumber).asNumber();
            return [[w, h]];
          });
          assert.ok(dimensions.some(([w, h]) => w === 1440 && h === 960), 'HEIC image dimensions and aspect must be preserved');
        }
      }
      assert.deepEqual(cspViolations, [], 'HEIC import violated the CSP');
      assert.deepEqual(external, [], 'HEIC import requested external resources');
    } finally { await context.close(); }
  }
  console.log('PASS HEIC import');
}

async function heicDevelopmentImport() {
  const port = await availablePort(), origin = `http://localhost:${port}`;
  const dev = command(['node', 'node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', String(port), '--strictPort'], { background: true });
  await ready(origin, dev);
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, origin), page = await context.newPage();
    const errors = [], consoleMessages = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { consoleMessages.push(message.text()); if (message.type() === 'error') errors.push(message.text()); });
    page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`));
    const response = await page.goto(origin);
    assert.ok(response?.ok(), `Development page returned ${response?.status()}`);
    try { await page.locator('input[type=file]').first().waitFor({ state: 'attached', timeout: 60000 }); }
    catch (error) { throw new Error(`Development app did not start: ${JSON.stringify(errors)}`, { cause: error }); }
    await page.locator('input[type=file]').first().setInputFiles({ name: 'h2a-1.heic', mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic/h2a-1.heic')) });
    await cards(page).first().waitFor({ timeout: 30000 });
    assert.equal(await cards(page).count(), 1);
    // Exercise the same malformed catalog that exposes PDF parser diagnostics.
    // Use a fresh page so the export reads the PDF rather than the HEIC image.
    const pdfPage = await context.newPage();
    pdfPage.on('console', message => consoleMessages.push(message.text()));
    await pdfPage.goto(origin);
    const source = await PDFDocument.create(); source.addPage([200, 300]);
    const raw = await source.save({ useObjectStreams: false });
    const secret = '123456789123456789123456789';
    const malformed = Buffer.from(new TextDecoder().decode(raw).replace('/Type /Catalog', `/Secret ${secret}\n/Type /Catalog`));
    await pdfPage.locator('input[type=file]').first().setInputFiles({ name: 'private.pdf', mimeType: 'application/pdf', buffer: malformed }, { timeout: 60000 });
    await cards(pdfPage).first().waitFor({ timeout: 30000 });
    await exportPdf(pdfPage, 'en', 1);
    assert.ok(!consoleMessages.some(message => message.includes(secret)), 'Development PDF diagnostics exposed document content');
    assert.deepEqual(external, [], 'Development HEIC import requested external resources');
  } finally { await context.close(); dev.kill('SIGTERM'); }
  console.log('PASS development HEIC import');
}


async function heicWorkerFailure() {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      localStorage.setItem('pdf-toolbox.lang', 'en');
      localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true }));
      const Original = window.Worker;
      window.Worker = class extends Original {
        constructor(url, options) {
          super(url, options);
          if (String(url).includes('heif-decoder.worker')) {
            window.__heifFailureIntercepted = true;
            this.postMessage = () => { queueMicrotask(() => { window.__heifFailureDelivered = true; this.dispatchEvent(new MessageEvent('messageerror')); }); };
            const terminate = this.terminate.bind(this);
            this.terminate = () => { window.__heifFailureTerminated = true; terminate(); };
          }
        }
      };
    });
    const page = await context.newPage(); await page.goto(appOrigin);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'failure.heic', mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic/h2a-1.heic')) });
    try { await page.getByRole('dialog', { name: 'Import results' }).getByText('Could not decode this HEIC/HEIF. The format may not be supported.').waitFor({ timeout: 10000 }); }
    catch (error) {
      const state = await page.evaluate(() => ({ intercepted: window.__heifFailureIntercepted, delivered: window.__heifFailureDelivered, terminated: window.__heifFailureTerminated, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.textContent), cards: document.querySelectorAll('.grid .card[data-index]:not(.add-card)').length }));
      throw new Error(`HEIF failure injection did not produce the expected error: ${JSON.stringify(state)}`, { cause: error });
    }
    assert.equal(await page.evaluate(() => window.__heifFailureIntercepted), true, 'HEIF worker failure must be injected');
    assert.equal(await page.evaluate(() => window.__heifFailureDelivered), true, 'HEIF worker failure must be delivered');
    assert.equal(await page.evaluate(() => window.__heifFailureTerminated), true, 'Failed HEIF worker must be terminated');
    assert.equal(await cards(page).count(), 0);
  } finally { await context.close(); }
  console.log('PASS HEIC worker failure');
}

async function heicErrorRecovery() {
  for (const [lang, width] of [['en', 1366], ['pt', 390]]) {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      await context.addInitScript(lang => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, lang);
      const external = watchRequests(context, appOrigin), page = await context.newPage();
      await page.goto(appOrigin);
      const input = page.locator('input[type=file]').first();
      const upload = async name => input.setInputFiles({ name, mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic', name)) });
      const title = lang === 'pt' ? 'Resultados da importação' : 'Import results';
      const message = lang === 'pt' ? 'Não foi possível descodificar este HEIC/HEIF. O formato pode não ser suportado.' : 'Could not decode this HEIC/HEIF. The format may not be supported.';
      const close = lang === 'pt' ? 'Fechar' : 'Close';
      const error = page.getByRole('dialog', { name: title });
      await upload('h2a-ignore_2.heic'); await error.getByText(message).waitFor();
      await error.getByRole('button', { name: close }).click();
      await upload('h2a-1.heic'); await cards(page).first().waitFor({ timeout: 30000 });
      await upload('h2a-ignore_2.heic'); await error.getByText(message).waitFor();
      await delay(3100); assert.equal(await error.isVisible(), true); assert.equal(await cards(page).count(), 1);
      await error.getByRole('button', { name: close }).click();
      await upload('h2a-2.heic'); await cards(page).nth(1).waitFor({ timeout: 30000 });
      assert.equal(await page.getByRole('dialog', { name: lang === 'pt' ? 'Coleção HEIC' : 'HEIC collection' }).count(), 0);
      assert.deepEqual(external, []);
    } finally { await context.close(); }
  }
  console.log('PASS HEIC error recovery and thumbnail classification');
}

async function heicPrimaryChoice() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage();
    await page.goto(appOrigin);
    const name = 'libheif-example.heic';
    await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic', name)) });
    const dialog = page.getByRole('dialog', { name: 'HEIC collection' }); await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Only the primary' }).click();
    await cards(page).first().waitFor({ timeout: 30000 }); assert.equal(await cards(page).count(), 1);
    assert.deepEqual(external, []);
  } finally { await context.close(); }
}

async function heicCollectionCancelAndLicense() {
  for (const lang of ['pt', 'en']) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    try {
      await context.addInitScript(lang => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, lang);
      const page = await context.newPage(); await page.goto(appOrigin);
      await openHelp(page, lang);
      await page.getByRole('menuitem', { name: lang === 'pt' ? 'Licenças de terceiros' : 'Third-party licenses' }).click();
      const notice = page.getByRole('dialog', { name: lang === 'pt' ? 'Licenças de terceiros' : 'Third-party licenses' });
      await notice.getByText(/libheif-js 1\.23\.5.*LGPL/).waitFor();
      const link = notice.getByRole('link', { name: lang === 'pt' ? 'Ler o texto da licença' : 'Read the license text' });
      const response = await page.request.get(new URL(await link.getAttribute('href'), appOrigin).toString());
      assert.match(await response.text(), /GNU LESSER GENERAL PUBLIC LICENSE/);
      await page.keyboard.press('Escape');
      const name = 'libheif-example.heic';
      await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic', name)) });
      const dialog = page.getByRole('dialog', { name: lang === 'pt' ? 'Coleção HEIC' : 'HEIC collection' });
      await dialog.waitFor(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
      assert.equal(await cards(page).count(), 0, 'Cancelling a collection must import nothing');
    } finally { await context.close(); }
  }
}

async function heicSiteResources() {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(), failures = [];
    page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
    page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
    await page.goto(`${siteOrigin}/heic-para-pdf/`); await page.waitForLoadState('networkidle');
    assert.deepEqual(failures, [], 'HEIC site page should not load missing resources');
  } finally { await context.close(); }
}

async function heicOtherWorkflows() {
  for (const kind of ['merge', 'batch', 'receipts']) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
    try {
      await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      const external = watchRequests(context, appOrigin), page = await context.newPage();
      const names = { merge: 'Merge PDF', batch: 'Batch processing', receipts: 'Organize receipts and invoices' };
      await page.goto(appOrigin);
      await page.locator('.catalog-card').filter({ has: page.getByText(names[kind], { exact: true }) }).first().click();
      const dialog = page.locator('dialog[open]').first();
      const files = await Promise.all(['libheif-example.heic', 'h2a-ignore_1.heic'].map(async name => ({ name, mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic', name)) })));
      await dialog.locator('input[type=file]').first().setInputFiles(files);
      await dialog.getByRole('button', { name: kind === 'receipts' ? 'Analyze' : 'Process', exact: true }).click();
      const choice = page.getByRole('dialog', { name: 'HEIC collection' }); await choice.waitFor();
      await choice.getByRole('button', { name: 'Import all' }).click();
      if (kind === 'receipts') {
        await page.getByRole('button', { name: 'Add scan', exact: true }).click({ timeout: 30000 });
        await page.getByRole('button', { name: 'Use result', exact: true }).click({ timeout: 30000 });
      }
      if (kind === 'receipts') await page.getByRole('button', { name: 'Add original' }).click({ timeout: 30000 });
      await page.getByText(/only the still image was imported/).first().waitFor({ timeout: 30000 });
      if (kind === 'merge') await page.getByText('combined.pdf', { exact: false }).first().waitFor({ timeout: 30000 });
      else if (kind === 'batch') await page.getByText(/libheif-example.heic:/).first().waitFor({ timeout: 30000 });
      if (kind === 'receipts') {
        await dialog.getByRole('button', { name: 'Download merged PDF' }).click({ timeout: 60000 });
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download', exact: true }).click()]);
        assert.equal((await PDFDocument.load(await readFile(await download.path()))).getPageCount(), 3);
      }
      assert.deepEqual(external, [], `${kind} requested external resources`);
    } finally { await context.close(); }
  }
}

// Decode the actual first frame after removing still metadata.
async function heicFirstFrameFallback() {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage(); await page.goto(appOrigin);
    const bytes = Buffer.from(await readFile(resolve('e2e/fixtures/heic/h2a-ignore_1.heic')));
    const meta = bytes.indexOf(Buffer.from('meta')); assert.ok(meta > 0); bytes.write('free', meta);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'sequence.heic', mimeType: 'image/heic', buffer: bytes });
    await page.getByText('This HEIC is an image sequence; only the first frame was imported.').waitFor();
    assert.equal(await cards(page).count(), 1); assert.deepEqual(external, []);
  } finally { await context.close(); }
}
async function heicMixedImport() {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage(); await page.goto(appOrigin);
    const files = await Promise.all(['h2a-ignore_2.heic', 'h2a-ignore_1.heic'].map(async name => ({ name, mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic', name)) })));
    await page.locator('input[type=file]').first().setInputFiles(files);
    const dialog = page.getByRole('dialog', { name: 'Import results' }); await dialog.waitFor();
    await dialog.getByText(/h2a-ignore_2.heic/).waitFor();
    await dialog.getByText(/Could not decode this HEIC/).waitFor();
    await dialog.getByText(/h2a-ignore_1.heic/).waitFor();
    await dialog.getByText(/only the still image was imported/).waitFor();
    assert.equal(await cards(page).count(), 1); assert.deepEqual(external, []);
  } finally { await context.close(); }
}
async function heicReceiptCancellation() {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true }));
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        constructor(url, options) { super(url, options); if (String(url).includes('heif-decoder.worker')) { window.__heifWorkerStarted = true; this.postMessage = () => {}; } }
        terminate() { window.__heifWorkerTerminated = true; return super.terminate(); }
      };
    });
    const external = watchRequests(context, appOrigin), page = await context.newPage(); await page.goto(appOrigin);
    await page.locator('.catalog-card').filter({ has: page.getByText('Organize receipts and invoices', { exact: true }) }).click();
    const dialog = page.locator('dialog[open]').first();
    await dialog.locator('input[type=file]').setInputFiles({ name: 'receipt.heic', mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic/h2a-1.heic')) });
    await dialog.getByRole('button', { name: 'Analyze', exact: true }).click();
    await page.waitForFunction(() => window.__heifWorkerStarted);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForFunction(() => window.__heifWorkerTerminated); assert.deepEqual(external, []);
  } finally { await context.close(); }
}

async function matrix() {
  const cases = [];
  for (const [width, height] of [[320,640], [375,812], [390,844], [761,1024], [768,1024], [1024,768], [1366,768], [1440,900], [1920,1080]]) for (const lang of ['pt', 'en']) for (const theme of ['light', 'dark', 'system']) {
    cases.push({ width, height, lang, theme });
  }
  const workers = Number(process.env.E2E_MATRIX_WORKERS || 1);
  assert.ok(Number.isInteger(workers) && workers >= 1 && workers <= 8);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cases.length) await matrixCase(cases.shift());
  }));
}
async function matrixCase({ width, height, lang, theme }) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme === 'system' ? 'dark' : theme, acceptDownloads: true });
    try {
      await context.addInitScript(({ lang, theme }) => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.theme', theme); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, { lang, theme });
      const external = watchRequests(context, appOrigin); const page = await context.newPage();
      await page.goto(appOrigin); await openDemo(page, lang); await noOverflow(page);
      const cardFits = await cards(page).first().evaluate(card => {
        const bottom = card.getBoundingClientRect().bottom;
        return [...card.querySelectorAll('.thumb-box, .card-actions, .card-foot')].every(el => el.getBoundingClientRect().bottom <= bottom + 1);
      });
      assert.ok(cardFits, 'Organizer card content overflows its virtual row');
      await cards(page).first().click();
      await cards(page).first().hover();
      await cards(page).first().getByRole('button', { name: labels[lang].rotate, exact: true }).click();
      assert.equal((await exportPdf(page, lang)).getPage(0).getRotation().angle, 90, 'Rotation edit failed');
      assert.equal(await cards(page).first().locator('.card-select').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('[data-tour=undo] button').first().isEnabled(), true);
      const before = await geometry(page);
      const other = lang === 'pt' ? 'en' : 'pt';
      await preferences(page, lang, other, null);
      assert.equal((await exportPdf(page, other)).getPage(0).getRotation().angle, 90, 'Language switch lost rotation');
      await preferences(page, other, other, theme === 'light' ? 'dark' : 'light');
      assert.equal((await exportPdf(page, other)).getPage(0).getRotation().angle, 90, 'Theme switch lost rotation');
      assert.equal(await cards(page).count(), 4, 'Document lost after preference changes');
      assert.equal(await cards(page).first().locator('.card-select').getAttribute('aria-pressed'), 'true', 'Selection lost after preference changes');
      assert.equal(await page.locator('[data-tour=undo] button').first().isEnabled(), true, 'Undo history lost after preference changes');
      compareGeometry(before, await geometry(page)); await noOverflow(page);
      await page.keyboard.press('Control+z');
      assert.equal((await exportPdf(page, other)).getPage(0).getRotation().angle, 0, 'Undo lost rotation');
      await page.keyboard.press('Control+Shift+z');
      assert.equal((await exportPdf(page, other)).getPage(0).getRotation().angle, 90, 'Redo lost rotation');
      await visual(page, `${width}x${height}-${lang}-${theme}-organizer.png`);
      await enterSign(page, other); await noOverflow(page);
      const initialZoom = Number.parseInt((await editorState(page)).zoom, 10);
      await page.locator('.zoom-bar').getByRole('button', { name: other === 'pt' ? 'Diminuir' : 'Zoom out', exact: true }).click();
      const zoomedState = await editorState(page);
      const controlsFit = await page.locator('.zoom-bar').evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth && [...el.querySelectorAll('button')].every(button => { const r = button.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
      });
      assert.ok(controlsFit, 'Zoom controls are clipped');
      assert.ok(Math.abs(Number.parseInt(zoomedState.zoom, 10) - Math.max(30, Math.round(initialZoom / 1.2))) <= 1, 'Zoom out did not apply the expected scale');
      // The visual references capture the fitted view. Exercise zoom out above,
      // then return to that view before checking state and comparing screenshots.
      await page.locator('.zoom-bar').getByRole('button', { name: other === 'pt' ? 'Ajustar' : 'Fit', exact: true }).click();
      const state = await editorState(page);
      if (width === 320 && height === 640) assert.equal(state.zoom, '35%', 'Mobile editor zoom changed');
      assert.equal(state.placements.length, 1); assert.ok(state.active); assert.ok(state.zoom); assert.ok(state.tool >= 0);
      const signGeometry = await geometry(page);
      await preferences(page, other, lang, null);
      compareGeometry(signGeometry, await geometry(page));
      assert.deepEqual(await editorState(page), state, 'Language switch changed editor state'); await noOverflow(page);
      await preferences(page, lang, lang, theme);
      assert.deepEqual(await editorState(page), state, 'Theme switch changed editor state'); await noOverflow(page);
      await page.keyboard.press('Control+z');
      assert.equal((await editorState(page)).placements.length, 0, 'Undo lost signature history');
      await page.keyboard.press('Control+Shift+z');
      assert.deepEqual(await editorState(page), state, 'Redo did not restore signature');
      await visual(page, `${width}x${height}-${lang}-${theme}-editor.png`);
      await page.locator('header [data-tour=export]').click();
      await page.locator('dialog[open]').waitFor(); await noOverflow(page);
      await visual(page, `${width}x${height}-${lang}-${theme}-export.png`);
      await page.keyboard.press('Escape');
      assert.deepEqual(external, [], 'App requested external resources');
      console.log(`PASS matrix ${width}x${height} ${lang} ${theme}`);
    } finally { await context.close(); }
    const siteContext = await browser.newContext({ viewport: { width, height }, colorScheme: theme === 'system' ? 'dark' : theme });
    const siteRequests = watchRequests(siteContext, siteOrigin);
    try {
      await siteContext.addInitScript(theme => localStorage.setItem('pdf-toolbox.theme', theme), theme);
      const site = await siteContext.newPage();
      await site.goto(`${siteOrigin}${lang === 'en' ? '/en/' : '/'}`); await noOverflow(site);
      for (const id of ['hero', 'search', 'popular', 'tools', 'how', 'privacy', 'faq']) assert.equal(await site.locator(`#${id}`).count(), 1, `Missing homepage section ${id}`);
      const knownTools = ['translate', 'heic', 'organize', 'batch', 'merge', 'sign', 'redact', 'split', 'compress', 'images', 'ocr', 'crop', 'rename', 'text', 'tables', 'embeddedImages', 'receipts', 'personalData', 'idcopy', 'decorations', 'properties', 'compare', 'export'];
      for (const href of await site.locator('#tools [data-tool-id]').evaluateAll(links => links.map(link => link.href))) { const url = new URL(href); assert.equal(url.origin, appOrigin); assert.ok(knownTools.includes(url.searchParams.get('tool')), `Unknown tool route: ${url.href}`); }
      if (width > 640) {
        const nav = site.locator('.desktop-nav nav');
        assert.equal(await nav.locator('a:visible').count(), 3, 'Desktop navigation links are not visible');
        assert.equal(await nav.locator('select:visible').count(), 1, 'Desktop theme control is not visible');
        await nav.locator('a[href$="#tools"]').click();
        assert.equal(new URL(site.url()).hash, '#tools');
        const select = nav.locator('select');
        for (const selected of ['light', 'dark']) {
          await select.selectOption(selected);
          assert.equal(await site.locator('html').getAttribute('data-theme'), selected);
          const contrast = await site.locator('#tools [data-tool-id]').first().evaluate(el => {
            const rgb = value => value.match(/\d+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
            const luminance = value => { const [r, g, b] = rgb(value); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
            const fg = luminance(getComputedStyle(el).color), bg = luminance(getComputedStyle(el.closest('.tool-card')).backgroundColor);
            return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
          });
          assert.ok(contrast >= 4.5, `Category link contrast in ${selected}: ${contrast}`);
        }
        await select.selectOption(theme);
      }
      await site.locator('#tool-search').fill(lang === 'en' ? 'sign' : 'assinar');
      assert.ok(await site.locator('.tool-card:visible').count() > 0, 'Discovery search found no tools');
      await noOverflow(site); await site.locator('#tool-search').fill('');
      const batchCard = site.locator('#tools .tool-card').filter({ has: site.locator('[data-tool-id="batch"]') });
      assert.equal(await batchCard.count(), 1, 'Batch tool card is missing');
      assert.ok(await batchCard.isVisible(), 'Batch tool card is not visible');
      const heicCard = site.locator('#tools .tool-card').filter({ has: site.locator('[data-tool-id="heic"]') });
      assert.equal(await heicCard.count(), 1, 'HEIC tool card is missing');
      assert.ok(await heicCard.isVisible(), 'HEIC tool card is not visible');
      assert.equal(new URL(await heicCard.locator('a').getAttribute('href'), siteOrigin).searchParams.get('tool'), 'heic');
      const translateCard = site.locator('#tools .tool-card').filter({ has: site.locator('[data-tool-id="translate"]') });
      assert.equal(await translateCard.count(), 1, 'Translation tool card is missing');
      assert.ok(await translateCard.isVisible(), 'Translation tool card is not visible');
      assert.equal(new URL(await translateCard.locator('a').getAttribute('href'), siteOrigin).searchParams.get('tool'), 'translate');
      await noOverflow(site);
      await visual(site, `${width}x${height}-${lang}-${theme}-homepage.png`, { fullPage: true });
      await site.goto(`${siteOrigin}${lang === 'en' ? '/en/organize-pdf/' : '/organizar-pdf/'}`); await noOverflow(site);
      assert.equal(new URL(await site.locator('main .app-cta').first().getAttribute('href')).origin, appOrigin);
      await visual(site, `${width}x${height}-${lang}-${theme}-tool.png`);
      await site.goto(`${siteOrigin}${lang === 'en' ? '/en/batch-pdf/' : '/processar-pdf-em-lote/'}`); await noOverflow(site);
      const batchCta = new URL(await site.locator('main .app-cta').getAttribute('href'));
      assert.equal(batchCta.origin, appOrigin);
      assert.equal(batchCta.searchParams.get('tool'), 'batch');
      assert.equal(batchCta.searchParams.get('lang'), lang);
      assert.equal(await site.locator(`link[rel="alternate"][hreflang="${lang === 'en' ? 'pt' : 'en'}"]`).count(), 1);
      assert.deepEqual(siteRequests, [], 'Ads-disabled site requested third-party resources');
    } finally { await siteContext.close(); }
}
async function workflows() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin); const page = await context.newPage();
    await page.goto(appOrigin); await openDemo(page, 'en');
    await cards(page).evaluateAll(els => els.forEach((el, i) => el.setAttribute('data-e2e-original', String(i))));
    const order = () => cards(page).evaluateAll(els => els.map(el => el.getAttribute('data-e2e-original')));
    await cards(page).first().dragTo(cards(page).nth(2), { targetPosition: { x: 5, y: 20 } });
    assert.notDeepEqual(await order(), ['0','1','2','3'], 'Reorder did not change page order');
    const moved = await order();
    await cards(page).first().hover();
    await cards(page).first().getByRole('button', { name: labels.en.rotate, exact: true }).click();
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    assert.deepEqual(await order(), ['0','1','2','3'], 'Undo did not restore page order');
    await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await order(), moved, 'Redo did not restore page order');
    const pdf = await exportPdf(page, 'en');
    assert.equal(pdf.getPage(0).getRotation().angle, 90, 'Rotation was not exported');
    await page.locator('[data-tour=sign-tab]').click();
    await page.getByRole('button', { name: labels.en.sample, exact: true }).click();
    await page.locator('.epage .overlay.can-place').first().click({ position: { x: 100, y: 100 } });
    await page.locator('.placement').first().waitFor();
    const signedPdf = await exportPdf(page, 'en');
    assert.ok((await signedPdf.save()).length > (await pdf.save()).length, 'Signature was not included in export');
    assert.deepEqual(external, [], 'App requested external resources during workflows');
    console.log('PASS reorder, rotation, undo/redo, signature and exports');
  } finally { await context.close(); }
}
async function batchWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => localStorage.setItem('pdf-toolbox.lang', 'en'));
    const external = watchRequests(context, appOrigin), page = await context.newPage();
    await page.goto(`${appOrigin}?tool=batch`);
    await page.getByRole('button', { name: 'Batch processing', exact: true }).first().click();
    const dialog = page.locator('dialog[open]');
    const pdf = await PDFDocument.create(); pdf.addPage([300, 400]);
    const buffer = Buffer.from(await pdf.save());
    const files = ['first.pdf', 'second.pdf'].map(name => ({ name, mimeType: 'application/pdf', buffer }));
    // Recipes remain available after closing the dialog without storage opt-in.
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    await dialog.getByRole('button', { name: 'Duplicate' }).click();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Batch processing', exact: true }).first().click();
    await dialog.getByRole('combobox', { name: 'Recipe' }).selectOption({ label: 'Compress for email (copy)' });
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    const editor = dialog.getByRole('textbox', { name: 'Recipe JSON' });
    assert.equal(await editor.count(), 1, 'Recipe editor retains its accessible label');
    assert.ok(await dialog.locator('.modal-footer button').count() > 0, 'Dialog footer retains native buttons');
    await editor.fill(JSON.stringify({ version: 1, name: 'x'.repeat(120), operations: [{ id: 'compress', params: { level: 'balanced' } }] }));
    await dialog.getByRole('button', { name: 'Save recipe' }).click();
    await dialog.getByRole('button', { name: 'Duplicate' }).click();
    const copy = JSON.parse(await editor.inputValue());
    assert.equal(copy.name.length, 120);
    assert.ok(copy.name.endsWith(' (copy)'));
    await dialog.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'recipe.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)) });
    await page.waitForFunction(() => document.querySelectorAll('dialog[open] option').length >= 6);
    const numbers = { id: 'pageNumbers', params: { startAt: 3 } }, split = { id: 'split', params: { pagesPerFile: 1 } };
    for (const operations of [[numbers, split], [split, numbers]]) {
      await editor.fill(JSON.stringify({ version: 1, name: 'Number and split', operations }));
      await dialog.getByRole('button', { name: 'Save recipe' }).click();
      assert.equal(await dialog.getByRole('alert').count(), 0, 'Numbering and splitting should be accepted in either order');
    }
    await editor.fill(JSON.stringify({ version: 1, name: 'Invalid order', operations: [
      { id: 'split', params: { pagesPerFile: 2 } }, { id: 'split', params: { pagesPerFile: 3 } }
    ] }));
    await dialog.getByRole('button', { name: 'Save recipe' }).click();
    await dialog.getByRole('alert').getByText(/unsupported operation order/).waitFor();
    await editor.fill(JSON.stringify({ version: 1, name: 'Watermark review', operations: [
      { id: 'watermark', params: { text: 'COPY', opacity: 0.01 } }, { id: 'removeBlank', params: { threshold: 0.002 } }
    ] }));
    await dialog.getByRole('button', { name: 'Save recipe' }).click();
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    await dialog.locator('input[type=file]').setInputFiles(files.slice(0, 1));
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByRole('button', { name: 'Download all as ZIP' }).waitFor({ timeout: 60000 });
    assert.equal(await dialog.getByText('Review potentially blank pages before removing them.').count(), 0);
    await dialog.getByRole('combobox', { name: 'Recipe' }).selectOption({ label: 'Compress for email' });
    await dialog.locator('input[type=file]').setInputFiles(Array.from({ length: 30 }, (_, i) => ({ ...files[0], name: `cancel-${i}.pdf` })));
    let downloads = 0; page.on('download', () => downloads++);
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    assert.ok(await dialog.getByRole('button', { name: 'Save recipe' }).isDisabled());
    assert.ok(await dialog.getByRole('button', { name: 'Duplicate' }).isDisabled());
    await page.waitForFunction(() => {
      const progress = document.querySelector('dialog[open] progress[aria-label="Overall progress"]');
      return progress && Number(progress.value) >= 1;
    }, null, { timeout: 60000 });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByText('Cancelled. No results available.').waitFor();
    assert.equal(downloads, 0); assert.equal(await dialog.getByRole('button', { name: 'Download all as ZIP' }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Download', exact: true }).count(), 0);
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    await dialog.locator('input[type=file]').setInputFiles(files);
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    const button = dialog.getByRole('button', { name: 'Download all as ZIP' }); await button.waitFor({ timeout: 60000 });
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const entries = unzipSync(new Uint8Array(await readFile(await download.path())));
    assert.equal(Object.keys(entries).length, 2);
    for (const bytes of Object.values(entries)) assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
    await dialog.getByRole('button', { name: 'Process another' }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Download all as ZIP' }).count(), 0);
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByRole('button', { name: 'Download all as ZIP' }).waitFor({ timeout: 60000 });
    // Saving a modified recipe invalidates all downloads from the previous run.
    await dialog.getByRole('button', { name: 'Manage recipes' }).click();
    await dialog.locator('textarea').fill(JSON.stringify({ version: 1, name: 'Protected batch', operations: [{ id: 'compress', params: { level: 'balanced' } }, { id: 'protect', params: {} }] }));
    await dialog.getByRole('button', { name: 'Save recipe' }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Download all as ZIP' }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Download', exact: true }).count(), 0);
    assert.ok(await dialog.getByRole('button', { name: 'Process', exact: true }).isDisabled());
    await dialog.getByLabel('Password to protect PDFs').fill('secret');
    assert.ok(await dialog.getByRole('button', { name: 'Process', exact: true }).isEnabled());
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('.header-compact summary').click();
    await page.locator('.header-compact-menu').getByRole('button', { name: 'Settings and privacy', exact: true }).click();
    const settings = page.locator('dialog[open]');
    await settings.getByLabel('Save in this browser').check();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('pdf-toolbox.recipes.v1') || '[]').some(r => r.name === 'Watermark review'));
    const other = await context.newPage();
    await other.goto(appOrigin);
    await other.waitForFunction(() => JSON.parse(localStorage.getItem('pdf-toolbox.recipes.v1') || '[]').some(r => r.name === 'Watermark review'));
    await settings.getByLabel('Keep language and theme').check();
    await settings.getByRole('button', { name: 'Delete everything stored in this browser' }).click();
    await settings.locator('button.danger').click();
    await settings.getByLabel('Save in this browser').check();
    await page.waitForFunction(() => localStorage.getItem('pdf-toolbox.recipes.v1') === '[]');
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    await other.locator('.catalog-card').filter({ has: other.getByText('Batch processing', { exact: true }) }).click();
    assert.equal(await other.locator('dialog[open]').getByRole('combobox', { name: 'Recipe' }).locator('option').count(), 3, 'Another tab retained cleared recipes');
    await other.reload();
    await other.locator('.catalog-card').filter({ has: other.getByText('Batch processing', { exact: true }) }).click();
    assert.equal(await other.locator('dialog[open]').getByRole('combobox', { name: 'Recipe' }).locator('option').count(), 3, 'Another tab restored cleared recipes');
    await other.close();
    await page.getByRole('button', { name: 'Batch processing', exact: true }).first().click();
    assert.equal(await dialog.getByRole('combobox', { name: 'Recipe' }).locator('option').count(), 3, 'Cleared recipes remain in the session');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Batch processing', exact: true }).first().click();
    assert.equal(await dialog.getByRole('combobox', { name: 'Recipe' }).locator('option').count(), 3, 'Cleared recipes were persisted again');
    assert.deepEqual(external, []); console.log('PASS batch cancellation and ZIP');
  } finally { await context.close(); }
}
async function mergeWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage();
    await page.goto(`${appOrigin}?tool=merge`);
    await page.getByRole('button', { name: 'Merge PDF', exact: true }).first().click();
    const dialog = page.locator('dialog[open]');
    assert.equal(await dialog.locator('.workflow-steps li[aria-current=step]').textContent(), 'Select');
    const makeFile = async (name, width) => { const pdf = await PDFDocument.create(); pdf.addPage([width, 400]); return { name, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }; };
    const first = await makeFile('first.pdf', 301), second = await makeFile('second.pdf', 302);
    // A drop belongs to the merge selector, not the workspace behind the dialog.
    await dialog.evaluate((element, files) => {
      const transfer = new DataTransfer();
      for (const file of files) transfer.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: 'application/pdf' }));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, [first, second].map(file => ({ name: file.name, bytes: [...file.buffer] })));
    await dialog.locator('li').filter({ hasText: 'first.pdf' }).waitFor();
    await dialog.locator('li').filter({ hasText: 'second.pdf' }).waitFor();
    assert.equal(await page.locator('.grid .card').count(), 0, 'Drop imported into the workspace');
    assert.equal(await dialog.locator('.workflow-steps li[aria-current=step]').textContent(), 'Configure');
    await dialog.locator('input[type=file]').setInputFiles(Array.from({ length: 30 }, (_, i) => ({ ...first, name: `part-${i}.pdf` })));
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByText('Processing cancelled.', { exact: true }).first().waitFor();
    assert.equal(await dialog.locator('input[type=file]').isEnabled(), true, 'Merge selector must unlock after cancellation');
    assert.equal(await dialog.locator('.workflow-steps li[aria-current=step]').textContent(), 'Configure');
    await dialog.locator('input[type=file]').setInputFiles([first, second]);
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByText(/combined\.pdf/).waitFor({ timeout: 30000 });
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()]);
    assert.equal(download.suggestedFilename(), 'combined.pdf');
    const pdf = await PDFDocument.load(await readFile(await download.path()));
    assert.deepEqual(pdf.getPages().map(p => p.getWidth()), [301, 302]);
    await dialog.getByRole('button', { name: 'Use result', exact: true }).evaluate(button => { button.click(); button.click(); });
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.grid').waitFor();
    assert.equal(await cards(page).count(), 2, 'Rapid activation inserted duplicate pages');
    assert.deepEqual(external, [], 'Merge requested external resources');
    console.log('PASS merge cancellation and completion');
  } finally { await context.close(); }
}
async function duplicateConfidenceAndMarks() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage(); await page.goto(appOrigin);
    const pdf = await PDFDocument.create(), c = pdf.context;
    // Pages 1 and 2 receive workspace marks; page 3 is an unmarked twin used as the rendering reference.
    for (let i = 0; i < 3; i++) { const p = pdf.addPage([300, 400]); p.node.set(PDFName.of('Contents'), c.register(c.stream('0 0 0 rg 10 10 10 10 re f'))); }
    pdf.addPage([310, 400]); pdf.addPage([310, 400]);
    for (const content of ['q Q', 'q q Q Q']) { const p = pdf.addPage([320, 400]); p.node.set(PDFName.of('Contents'), c.register(c.stream(content))); }
    for (const gray of ['0.8', '0.82']) { const p = pdf.addPage([330, 400]); p.node.set(PDFName.of('Contents'), c.register(c.stream(`${gray} g 40 40 80 80 re f`))); }
    await page.locator('input[type=file]').first().setInputFiles({ name: 'confidence.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await cards(page).nth(8).waitFor({ timeout: 30000 });
    await enterSign(page, 'en');
    const second = page.locator('.epage').nth(1); await second.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await second.locator('.overlay.can-place').click({ position: { x: 100, y: 100 } });
    await second.locator('.placement').waitFor();
    const first = page.locator('.epage').first(); await first.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await first.locator('.overlay.can-place').click({ position: { x: 100, y: 100 } });
    // Editor virtualizes off-screen pages, so the mark on page 2 may no
    // longer have a DOM node after scrolling back to page 1.
    await first.locator('.placement').waitFor();
    await page.locator('header nav').getByRole('button', { name: 'Organize', exact: true }).click();
    await desktopAction(page, 'Find duplicate pages');
    const dialog = page.locator('dialog[open]'); await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    // Multiple independent groups can have the same confidence label.
    for (const label of ['Matching content evidence', 'Very similar', 'Visually similar pages']) await dialog.getByRole('heading', { name: label, exact: true }).first().waitFor({ timeout: 30000 });
    const marked = dialog.locator('.blank-review-item').filter({ hasText: 'Has marks' });
    assert.equal(await marked.count(), 2, 'Both workspace marks must be included in duplicate review');
    // Differing-pixel count between a thumbnail and the unmarked twin of the same page; independent of signature size.
    const diffPixels = (a, b) => page.evaluate(async ([x, y]) => {
      const load = src => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
      const [ia, ib] = await Promise.all([load(x), load(y)]);
      if (ia.naturalWidth !== ib.naturalWidth || ia.naturalHeight !== ib.naturalHeight) return -1;
      const read = img => { const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0); return cx.getImageData(0, 0, cv.width, cv.height).data; };
      const da = read(ia), db = read(ib); let n = 0;
      for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) n++;
      return n;
    }, [a, b]);
    const reference = dialog.locator('.blank-review-item').filter({ hasText: 'Page 3' }).first();
    assert.equal(await reference.count(), 1, 'Unmarked reference page missing from review');
    assert.equal(await reference.getByText('Has marks').count(), 0, 'Reference page must be unmarked');
    const referenceSrc = await reference.locator('img').getAttribute('src');
    for (const item of await marked.all()) {
      assert.equal(await item.locator('input').isChecked(), false, 'Marked pages must not be selected automatically');
      const differing = await diffPixels(await item.locator('img').getAttribute('src'), referenceSrc);
      assert(differing > 0, `Workspace mark was absent from the marked preview (${differing} differing pixels)`);
    }
    await dialog.getByRole('button', { name: 'Create PDF', exact: true }).click();
    await page.locator('dialog[open]').last().getByRole('heading', { name: 'Confirm deletion' }).waitFor();
    assert.deepEqual(external, []); console.log('PASS duplicate confidence and workspace marks');
  } finally { await context.close(); }
}
async function duplicateEditedPreview() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(), pdf = await PDFDocument.create();
    for (let i = 0; i < 2; i++) pdf.addPage([300, 300]).drawText('Total: 100 EUR', { x: 40, y: 200, size: 18 });
    await page.goto(appOrigin);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'edited-duplicates.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await cards(page).nth(1).waitFor();
    await page.locator('[data-tour=sign-tab]').click();
    await page.getByRole('radio', { name: 'Edit existing text' }).click();
    const second = page.locator('.epage').nth(1);
    await second.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await second.getByRole('button', { name: 'Total: 100 EUR: Edit existing text' }).click();
    const input = page.locator('.existing-editor input'); await input.fill('Total: 200 EUR'); await input.press('Enter'); await input.waitFor({ state: 'hidden' });
    await page.locator('header nav').getByRole('button', { name: 'Organize', exact: true }).click();
    await desktopAction(page, 'Find duplicate pages');
    const dialog = page.locator('dialog[open]'); await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    const items = dialog.locator('.blank-review-item'); await items.nth(1).waitFor({ timeout: 30000 });
    const edited = items.filter({ hasText: 'Has marks' });
    assert.equal(await edited.count(), 1); assert.equal(await edited.locator('input').isChecked(), false);
    assert.notEqual(await items.nth(0).locator('img').getAttribute('src'), await items.nth(1).locator('img').getAttribute('src'), 'The edited preview must differ from its original');
    console.log('PASS duplicate edited preview and selection');
  } finally { await context.close(); }
}
async function reviewWorkflows() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage();
    await page.goto(appOrigin);
    const source = await PDFDocument.create(); source.addPage([300, 400]); source.addPage([300, 400]);
    const file = { name: 'review.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) };
    await page.locator('input[type=file]').first().setInputFiles(file);
    await cards(page).first().waitFor({ timeout: 30000 });
    const open = name => desktopAction(page, name);
    for (const tool of ['Remove blank pages', 'Find duplicate pages']) {
      await open(tool);
      let dialog = page.locator('dialog[open]');
      await dialog.getByRole('button', { name: 'Process', exact: true }).click();
      await dialog.locator('.blank-review-item').first().waitFor({ timeout: 30000 });
      if (tool === 'Find duplicate pages') await dialog.getByRole('heading', { name: 'Matching content evidence' }).waitFor();
      const checks = dialog.locator('.blank-review-item input[type=checkbox]');
      await checks.first().uncheck(); await checks.nth(1).check();
      await dialog.getByRole('button', { name: 'Create PDF', exact: true }).click();
      if (tool === 'Find duplicate pages') await page.locator('dialog[open]').last().getByRole('button', { name: 'Create PDF', exact: true }).click();
      dialog = page.locator('dialog[open]');
      await dialog.getByText(/reviewed-pages\.pdf · .+/).waitFor({ timeout: 30000 });
      const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()]);
      assert.equal((await PDFDocument.load(await readFile(await download.path()))).getPageCount(), 1);
      await dialog.getByRole('button', { name: 'Process another', exact: true }).click();
      await dialog.getByRole('button', { name: 'Process', exact: true }).click();
      await dialog.locator('.blank-review-item').first().waitFor({ timeout: 30000 });
      await dialog.locator('.blank-review-item input[type=checkbox]').first().uncheck();
      await dialog.locator('.blank-review-item input[type=checkbox]').nth(1).check();
      await dialog.getByRole('button', { name: 'Delete from workspace', exact: true }).click();
      const confirmation = page.locator('dialog[open]').last();
      await confirmation.getByRole('button', { name: 'Delete from workspace', exact: true }).click();
      assert.equal(await cards(page).count(), 1, 'Confirmed removal did not update workspace');
      await page.locator('[data-tour=undo] button').first().click();
      assert.equal(await cards(page).count(), 2, 'Undo did not restore reviewed pages');
    }
    const headerMenu = page.locator('header .header-compact');
    await headerMenu.locator('summary').click();
    await headerMenu.getByRole('button', { name: 'Compare PDFs', exact: true }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.locator('input[type=file]').nth(1).setInputFiles({ ...file, name: 'second.pdf' });
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByRole('button', { name: 'Download', exact: true }).waitFor({ timeout: 30000 });
    await dialog.getByText(/comparison\.txt · .+/).waitFor();
    const [report] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()]);
    assert.equal(report.suggestedFilename(), 'comparison.txt');
    assert.match(await readFile(await report.path(), 'utf8'), /Page 1 of 2/);
    await dialog.getByRole('button', { name: 'Process another', exact: true }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Process', exact: true }).isDisabled(), true);
    assert.deepEqual(external, [], 'Review workflows requested external resources');
    console.log('PASS review workflows and comparison report');
  } finally { await context.close(); }
}
async function protectedReviewRemoval() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin);
    const fixture = await readFile('src/lib/sources.test.ts', 'utf8');
    const encoded = fixture.match(/const bytes = \(\) => Uint8Array\.from\(atob\(\s*'([^']+)'/)[1];
    await page.locator('input[type=file]').first().setInputFiles({ name: 'protected.pdf', mimeType: 'application/pdf', buffer: Buffer.from(encoded, 'base64') });
    const password = page.locator('dialog[open]').last();
    await password.getByLabel('Password', { exact: true }).fill('secret');
    await password.getByRole('button', { name: 'Open', exact: true }).click();
    await cards(page).first().waitFor({ timeout: 30000 });
    const open = name => desktopAction(page, name);
    await cards(page).first().click();
    await desktopAction(page, 'Duplicate');
    for (const tool of ['Remove blank pages', 'Find duplicate pages']) {
      await open(tool);
      const dialog = page.locator('dialog[open]').first();
      await dialog.getByRole('button', { name: 'Process', exact: true }).click();
      const checks = dialog.locator('.blank-review-item input[type=checkbox]');
      await checks.nth(1).waitFor({ timeout: 30000 });
      await checks.first().uncheck(); await checks.nth(1).check();
      await dialog.getByRole('button', { name: 'Create PDF', exact: true }).click();
      if (tool === 'Find duplicate pages') await page.locator('dialog[open]').last().getByRole('button', { name: 'Create PDF', exact: true }).click();
      // The decrypted source is exported as a rasterized page, preserving its dimensions.
      const result = dialog.getByRole('button', { name: 'Use result', exact: true });
      await result.waitFor({ timeout: 30000 });
      const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()]);
      const reviewed = await PDFDocument.load(await readFile(await download.path()));
      assert.equal(reviewed.getPageCount(), 1);
      assert.ok(Math.abs(reviewed.getPage(0).getWidth() - 595.28) < 0.1);
      assert.ok(Math.abs(reviewed.getPage(0).getHeight() - 841.89) < 0.1);
      await result.click();
      await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
      assert.equal(await cards(page).count(), 1);
      await page.locator('[data-tour=undo] button').first().click();
      assert.equal(await cards(page).count(), 2);
      // Simulate a real raster encoding failure after analysis and retain the deletion fallback.
      await open(tool);
      const failedDialog = page.locator('dialog[open]').first();
      await failedDialog.getByRole('button', { name: 'Process', exact: true }).click();
      const failedChecks = failedDialog.locator('.blank-review-item input[type=checkbox]');
      await failedChecks.nth(1).waitFor({ timeout: 30000 });
      await failedChecks.first().uncheck(); await failedChecks.nth(1).check();
      await page.evaluate(() => { window.__reviewToBlob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); }; });
      await failedDialog.getByRole('button', { name: 'Create PDF', exact: true }).click();
      if (tool === 'Find duplicate pages') await page.locator('dialog[open]').last().getByRole('button', { name: 'Create PDF', exact: true }).click();
      await failedDialog.getByRole('alert').waitFor({ timeout: 30000 });
      await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = window.__reviewToBlob; delete window.__reviewToBlob; });
      await failedDialog.getByRole('button', { name: 'Delete from workspace', exact: true }).click();
      await page.locator('dialog[open]').last().getByRole('button', { name: 'Delete from workspace', exact: true }).click();
      assert.equal(await cards(page).count(), 1);
      await page.locator('[data-tour=undo] button').first().click();
      assert.equal(await cards(page).count(), 2);
    }
    console.log('PASS protected review export, failure fallback and undo');
  } finally { await context.close(); }
}
async function photoScanLanguage() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage();
    await page.goto(`${appOrigin}?tool=receipts`);
    await page.getByRole('button', { name: 'Organize receipts and invoices', exact: true }).first().click();
    const dialog = page.locator('dialog[open]').first();
    const image = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1200; const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1600, 1200); return canvas.toDataURL('image/png').split(',')[1]; });
    await dialog.locator('input[type=file]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
    await dialog.getByRole('button', { name: 'Analyze', exact: true }).click();
    const scan = page.locator('dialog[open]').last();
    const corner = scan.getByRole('button', { name: 'Corner 1' });
    await corner.waitFor(); await corner.focus(); await page.keyboard.press('ArrowRight');
    const before = await corner.getAttribute('style');
    await page.locator('.header-extra button[lang=pt]').evaluate(button => button.click());
    const translated = scan.getByRole('button', { name: 'Canto 1' });
    await translated.waitFor();
    await page.waitForTimeout(500);
    assert.equal(await translated.getAttribute('style'), before, 'Language switch reset scan corners');
    await page.evaluate(() => { const original = window.setTimeout; window.setTimeout = (fn, delay, ...args) => original(fn, delay === 0 ? 50 : delay, ...args); });
    await scan.getByRole('button', { name: 'Adicionar digitalização', exact: true }).click();
    await scan.locator('progress').waitFor();
    assert.equal(await scan.locator('.scan-options select:disabled').count(), 2, 'Scan options must be locked while processing');
    assert.equal(await scan.locator('.scan-options button:disabled').count(), 2, 'Scan rotation must be locked while processing');
    assert.equal(await scan.locator('.id-handle:disabled').count(), 4, 'Scan corners must be locked while processing');
    await scan.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await scan.getByText('Processamento cancelado.', { exact: true }).first().waitFor();
    assert.equal(await scan.locator('.scan-options select:enabled').count(), 2, 'Scan options must unlock after cancellation');
    assert.equal(await scan.locator('.id-handle:enabled').count(), 4, 'Scan corners must unlock after cancellation');
    assert.equal(await translated.getAttribute('style'), before, 'Cancellation changed scan corners');
    assert.deepEqual(external, [], 'Photo scan requested external resources');
    console.log('PASS photo scan preserves corners across language changes');
  } finally { await context.close(); }
}
async function idCopyProcessingLock() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(`${appOrigin}?tool=idcopy`);
    await page.getByRole('button', { name: 'ID document copy', exact: true }).first().click();
    const dialog = page.locator('dialog[open]');
    const image = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1000; c.height = 700; const ctx = c.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, c.width, c.height); return c.toDataURL('image/png').split(',')[1]; });
    const file = { name: 'id.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') };
    await dialog.locator('.id-slot').nth(0).locator('input[type=file]').first().setInputFiles(file);
    await dialog.locator('.id-slot').nth(1).locator('input[type=file]').first().setInputFiles(file);
    await dialog.locator('.id-handle').nth(7).waitFor();
    await dialog.getByLabel('Add protective watermark (recommended)').uncheck();
    const before = await dialog.locator('.id-preview img').first().getAttribute('src');
    await page.evaluate(() => { const original = window.setTimeout; window.setTimeout = (fn, delay, ...args) => original(fn, delay === 0 ? 50 : delay, ...args); });
    await dialog.getByRole('button', { name: 'Add A4 page', exact: true }).click();
    await dialog.locator('progress').waitFor();
    assert.equal(await dialog.getByLabel('Add protective watermark (recommended)').isDisabled(), true);
    assert.equal(await dialog.getByLabel('Enhance contrast').isDisabled(), true);
    assert.equal(await dialog.locator('.id-slot input[type=file]:disabled').count(), 4);
    assert.equal(await dialog.locator('.id-slot button.id-handle:disabled').count(), 8);
    assert.equal(await dialog.getByRole('button', { name: 'Rotate 90°', exact: true }).first().isDisabled(), true);
    await dialog.locator('.id-slot').first().evaluate(slot => { const data = new DataTransfer(); data.items.add(new File(['bad'], 'replacement.png', { type: 'image/png' })); slot.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data })); });
    assert.equal(await dialog.locator('.id-preview img').first().getAttribute('src'), before, 'Drop replaced the image while processing');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByText('Processing cancelled.', { exact: true }).first().waitFor();
    assert.equal(await dialog.getByLabel('Add protective watermark (recommended)').isDisabled(), false);
    assert.equal(await dialog.getByLabel('Add protective watermark (recommended)').isChecked(), false);
    console.log('PASS ID copy processing locks configuration');
  } finally { await context.close(); }
}
async function conversionWorkflows() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin);
    const jpeg = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#123456'; ctx.fillRect(0, 0, 2, 2); return canvas.toDataURL('image/jpeg').split(',')[1]; });
    const source = await PDFDocument.create();
    for (let i = 0; i < 40; i++) source.addPage([300, 400]);
    // pdf-lib reads the entire backing ArrayBuffer, ignoring a Buffer's byteOffset.
    // Copy out of Node's pooled Buffer so the JPEG starts at offset zero.
    const tablePage = source.getPage(0);
    for (const y of [180, 210, 240]) tablePage.drawLine({start:{x:30,y},end:{x:250,y}});
    for (const x of [30,140,250]) tablePage.drawLine({start:{x,y:180},end:{x,y:240}});
    for (const p of source.getPages()) p.drawText('Workflow sample text', { x: 30, y: 300 });
    tablePage.drawText('Product', {x:40,y:220}); tablePage.drawText('Amount', {x:150,y:220});
    tablePage.drawText('Apple', {x:40,y:190}); tablePage.drawText('12.5', {x:150,y:190});
    const image = await source.embedJpg(Uint8Array.from(Buffer.from(jpeg, 'base64')));
    const imagePage = source.addPage([300, 400]); imagePage.drawImage(image, { x: 30, y: 200, width: 80, height: 80 });
    const c = source.context;
    const mask = c.register(c.flateStream(Uint8Array.of(128,128,128,128), { Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const mapped = c.register(c.stream(Uint8Array.from(Buffer.from(jpeg, 'base64')), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode', Decode: [1,0,1,0,1,0], SMask: mask }));
    const xobjects = imagePage.node.Resources().lookup(PDFName.of('XObject')); xobjects.set(PDFName.of('Mapped'), mapped);
    const jpxData = Uint8Array.from(Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAAQAAAAEAAw8HAAAAAAAPY29scgEAAAAAABAAAACTanAyY/9P/1EALwAAAAAAAQAAAAEAAAAAAAAAAAAAAAEAAAABAAAAAAAAAAAAAw8BAQ8BAQ8BAf9SAAwAAAABAQAEBAAB/1wABECA/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAGwAB/5PP/DAIB7eA3/iQEAE//9k=', 'base64'));
    const jpx = c.register(c.stream(jpxData, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, Filter: 'JPXDecode' })); xobjects.set(PDFName.of('Jpx'), jpx);
    const jpxSupported = await page.evaluate(async bytes => { try { const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jp2' })); bitmap.close(); return true; } catch { return false; } }, [...jpxData]);
    imagePage.node.addContentStream(c.register(c.stream(Uint8Array.from([...Buffer.from('/Mapped Do /Jpx Do BI /W 1 /H 1 /BPC 8 /CS /RGB ID '), 1,2,3, ...Buffer.from(' EI BI /W 3 /H 1 /BPC 8 /CS /G /F /Fl /DP << /Predictor 15 /Columns 3 >> ID '), ...zlibSync(Uint8Array.of(1,10,10,10)), ...Buffer.from(' EI BI /W 8 /H 1 /BPC 1 /CS /G /F /CCF /DP << /K -1 /Columns 8 /Rows 1 >> ID '), 0x23,0x8c,0,0x40,4, ...Buffer.from(` EI BI /W 2 /H 2 /BPC 8 /CS /RGB /F [/AHx /DCT] ID ${Buffer.from(jpeg, 'base64').toString('hex')}> EI`)]))));
    await page.locator('input[type=file]').first().setInputFiles({ name: 'workflow.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
    await cards(page).first().waitFor({ timeout: 30000 });
    const openTool = name => desktopAction(page, name);
    await openTool('PDF to text');
    let dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Convert', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.getByText('Processing cancelled.', { exact: true }).first().waitFor();
    await dialog.getByLabel('Page range (empty for all)').fill('1');
    await dialog.getByRole('button', { name: 'Convert', exact: true }).click();
    await dialog.getByText(/document\.txt/).waitFor({ timeout: 30000 });
    const textDownload = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    assert.equal((await textDownload).suggestedFilename(), 'document.txt');
    await dialog.getByRole('button', { name: 'Process another' }).click();
    await dialog.getByLabel('Page range (empty for all)').fill('1');
    await dialog.getByLabel('Format').selectOption('md');
    await dialog.getByRole('button', { name: 'Convert', exact: true }).click();
    await dialog.getByText(/document\.md/).waitFor({ timeout: 30000 });
    assert.match(await dialog.getByLabel('Preview').inputValue(), /Workflow sample text/);
    await dialog.getByRole('button', { name: 'Process another' }).click();
    await dialog.getByLabel('Page range (empty for all)').fill('1');
    await dialog.getByLabel('Format').selectOption('docx');
    await dialog.getByRole('button', { name: 'Convert', exact: true }).click();
    await dialog.getByText(/document\.docx/).waitFor({ timeout: 30000 });
    const docxDownload = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    const docxFile = await docxDownload; assert.equal(docxFile.suggestedFilename(), 'document.docx');
    const docxXml = Buffer.from(unzipSync(new Uint8Array(await readFile(await docxFile.path())))['word/document.xml']).toString();
    assert.match(docxXml, /Workflow sample text/); assert.match(docxXml, /Product/);
    await page.keyboard.press('Escape');
    await openTool('PDF to Excel'); dialog = page.locator('dialog[open]');
    await dialog.evaluate(element => { const observer = new MutationObserver(() => { const cancel = [...element.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Cancel'); if (cancel) { observer.disconnect(); cancel.click(); } }); observer.observe(element, {childList:true,subtree:true,characterData:true}); });
    await dialog.getByRole('button', {name:'Detect tables'}).click();
    await dialog.getByText('Processing cancelled.', {exact:true}).first().waitFor();
    await dialog.getByRole('button', {name:'Detect tables'}).click();
    await dialog.getByText(/Tables detected: [1-9]/).waitFor({timeout:30000});
    await dialog.getByRole('button', {name:'Download XLSX'}).click();
    const xlsxDownload = page.waitForEvent('download'); await dialog.getByRole('button', {name:'Download', exact:true}).click();
    const xlsxFile = await xlsxDownload; assert.equal(xlsxFile.suggestedFilename(), 'tables.xlsx');
    const sheet = Buffer.from(unzipSync(new Uint8Array(await readFile(await xlsxFile.path())))['xl/worksheets/sheet1.xml']).toString();
    assert.match(sheet, /Product/); assert.match(sheet, /<v>12.5<\/v>/);
    await page.keyboard.press('Escape');
    await openTool('Extract embedded images'); dialog = page.locator('dialog[open]');
    // Request cancellation as soon as processing is rendered, before a fast
    // extraction can finish between two separate Playwright commands.
    await dialog.evaluate(element => {
      const observer = new MutationObserver(() => {
        const cancel = [...element.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Cancel');
        if (cancel) { observer.disconnect(); cancel.click(); }
      });
      observer.observe(element, { childList: true, subtree: true, characterData: true });
    });
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.getByText('Processing cancelled.', { exact: true }).first().waitFor();
    assert.equal(await dialog.getByRole('button', { name: /^Export \(/ }).count(), 0, 'Cancelled extraction must not expose a completed result');
    await dialog.getByRole('button', { name: 'Process', exact: true }).click();
    await dialog.locator('.embedded-card').filter({ hasText: 'Jpx' }).waitFor({ timeout: 30000 });
    const jpxCard = dialog.locator('.embedded-card').filter({ hasText: 'Jpx' });
    assert.equal(await jpxCard.locator('img').count(), jpxSupported ? 1 : 0, 'Worker must use browser JPX support or report unsupported');
    if (jpxSupported) await jpxCard.locator('input').uncheck();
    assert.equal(await dialog.locator('.embedded-card img').count(), jpxSupported ? 7 : 6, 'Drawn JPEG, mapped JPEG and inline images must have previews');
    const mappedCard = dialog.locator('.embedded-card').filter({ hasText: 'Mapped' });
    const rgba = await mappedCard.locator('img').evaluate(async img => { await img.decode(); const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight; const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0); return [...ctx.getImageData(0, 0, 1, 1).data]; });
    assert.ok(rgba[0] > 220 && rgba[1] > 190 && rgba[2] > 150 && Math.abs(rgba[3] - 128) <= 1, 'Worker must map JPEG samples and compose the soft mask');
    await dialog.locator('.embedded-card').filter({ hasText: 'BI1' }).locator('input').uncheck();
    const predicted = dialog.locator('.embedded-card').filter({ hasText: 'BI2' });
    const predictedPixel = await predicted.locator('img').evaluate(async img => { await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); return [...ctx.getImageData(2, 0, 1, 1).data]; });
    assert.deepEqual(predictedPixel, [30, 30, 30, 255], 'Worker must reverse inline PNG prediction');
    await predicted.locator('input').uncheck();
    await dialog.locator('.embedded-card').filter({ hasText: 'BI3' }).locator('input').uncheck();
    const chainedJpeg = dialog.locator('.embedded-card').filter({ hasText: 'BI4' });
    assert.equal(await chainedJpeg.locator('img').count(), 1, 'Chained inline JPEG must have a preview');
    await chainedJpeg.locator('input').uncheck();
    await mappedCard.locator('input').uncheck();
    await dialog.getByRole('button', { name: 'Export (1)', exact: true }).click();
    await dialog.getByText(/image-41-5\.jpg/).waitFor();
    const imageDownload = page.waitForEvent('download'); await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    assert.equal((await imageDownload).suggestedFilename(), 'image-41-5.jpg');
    console.log('PASS text conversion and embedded image cancellation and completion');
  } finally { await context.close(); }
}
async function docxVisibleImagesWorkflow() {
  const context = await browser.newContext({ viewport: {width: 1366, height: 768}, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({organize:true,sign:true})); });
    const page=await context.newPage(); await page.goto(appOrigin);
    const source=await PDFDocument.create(), first=source.addPage([200,200]); first.drawText('Visible image test',{x:20,y:150,size:12});
    const imagePage=source.addPage([100,100]), c=source.context;
    const image=c.register(c.flateStream(Uint8Array.of(255,0,0),{Type:'XObject',Subtype:'Image',Width:1,Height:1,ColorSpace:'DeviceRGB',BitsPerComponent:8}));
    imagePage.node.set(PDFName.of('Resources'),c.obj({XObject:{Im:image}}));
    imagePage.node.set(PDFName.of('Contents'),c.register(c.flateStream('q 0 0 10 20 re W n 20 0 0 20 0 0 cm /Im Do Q q 20 0 0 20 30 0 cm /Im Do Q 1 1 1 rg 30 0 20 20 re f q 0 0 1 1 re W n 20 0 0 20 70 0 cm /Im Do Q')));
    await page.locator('input[type=file]').first().setInputFiles({name:'visibility.pdf',mimeType:'application/pdf',buffer:Buffer.from(await source.save())});
    await cards(page).first().waitFor({timeout:30000}); await desktopAction(page,'PDF to text');
    const dialog=page.locator('dialog[open]'); await dialog.getByLabel('Format').selectOption('docx');
    await dialog.getByRole('button',{name:'Convert',exact:true}).click();
    await dialog.getByText(/document\.docx/).waitFor({timeout:90000});
    const waiting=page.waitForEvent('download'); await dialog.getByRole('button',{name:'Download',exact:true}).click();
    const files=unzipSync(new Uint8Array(await readFile(await (await waiting).path())));
    assert.match(Buffer.from(files['word/document.xml']).toString(),/Visible image test/);
    const media=Object.entries(files).filter(([name])=>name.startsWith('word/media/'));
    assert.equal(media.length,1,'Only the visible clipped image should be embedded');
    const dimensions=await page.evaluate(async bytes=>{const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'})); return [bitmap.width,bitmap.height];},[...media[0][1]]);
    assert.deepEqual(dimensions,[10,20]);
    console.log('PASS DOCX visible, clipped and covered images');
  } finally {await context.close();}
}
async function keyboardEditorWorkflow(narrow = false) {
  const context = await browser.newContext({ viewport: narrow ? { width: 390, height: 844 } : { width: 1366, height: 768 }, hasTouch: narrow });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin);
    async function activate(selector) {
      for (let i = 0; i < 200; i++) {
        if (await page.locator(selector).evaluateAll(els => els.includes(document.activeElement))) { await page.keyboard.press('Enter'); return; }
        await page.keyboard.press('Tab');
      }
      throw new Error(`Could not reach ${selector} by keyboard`);
    }
    await activate('button:has-text("Try it with a sample")');
    await cards(page).nth(3).waitFor({ state: 'visible', timeout: 30000 });
    await activate(narrow ? '.mobile-workspace-nav > button:nth-child(3)' : '[data-tour=sign-tab]');
    if (narrow) await activate('.sheet-toggle');
    await activate('button:has-text("Use a sample signature")');
    await activate('[role=radio][aria-label="Use this signature"]');
    // Exercise both keyboard entry points: the page action on desktop and
    // the sheet action on mobile, whose dialog also restores focus on close.
    await activate(narrow ? 'dialog button:has-text("Add mark at centre")' : '.keyboard-place');
    const mark = page.locator('.placement').first(); await mark.waitFor();
    await page.waitForFunction(() => document.activeElement?.classList.contains('placement'));
    const handle = await mark.locator('.h').boundingBox();
    assert.ok(handle && handle.width >= (narrow ? 44 : 24) && handle.height >= (narrow ? 44 : 24), 'Resize target is large enough');
    const before = await mark.getAttribute('style');
    await page.keyboard.press('ArrowRight');
    assert.notEqual(await mark.getAttribute('style'), before);
    await page.keyboard.press('Delete'); assert.equal(await page.locator('.placement').count(), 0);
    await page.keyboard.press('Control+z'); await mark.waitFor();
    console.log('PASS keyboard editor placement and undo');
  } finally { await context.close(); }
}
async function mobileTouchWorkflow() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage();
    await page.goto(appOrigin);
    const source = await PDFDocument.create();
    for (const width of [301, 302, 303, 304]) source.addPage([width, 400]);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'pages.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
    await cards(page).nth(3).waitFor();
    const start = await cards(page).first().locator('.reorder-handle').boundingBox();
    const target = await cards(page).nth(1).boundingBox();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x + start.width / 2, y: start.y + start.height / 2 }] });
    await delay(400);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: target.x + target.width - 10, y: target.y + target.height / 2 }] });
    await delay(100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const openMore = async () => page.getByRole('button', { name: 'More', exact: true }).click();
    await openMore();
    for (const heading of ['Pages', 'Convert', 'Tools']) assert.equal(await page.locator('dialog[open]').getByRole('heading', { name: heading, exact: true }).count(), 1);
    await page.locator('[data-tour=split]').click();
    let sheet = page.locator('dialog[open]');
    // Reordering selects the moved page, so Split initially chooses selection mode.
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open] label')].some(label => label.textContent?.includes('Extract the selected pages (1)') && label.querySelector('input')?.checked));
    // Focusing the interval input must not override an explicit ranges choice.
    await sheet.locator('input[type=number]').focus();
    await sheet.getByRole('radio', { name: 'By ranges' }).check();
    await sheet.getByPlaceholder('e.g. 1-3, 5, 8-').fill('1-2');
    await sheet.getByLabel('Base name of the files').fill('draft-split');
    await sheet.getByLabel('Protect with a password').check();
    await sheet.getByLabel('Opening password', { exact: true }).fill('secret');
    await page.keyboard.press('Escape');
    await openMore();
    await page.locator('[data-tour=split]').click();
    sheet = page.locator('dialog[open]');
    assert.equal(await sheet.getByPlaceholder('e.g. 1-3, 5, 8-').inputValue(), '1-2');
    assert.equal(await sheet.getByLabel('Base name of the files').inputValue(), 'draft-split');
    assert.equal(await sheet.getByLabel('Opening password', { exact: true }).inputValue(), 'secret');
    await page.keyboard.press('Escape');
    await openMore();
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    sheet = page.locator('dialog[open]');
    await sheet.getByLabel('Top (mm)').fill('5');
    await page.keyboard.press('Escape');
    await openMore();
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    assert.equal(await page.locator('dialog[open]').getByLabel('Top (mm)').inputValue(), '5');
    await page.keyboard.press('Escape');
    await page.locator('header [data-tour=export]').click();
    let dialog = page.locator('dialog[open]');
    const name = dialog.locator('input[type=text]').first();
    await name.fill('mobile-test.pdf');
    await page.keyboard.press('Escape');
    await page.locator('header [data-tour=export]').click();
    dialog = page.locator('dialog[open]');
    assert.equal(await dialog.locator('input[type=text]').first().inputValue(), 'mobile-test.pdf');
    await dialog.getByRole('button', { name: labels.en.export, exact: true }).click();
    const downloadButton = dialog.getByRole('button', { name: labels.en.download, exact: true });
    await downloadButton.waitFor({ timeout: 60000 });
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
    const output = await PDFDocument.load(await readFile(await download.path()));
    assert.deepEqual(output.getPages().map(p => p.getWidth()), [302, 301, 303, 304]);
    await page.keyboard.press('Escape');
    await page.locator('.mobile-workspace-nav > button').nth(2).click();
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    const rail = page.locator('dialog[open] .rail-entry');
    const handle = await rail.first().locator('.rail-drag').boundingBox();
    const destination = await rail.nth(1).boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }] });
    await delay(400);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: destination.x + destination.width / 2, y: destination.y + destination.height - 5 }] });
    await delay(100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.keyboard.press('Escape');
    await page.locator('header [data-tour=export]').click();
    dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: labels.en.export, exact: true }).click();
    const secondDownload = dialog.getByRole('button', { name: labels.en.download, exact: true });
    await secondDownload.waitFor({ timeout: 60000 });
    const [download2] = await Promise.all([page.waitForEvent('download'), secondDownload.click()]);
    const output2 = await PDFDocument.load(await readFile(await download2.path()));
    assert.deepEqual(output2.getPages().map(p => p.getWidth()), [301, 302, 303, 304], 'Editor Pages touch reorder was not exported');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Show options', exact: true }).click();
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    let draw = page.locator('dialog[open]').last();
    const canvas = draw.locator('canvas');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 30, box.y + 30);
    await page.mouse.down(); await page.mouse.move(box.x + 90, box.y + 60); await page.mouse.up();
    const ink = await canvas.evaluate(c => Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).some((v, i) => i % 4 === 3 && v));
    assert.ok(ink);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    draw = page.locator('dialog[open]').last();
    assert.ok(await draw.locator('canvas').evaluate(c => Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).some((v, i) => i % 4 === 3 && v)), 'Signature draft disappeared');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('header [data-tour=export]').click();
    dialog = page.locator('dialog[open]');
    await dialog.getByLabel('Protect with a password').check();
    await dialog.getByLabel('Opening password', { exact: true }).fill('old-secret');
    await page.keyboard.press('Escape');
    await page.locator('header [data-tour=export]').click();
    assert.equal(await page.locator('dialog[open]').getByLabel('Opening password', { exact: true }).inputValue(), 'old-secret');
    await page.keyboard.press('Escape');
    await page.locator('.mobile-more summary').click();
    await page.locator('.mobile-more').getByRole('button', { name: 'Settings and privacy', exact: true }).first().click();
    dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Delete everything stored in this browser' }).click();
    await dialog.locator('button.danger').click();
    await page.keyboard.press('Escape');
    await page.locator('input[type=file]').first().setInputFiles({ name: 'new.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
    await cards(page).first().waitFor();
    await page.locator('header [data-tour=export]').click();
    dialog = page.locator('dialog[open]');
    assert.equal(await dialog.getByLabel('Protect with a password').isChecked(), false);
    await dialog.getByLabel('Protect with a password').check();
    assert.equal(await dialog.getByLabel('Opening password', { exact: true }).inputValue(), '');
    console.log('PASS mobile touch reorder and sheet state');
  } finally { await context.close(); }
}
async function seoChecks() {
  // Built site: social image on the site origin, hreflang x-default, 404, sitemap alternates; app origin is noindex.
  const get = async (origin, path) => { const r = await fetch(origin + path); return { status: r.status, headers: r.headers, text: await r.text() }; };
  const page = await get(siteOrigin, '/jpg-para-pdf/');
  assert.equal(page.status, 200);
  assert.ok(page.text.includes(`<meta property="og:image" content="${siteOrigin}/og-pt.png">`), 'og:image must be served from the site origin');
  assert.ok(page.text.includes(`hreflang="x-default" href="${siteOrigin}/en/jpg-to-pdf/"`), 'x-default must point to the English page');
  assert.ok(page.text.includes('"@type":"BreadcrumbList"') && page.text.includes('"@type":"FAQPage"'), 'tool page JSON-LD');
  for (const path of ['/og-pt.png', '/og-en.png', '/icon-192.png', '/apple-touch-icon.png']) {
    const response = await fetch(siteOrigin + path); assert.equal(response.status, 200, path);
    assert.equal((await response.arrayBuffer()).byteLength > 1000, true, path);
  }
  const notFound = await get(siteOrigin, '/404.html');
  assert.equal(notFound.status, 200); assert.ok(notFound.text.includes('content="noindex, follow"'), '404 page must be noindex');
  const sitemap = await get(siteOrigin, '/sitemap.xml');
  assert.ok(sitemap.text.includes('<lastmod>') && sitemap.text.includes('hreflang="x-default"') && sitemap.text.includes('/guias/'), 'sitemap lastmod, alternates and guides');
  const locs = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname);
  assert.ok(locs.length >= 80, `sitemap has ${locs.length} URLs`);
  for (const path of locs) assert.equal((await fetch(siteOrigin + path)).status, 200, `sitemap URL ${path} must resolve`);
  const app = await get(appOrigin, '/');
  assert.equal(app.headers.get('x-robots-tag'), 'noindex, nofollow', 'app origin must send X-Robots-Tag');
  assert.ok(app.text.includes('<meta name="robots" content="noindex, nofollow">'), 'app index.html must be noindex');
  console.log('PASS seo checks');
}
async function securityAndOffline() {
  const headers = await readFile('dist/_headers', 'utf8');
  assert.match(headers, /Content-Security-Policy:/i); assert.match(headers, /connect-src 'self'/); assert.match(headers, /frame-ancestors 'none'/);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    let site;
    const siteRequests = [], appRequests = [];
    context.on('request', request => {
      const url = new URL(request.url());
      if (!['http:', 'https:'].includes(url.protocol)) return;
      const worker = request.serviceWorker();
      // Initial popup navigations may have no frame yet. Classify navigations
      // by destination before consulting their frame.
      const fromSite = worker ? new URL(worker.url()).origin === siteOrigin : request.isNavigationRequest() ? url.origin === siteOrigin : request.frame().page() === site;
      if (url.origin !== (fromSite ? siteOrigin : appOrigin)) (fromSite ? siteRequests : appRequests).push(request.url());
    });
    context.on('page', page => page.on('websocket', ws => (page === site ? siteRequests : appRequests).push(ws.url())));
    site = await context.newPage();
    const siteResponse = await site.goto(siteOrigin); await site.waitForLoadState('networkidle');
    assert.match(siteResponse.headers()['content-security-policy'], /script-src 'self'/);
    assert.deepEqual(siteRequests, [], 'Ads-disabled site requested third-party resources');
    await site.evaluate(() => localStorage.setItem('e2e-isolation', 'site-only'));
    const named = site.waitForEvent('popup');
    await site.evaluate(url => { window.hostileResponses = []; window.addEventListener('message', e => window.hostileResponses.push(e.data)); window.targetApp = window.open(url, 'e2e-target'); }, appOrigin);
    const target = await named;
    await target.waitForLoadState('load'); await openDemo(target, 'en');
    assert.match((await context.request.get(appOrigin)).headers()['content-security-policy'], /script-src 'self'/);
    assert.equal(await target.evaluate(() => localStorage.getItem('e2e-isolation')), null, 'Site storage leaked into app');
    await target.evaluate(() => localStorage.setItem('e2e-isolation', 'app-only'));
    assert.equal(await site.evaluate(() => localStorage.getItem('e2e-isolation')), 'site-only', 'App storage leaked into site');
    const access = await site.evaluate(() => {
      try { void window.targetApp.document; return 'accessible'; }
      catch (error) { return error.name; }
    });
    assert.notEqual(access, 'accessible', 'Site accessed app DOM');
    const storageAccess = await site.evaluate(() => {
      try { void window.targetApp.localStorage; return 'accessible'; }
      catch (error) { return error.name; }
    });
    assert.notEqual(storageAccess, 'accessible', 'Site accessed app storage');
    const cspResult = await target.evaluate(() => new Promise(resolve => {
      document.addEventListener('securitypolicyviolation', event => resolve(event.violatedDirective), { once: true });
      const script = document.createElement('script');
      script.textContent = 'window.__e2eUnauthorizedScript = true';
      document.body.appendChild(script);
      setTimeout(() => resolve('timeout'), 2000);
    }));
    assert.match(cspResult, /^script-src/, 'CSP did not report blocking inline script');
    assert.equal(await target.evaluate(() => window.__e2eUnauthorizedScript), undefined, 'Unauthorized script executed');
    const beforeMessage = await target.evaluate(() => ({
      pages: [...document.querySelectorAll('.grid .card[data-index]:not(.add-card)')].map(card => [card.getAttribute('data-index'), card.querySelector('.card-select')?.getAttribute('aria-pressed'), card.querySelector('.card-foot')?.textContent]),
      lang: document.documentElement.lang,
      undo: document.querySelector('[data-tour=undo] button')?.disabled,
      dialogs: document.querySelectorAll('dialog[open]').length,
    }));
    const messageResult = await target.evaluate(async origin => {
      const channel = new MessageChannel();
      const received = [], replies = [];
      const listener = event => received.push({ origin: event.origin, data: event.data });
      const replyListener = event => replies.push(event.data);
      window.addEventListener('message', listener);
      channel.port2.addEventListener('message', replyListener);
      channel.port2.start();
      const data = { type: 'setLanguage', lang: 'pt', tool: 'export', document: 'hostile' };
      window.dispatchEvent(new MessageEvent('message', { origin, data, source: channel.port1 }));
      await new Promise(resolve => setTimeout(resolve, 500));
      window.removeEventListener('message', listener);
      channel.port1.close(); channel.port2.close();
      return { received, replies };
    }, siteOrigin);
    assert.deepEqual(messageResult.received, [{ origin: siteOrigin, data: { type: 'setLanguage', lang: 'pt', tool: 'export', document: 'hostile' } }], 'Hostile message was not delivered');
    assert.deepEqual(messageResult.replies, [], 'App replied to hostile postMessage');
    assert.deepEqual(await target.evaluate(() => ({
      pages: [...document.querySelectorAll('.grid .card[data-index]:not(.add-card)')].map(card => [card.getAttribute('data-index'), card.querySelector('.card-select')?.getAttribute('aria-pressed'), card.querySelector('.card-foot')?.textContent]),
      lang: document.documentElement.lang,
      undo: document.querySelector('[data-tour=undo] button')?.disabled,
      dialogs: document.querySelectorAll('dialog[open]').length,
    })), beforeMessage, 'Hostile message changed document state');
    await target.evaluate(async () => { await navigator.serviceWorker.ready; });
    await target.reload(); await target.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await openHelp(target, 'en');
    await target.getByRole('menuitem', { name: 'Third-party licenses' }).click();
    const [license] = await Promise.all([
      context.waitForEvent('page'),
      target.getByRole('link', { name: 'Read the license text' }).click(),
    ]);
    await license.waitForLoadState();
    assert.match(await license.locator('body').innerText(), /GNU LESSER GENERAL PUBLIC LICENSE/);
    assert.match(license.url(), /\/libheif\/LICENSE\.txt$/);
    await license.close();
    await target.reload(); await openDemo(target, 'en');
    assert.deepEqual(appRequests, [], 'App requested external resources');
    console.log('PASS site isolation, hostile messaging, headers and offline sample');
  } finally { await context.close(); }
}

async function largeDocumentAndPerformance() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => {
      localStorage.setItem('pdf-toolbox.lang', 'en');
      localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true }));
      window.__urls = { created: [], revoked: [] };
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = blob => { const url = create(blob); window.__urls.created.push(url); return url; };
      URL.revokeObjectURL = url => { window.__urls.revoked.push(url); revoke(url); };
      window.__metrics = { cls: 0, lcp: 0 };
      new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__metrics.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__metrics.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const page = await context.newPage();
    await page.goto(siteOrigin); await page.waitForLoadState('networkidle');
    const metrics = await page.evaluate(() => window.__metrics);
    assert.ok(metrics.cls < 0.1, `Homepage CLS ${metrics.cls}`);
    console.log(`Homepage LCP ${metrics.lcp.toFixed(0)} ms; CLS ${metrics.cls.toFixed(4)}`);
    const appContext = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const appPage = await appContext.newPage();
    await appPage.goto(appOrigin); await appPage.waitForLoadState('networkidle');
    const jsBytes = await appPage.evaluate(() => performance.getEntriesByType('resource').filter(entry => /\.m?js(?:[?#]|$)/i.test(new URL(entry.name).pathname)).reduce((sum, entry) => sum + entry.transferSize, 0));
    assert.ok(jsBytes > 0, 'No initial JavaScript transfer recorded');
    console.log(`Initial app JS transfer through network idle (fresh context, Resource Timing): ${jsBytes} bytes`);
    await appContext.close();
    await page.goto(appOrigin); await page.waitForLoadState('networkidle');
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 200; i++) pdf.addPage([300, 400]);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.locator('input[type=file]').first().setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await cards(page).first().waitFor({ timeout: 30000 });
    const grid = page.locator('.grid');
    for (const fraction of [0, 0.5, 1, 0]) {
      await grid.evaluate((el, f) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * f; }, fraction);
      await delay(500);
      assert.ok(await cards(page).count() < 100, 'Organizer retained too many cards');
    }
    await page.locator('[data-tour=sign-tab]').click();
    await page.locator('.epage .overlay').first().waitFor();
    await page.getByRole('button', { name: 'Use a sample signature' }).click();
    await page.getByRole('radio', { name: 'Use this signature' }).click();
    await page.locator('.keyboard-place').first().focus(); await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Initial every page' }).click();
    const viewer = page.locator('.pages-scroll');
    for (const fraction of [0, 0.5, 1, 0]) {
      await viewer.evaluate((el, f) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * f; }, fraction);
      await delay(700);
      assert.ok(await page.locator('.placement canvas').count() < 30, 'Editor retained too many placement canvases');
      assert.ok(await page.locator('.placement canvas').count() > 0, 'Visible page marks were not rendered');
    }
    const rail = page.locator('.editor > .page-rail');
    for (const fraction of [0, 0.5, 1]) {
      await rail.evaluate((el, f) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * f; }, fraction);
      await delay(500);
      assert.ok(await rail.locator('.rail-entry').count() < 30, 'Rail retained too many thumbnails');
      assert.ok(await page.locator('canvas').count() < 40, 'Editor retained too many canvases');
      assert.ok(await page.locator('*').count() < 5000, 'Editor DOM is unbounded');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Pages', exact: true }).first().click();
    const sheetRail = page.locator('dialog[open] .page-rail');
    for (const fraction of [0, 0.5, 1]) {
      await sheetRail.evaluate((el, f) => { el.scrollTop = (el.scrollHeight - el.clientHeight) * f; }, fraction);
      await delay(300);
      assert.ok(await sheetRail.locator('.rail-entry').count() < 30, 'Pages sheet retained too many rows');
      assert.equal(await sheetRail.locator('option').count(), 0, 'Pages sheet must not create per-page destination options');
      assert.ok(await sheetRail.locator('*').count() < 500, 'Pages sheet DOM is unbounded');
      assert.ok(await sheetRail.locator('.rail-entry').first().locator('*').count() < 30, 'Rail row DOM grows with document length');
    }
    await page.keyboard.press('Escape');
    await page.locator('header button[aria-label="Home"]:visible').first().click();
    await page.getByRole('button', { name: 'Close document', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Close document', exact: true }).click();
    await page.waitForFunction(() => window.__urls.created.length > 0 && window.__urls.created.every(url => window.__urls.revoked.includes(url)), null, { timeout: 30000 });
    assert.deepEqual(errors, []);
    console.log('PASS 200-page organizer, editor and URL lifecycle');
  } finally { await context.close(); }
}
async function backupRecovery() {
  for (const tool of ['sign', 'split']) {
    const firstRun = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    try {
      const route = await firstRun.newPage();
      await route.goto(`${appOrigin}/?tool=${tool}&lang=en`);
      await route.locator('.recovery-notice').getByRole('button', { name: 'Restore from backup' }).waitFor();
      await route.locator('.recovery-notice').getByRole('button', { name: 'Dismiss' }).click();
      await route.reload();
      assert.equal(await route.locator('.recovery-notice').count(), 0, 'Dismissed recovery notice returned');
    } finally { await firstRun.close(); }
  }
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { if (!sessionStorage.getItem('e2e-seeded')) { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); localStorage.setItem('pdf-toolbox.signature-consent', 'true'); sessionStorage.setItem('e2e-seeded', '1'); } });
    const page = await context.newPage(); await page.goto(appOrigin);
    async function settings() {
      const menu = page.locator('.header-compact');
      await menu.locator('summary').click();
      await menu.locator('.header-compact-menu').getByRole('button', { name: 'Settings and privacy', exact: true }).click();
      await menu.evaluate(el => { el.open = false; });
      return page.locator('dialog[open]');
    }
    let dialog = await settings();
    await dialog.getByLabel('Save in this browser').check();
    await page.keyboard.press('Escape');
    await openDemo(page, 'en'); await page.locator('[data-tour=sign-tab]').click();
    // Establish an older session and prevent its delayed autosave from hiding the race.
    await waitForAsync(page, async () => {
      if (!(await indexedDB.databases()).some(db => db.name === 'pdf-toolbox.storage.v1')) return false;
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('pdf-toolbox.storage.v1');
        req.onupgradeneeded = () => req.transaction.abort();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      try {
        if (!db.objectStoreNames.contains('data')) return false;
        const value = await new Promise((resolve, reject) => { const req = db.transaction('data').objectStore('data').get('session'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
        return value?.doc?.pages?.length > 0 && value.sigs.length === 0;
      } finally { db.close(); }
    }, 'the saved workspace');
    await page.evaluate(() => {
      window.__backupOriginalTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const tx = window.__backupOriginalTransaction.apply(this, args);
        if (args[1] === 'readwrite') tx.abort();
        return tx;
      };
    });
    await page.getByRole('button', { name: 'Use a sample signature' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('pdf-toolbox.signatures.v1') || '[]').length === 1);
    dialog = await settings();
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Backup local data' }).click()]);
    const contents = await readFile(await download.path());
    assert.equal(JSON.parse(contents).signatures.length, 1);
    assert.ok(JSON.parse(contents).session, 'Backup omitted the saved workspace');
    assert.equal(JSON.parse(contents).session.sigs.length, 0, 'Expected a stale session snapshot');
    await page.evaluate(() => { IDBDatabase.prototype.transaction = window.__backupOriginalTransaction; });
    // A signature-only merge must leave later active-document edits eligible for autosave.
    const mergeOnly = { ...JSON.parse(contents), session: null };
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(mergeOnly)) });
    await dialog.getByText('Import preview').waitFor();
    await dialog.getByLabel('Merge', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await page.locator('nav.tabs').getByRole('button', { name: 'Organize' }).click();
    await page.keyboard.press('Escape').catch(() => {}); await cards(page).first().hover(); await cards(page).first().getByRole('button', { name: 'Rotate right' }).click();
    await waitForAsync(page, async () => {
      const db = await new Promise((resolve, reject) => { const req = indexedDB.open('pdf-toolbox.storage.v1'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      try { const value = await new Promise((resolve, reject) => { const req = db.transaction('data').objectStore('data').get('session'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); return value?.doc?.pages?.[0]?.rot === 90; } finally { db.close(); }
    }, 'the edited workspace after merge');
    await page.reload();
    await page.getByText('Continue where you left off?').waitFor();
    await page.locator('.resume-card').getByRole('button', { name: 'Continue', exact: true }).click();
    assert.equal((await exportPdf(page, 'en')).getPage(0).getRotation().angle, 90, 'Merge lost a subsequent edit');
    await page.keyboard.press('Escape').catch(() => {}); await cards(page).first().hover(); await cards(page).first().getByRole('button', { name: 'Rotate left' }).click();
    dialog = await settings();
    // Replace saved data while editing must keep the document and undo history.
    await page.keyboard.press('Escape');
    await page.locator('nav.tabs').getByRole('button', { name: 'Organize' }).click();
    await page.keyboard.press('Escape').catch(() => {}); await cards(page).first().hover(); await cards(page).first().getByRole('button', { name: 'Rotate right' }).click();
    dialog = await settings();
    const altered = JSON.parse(contents);
    altered.session.doc.pages[0].rot = 180;
    altered.session.settings = { city: 'Porto', dateFmt: 'short' };
    altered.session.ink = { ...altered.session.ink, color: 'black' };
    // Abort the IndexedDB write after the restore has staged local changes.
    await delay(2000);
    const persisted = () => page.evaluate(async () => {
      const keys = ['pdf-toolbox.lang', 'pdf-toolbox.theme', 'pdf-toolbox.tours.v1', 'pdf-toolbox.dateCity', 'pdf-toolbox.dateFormat', 'pdf-toolbox.ink.v1', 'pdf-toolbox.signature-consent', 'pdf-toolbox.signatures.v1'];
      const local = Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]));
      const db = await new Promise((resolve, reject) => { const req = indexedDB.open('pdf-toolbox.storage.v1'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      const session = await new Promise((resolve, reject) => { const req = db.transaction('data').objectStore('data').get('session'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      db.close(); return JSON.stringify({ local, session });
    });
    const beforeFailure = await persisted();
    const invalidWorkspace = structuredClone(altered);
    invalidWorkspace.session.doc.pages[0].index = 999;
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(invalidWorkspace)) });
    await page.getByText('The backup is invalid, too large, or from an unknown version.').waitFor();
    assert.equal(await persisted(), beforeFailure, 'Invalid workspace changed persisted data');
    const failing = structuredClone(altered);
    failing.signatures = [];
    failing.preferences = { lang: 'en', theme: 'dark', city: 'Faro', dateFormat: 'short' };
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(failing)) });
    await dialog.getByLabel('Replace', { exact: true }).check();
    await page.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const tx = original.apply(this, args);
        if (args[1] === 'readwrite') { IDBDatabase.prototype.transaction = original; tx.abort(); }
        return tx;
      };
    });
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await page.getByText('Could not save or delete browser data. You can keep working.').waitFor();
    assert.equal(await persisted(), beforeFailure, 'Failed restore changed persisted data');
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(altered)) });
    await dialog.getByLabel('Replace', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    await page.getByText('Data restored.').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await cards(page).count(), 4, 'Replace discarded the active document');
    assert.equal(await page.locator('[data-tour=undo] button').first().isEnabled(), true, 'Replace discarded undo history');
    await page.locator('[data-tour=undo] button').first().click();
    assert.equal((await exportPdf(page, 'en')).getPage(0).getRotation().angle, 0, 'Undo after Replace failed');
    await waitForAsync(page, async () => {
      const db = await new Promise((resolve, reject) => { const req = indexedDB.open('pdf-toolbox.storage.v1'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      const value = await new Promise(resolve => { const req = db.transaction('data').objectStore('data').get('session'); req.onsuccess = () => resolve(req.result); }); db.close();
      return value?.settings?.city === 'Porto' && value.settings.dateFmt === 'short' && value.ink.color === 'black';
    }, 'the restored workspace settings');
    await delay(2200);
    await page.reload();
    await page.getByText('Continue where you left off?').waitFor();
    await page.locator('.resume-card').getByRole('button', { name: 'Continue', exact: true }).click();
    assert.equal((await exportPdf(page, 'en')).getPage(0).getRotation().angle, 180, 'Imported workspace was overwritten by autosave');
    // Replacing with no workspace must not silently save the active document again.
    await page.keyboard.press('Escape').catch(() => {}); await cards(page).first().hover(); await cards(page).first().getByRole('button', { name: 'Rotate right' }).click();
    dialog = await settings();
    const signatureOnly = { ...JSON.parse(contents), session: null };
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(signatureOnly)) });
    await dialog.getByLabel('Replace', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    assert.equal(await cards(page).count(), 4, 'Replace without a workspace discarded the active document');
    assert.equal(await page.locator('[data-tour=undo] button').first().isEnabled(), true, 'Replace without a workspace discarded undo history');
    await delay(2200);
    await page.reload();
    await page.locator('.header-compact summary').waitFor();
    assert.equal(await page.locator('.resume-card').count(), 0, 'Replace without a workspace resurrected the active document');
    dialog = await settings();
    await dialog.getByRole('button', { name: 'Delete everything stored in this browser' }).click();
    await dialog.locator('button.danger').click();
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: contents });
    await dialog.getByText('Import preview').waitFor();
    await dialog.getByLabel('Enable storage in this browser to restore').click(); await dialog.getByRole('button', { name: 'Import data' }).and(page.locator(':enabled')).waitFor();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    await page.getByText('Data restored.').waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('pdf-toolbox.signatures.v1') || '[]').length === 1);
    await page.keyboard.press('Escape'); await page.reload();
    dialog = await settings();
    await dialog.getByText('Signatures: 1', { exact: false }).waitFor();
    const base = JSON.parse(contents).signatures[0];
    const collection = prefix => Array.from({ length: 60 }, (_, i) => ({ ...base, id: `${prefix}-${i}` }));
    const file = signatures => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, signatures, preferences: {}, session: null })) });
    await page.locator('input[accept="application/json,.json"]').setInputFiles(file(collection('existing')));
    await dialog.getByLabel('Replace', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    await page.locator('input[accept="application/json,.json"]').setInputFiles(file(collection('incoming')));
    await dialog.getByLabel('Merge', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await dialog.getByText('Import preview').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pdf-toolbox.signatures.v1')).length), 120);
    const [afterMerge] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Backup local data' }).click()]);
    assert.equal(JSON.parse(await readFile(await afterMerge.path())).signatures.length, 120);
    // Hold the restore's IndexedDB read while another tab revokes consent.
    await page.locator('input[accept="application/json,.json"]').setInputFiles(file(collection('revoked')));
    await dialog.getByLabel('Replace', { exact: true }).check();
    await page.evaluate(() => {
      const original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const tx = original.apply(this, args);
        if (args[1] === 'readonly') {
          IDBDatabase.prototype.transaction = original;
          const setter = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete').set;
          Object.defineProperty(tx, 'oncomplete', { set(handler) { setter.call(tx, event => { window.__releaseBackupRead = () => handler.call(tx, event); }); } });
        }
        return tx;
      };
    });
    await dialog.getByRole('button', { name: 'Import data' }).click();
    await page.waitForFunction(() => typeof window.__releaseBackupRead === 'function');
    const other = await context.newPage();
    await other.goto(appOrigin);
    await other.evaluate(() => localStorage.removeItem('pdf-toolbox.storage.enabled'));
    await page.waitForFunction(() => !localStorage.getItem('pdf-toolbox.storage.enabled'));
    await page.evaluate(() => window.__releaseBackupRead());
    await page.getByText('Could not save or delete browser data. You can keep working.').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('pdf-toolbox.signatures.v1') || '[]').some(s => s.id.startsWith('revoked-'))), false);
    await other.close();
    console.log('PASS backup, clear and restore signatures');
  } finally { await context.close(); }
}
// F6/F7/F8: personal data detection with secure redaction, smart rename conflicts, receipts with PT fields and CSV.
async function textPdf(lines, size = 14) {
  const pdf = await PDFDocument.create(); const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont('Helvetica');
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 760 - i * 40, size, font }));
  return Buffer.from(await pdf.save());
}
async function outlineOf(bytes) {
  const { PDFArray, PDFHexString, PDFString, PDFRef } = await import('pdf-lib');
  const d = await PDFDocument.load(bytes);
  const refs = d.getPages().map(p => p.ref);
  const root = d.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  const walk = first => { const out = []; for (let ref = first; ref instanceof PDFRef;) { const dict = d.context.lookup(ref, PDFDict); const dest = dict.lookup(PDFName.of('Dest'), PDFArray); out.push({ title: dict.lookup(PDFName.of('Title')).decodeText(), page: refs.findIndex(r => r === dest.get(0)) + 1, children: walk(dict.get(PDFName.of('First'))) }); ref = dict.get(PDFName.of('Next')); } return out; };
  void PDFHexString; void PDFString;
  return root ? walk(root.get(PDFName.of('First'))) : [];
}
async function headingsPdf() {
  const pdf = await PDFDocument.create(); const font = await pdf.embedFont('Helvetica');
  for (let i = 1; i <= 3; i++) {
    const page = pdf.addPage([595, 842]);
    page.drawText(`Chapter ${i}`, { x: 50, y: 760, size: 28, font });
    for (let l = 0; l < 6; l++) page.drawText(`Body text line ${l} of chapter ${i} with ordinary words`, { x: 50, y: 700 - l * 18, size: 11, font });
  }
  return Buffer.from(await pdf.save());
}
async function formsOutlineSignatureWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin);
    // F11: create a text field and a checkbox, set properties, reorder tab order, export, flatten.
    {
      const page = await context.newPage(); await page.goto(appOrigin);
      await page.locator('input[type=file]').first().setInputFiles({ name: 'blank.pdf', mimeType: 'application/pdf', buffer: await textPdf(['Form page']) });
      await cards(page).first().waitFor({ timeout: 30000 });
      await page.locator('[data-tour=sign-tab]').click();
      await page.getByRole('radio', { name: 'Create form fields' }).click();
      const creator = page.locator('.form-creator');
      await creator.getByRole('button', { name: 'Text', exact: true }).click();
      await page.locator('.epage .overlay.can-place').first().click({ position: { x: 120, y: 150 } });
      await page.locator('.new-form-widget').first().waitFor();
      await creator.getByLabel('Default value').fill('Hello');
      await creator.getByLabel('Maximum characters').fill('12');
      await creator.getByLabel('Font size').fill('13');
      await creator.getByRole('button', { name: 'Checkbox', exact: true }).click();
      await page.locator('.epage .overlay.can-place').first().click({ position: { x: 300, y: 300 } });
      await page.locator('.new-form-widget').nth(1).waitFor();
      await creator.getByRole('button', { name: 'Date', exact: true }).click();
      await page.locator('.epage .overlay.can-place').first().click({ position: { x: 300, y: 400 } });
      await creator.getByRole('button', { name: 'Signature', exact: true }).click();
      await page.locator('.epage .overlay.can-place').first().click({ position: { x: 300, y: 500 } });
      await page.waitForFunction(() => document.querySelectorAll('.new-form-widget').length === 4);
      // Tab order: move the checkbox (field2) above the text field.
      await creator.getByRole('button', { name: 'Move up in order: field2' }).click();
      // Alignment: align field4 (signature) to field3 (date) on the left.
      await creator.getByRole('checkbox', { name: 'Check to align: field3' }).check();
      await creator.getByRole('checkbox', { name: 'Check to align: field4' }).check();
      await creator.getByRole('button', { name: 'Left', exact: true }).click();
      // Drag the text widget with the mouse: it moves and can be undone as a single step.
      const widget = page.locator('.new-form-widget[data-field=field1]');
      const before = await widget.boundingBox();
      await page.mouse.move(before.x + 10, before.y + 8); await page.mouse.down(); await page.mouse.move(before.x + 40, before.y + 38, { steps: 4 }); await page.mouse.up();
      const after = await widget.boundingBox();
      assert.ok(after.x > before.x + 15 && after.y > before.y + 15, 'dragging moves the widget');
      // A duplicate name is explained in place instead of only failing at export; fixing it clears the notice.
      await creator.getByRole('button', { name: 'Select field: field3' }).click();
      await creator.getByLabel('Name', { exact: true }).fill('field1');
      await creator.getByRole('alert').filter({ hasText: 'Two fields have the same name' }).waitFor();
      await creator.getByLabel('Name', { exact: true }).fill('field3');
      await page.waitForFunction(() => !document.querySelector('.form-creator [role=alert]'));
      let exported;
      const pdf = await exportPdf(page, 'en', 1, bytes => { exported = Buffer.from(bytes); });
      const form = pdf.getForm();
      assert.deepEqual(form.getFields().map(f => f.getName()), ['field2', 'field1', 'field3', 'field4']);
      const text = form.getTextField('field1');
      assert.equal(text.getText(), 'Hello'); assert.equal(text.getMaxLength(), 12); assert.ok(!text.isReadOnly());
      assert.equal(form.getField('field4').constructor.name, 'PDFSignature');
      const annots = pdf.getPage(0).node.Annots().asArray().map(r => pdf.context.lookup(r, PDFDict));
      assert.deepEqual(form.getFields().map(f => annots.indexOf(f.acroField.getWidgets()[0].dict)), [0, 1, 2, 3], 'annotation order is the tab order');
      const xs = form.getFields().slice(2).map(f => Math.round(f.acroField.getWidgets()[0].getRectangle().x));
      assert.equal(xs[0], xs[1], 'aligned fields share the left edge');
      // Fillable: fill and save.
      form.getTextField('field1').setText('Filled'); form.getCheckBox('field2').check();
      assert.ok((await pdf.save()).length > 0);
      // Flatten option removes the widgets.
      await creator.getByLabel('Flatten fields on export').check();
      const flat = await exportPdf(page, 'en', 1);
      assert.equal(flat.getForm().getFields().length, 0, 'flattened export has no fields');
      await page.close();
    }
    // F12: outline edit survives reorder.
    {
      const page = await context.newPage(); await page.goto(appOrigin);
      await page.locator('input[type=file]').first().setInputFiles({ name: 'chapters.pdf', mimeType: 'application/pdf', buffer: await headingsPdf() });
      await cards(page).nth(2).waitFor({ timeout: 30000 });
      await desktopAction(page, 'Bookmarks (outline)');
      const dialog = page.locator('dialog[open]');
      await dialog.getByRole('button', { name: 'Generate from headings' }).click();
      await dialog.locator('.outline-row').nth(2).waitFor({ timeout: 30000 });
      assert.deepEqual(await dialog.locator('.outline-row input').evaluateAll(els => els.map(e => e.value)), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
      await dialog.getByRole('button', { name: 'Indent: Chapter 2' }).click();
      assert.equal(await dialog.locator('.outline-row').nth(1).getAttribute('data-depth'), '1');
      await dialog.getByRole('textbox', { name: 'Bookmark: Chapter 3' }).fill('Last chapter');
      await dialog.getByRole('combobox', { name: 'Target page: Last chapter' }).selectOption({ index: 2 });
      await dialog.getByRole('textbox', { name: 'New bookmark title' }).fill('Appendix');
      await dialog.getByRole('button', { name: 'Add bookmark', exact: true }).click();
      await dialog.getByRole('button', { name: 'Delete: Appendix' }).click();
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await desktopAction(page, 'Reverse');
      await exportPdf(page, 'en', 3, bytes => { page.__outline = Buffer.from(bytes); });
      assert.deepEqual(await outlineOf(page.__outline), [
        { title: 'Chapter 1', page: 3, children: [{ title: 'Chapter 2', page: 2, children: [] }] },
        { title: 'Last chapter', page: 1, children: [] }]);
      await page.close();
    }
    // F13: verify a signed PDF, a tampered copy and a copy edited after signing.
    {
      const signed = makeSignedPdf();
      const page = await context.newPage(); await page.goto(appOrigin);
      await page.locator('input[type=file]').first().setInputFiles({ name: 'plain.pdf', mimeType: 'application/pdf', buffer: await textPdf(['Plain']) });
      await cards(page).first().waitFor({ timeout: 30000 });
      await desktopAction(page, 'Verify digital signatures');
      const dialog = page.locator('dialog[open]');
      assert.ok((await dialog.textContent()).includes('NOT validated'), 'trust chain notice');
      const input = dialog.locator('input[type=file]');
      const check = async (name, bytes) => { await input.setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) }); const file = dialog.locator('.sig-file', { hasText: name }); await file.locator('.sig-report').waitFor(); return file.locator('.sig-report'); };
      const ok = await check('signed.pdf', signed.pdf);
      assert.equal(await ok.getAttribute('data-status'), 'valid');
      assert.equal(await ok.getAttribute('data-modified'), 'false');
      const text = await ok.textContent();
      assert.ok(text.includes('Signature intact') && text.includes('Ana Teste') && text.includes('Test CA') && text.includes('Self-signed'), text);
      const bad = await check('tampered.pdf', tamperPdf(signed.pdf));
      assert.equal(await bad.getAttribute('data-status'), 'invalid');
      assert.ok((await bad.textContent()).includes('Invalid signature'));
      const edited = await check('edited.pdf', appendAfterSigning(signed.pdf));
      assert.equal(await edited.getAttribute('data-modified'), 'true');
      assert.ok((await edited.textContent()).includes('modified after signing'));
      assert.ok((await dialog.locator('.sig-file', { hasText: 'plain.pdf' }).textContent()).includes('No digital signatures'));
      await page.close();
    }
    assert.deepEqual(external, [], 'forms/outline/signature workflow requested external resources');
    console.log('PASS forms creation, outline editing and signature verification');
  } finally { await context.close(); }
}

async function personalDataWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const external = watchRequests(context, appOrigin), page = await context.newPage(); await page.goto(appOrigin);
    const lines = ['NIF: 123456789', 'IBAN: PT50 0002 0123 1234 5678 9015 4', 'Email: ana@example.pt', 'Ordinary line stays visible'];
    await page.locator('input[type=file]').first().setInputFiles({ name: 'personal.pdf', mimeType: 'application/pdf', buffer: await textPdf(lines) });
    await cards(page).first().waitFor({ timeout: 30000 });
    await desktopAction(page, 'Detect personal data');
    const dialog = page.locator('dialog[open]').last();
    await dialog.getByRole('button', { name: 'Analyze', exact: true }).click();
    const items = dialog.locator('.pd-list li');
    await items.nth(2).waitFor({ timeout: 60000 });
    const listed = await items.allTextContents();
    assert.equal(listed.length, 3, listed.join('|'));
    assert.ok(listed.some(t => t.includes('NIF') && t.includes('123456789') && t.includes('Check digits valid')), 'NIF detection');
    assert.ok(listed.some(t => t.includes('IBAN') && t.includes('PT50 0002 0123 1234 5678 9015 4')), 'IBAN detection');
    assert.ok(listed.some(t => t.includes('Email') && t.includes('ana@example.pt')), 'email detection');
    // Redact only NIF and IBAN: the email stays out of the selection.
    await items.filter({ hasText: 'ana@example.pt' }).getByRole('checkbox').uncheck();
    await dialog.getByRole('button', { name: 'Redact 2 selected', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 10000 });
    assert.equal(await page.locator('.redacted').count(), 1, 'page shows the redaction marker');
    // Export: the page must be an image, with no trace of the original text, and the boxes must be black.
    let exported;
    await exportPdf(page, 'en', 1, bytes => { exported = Buffer.from(bytes); });
    const raw = exported.toString('latin1');
    for (const secret of ['123456789', 'PT50', 'ana@example', 'Ordinary']) assert.ok(!raw.includes(secret), `exported file leaks ${secret}`);
    assert.ok(!raw.includes('/Font'), 'exported page keeps no text fonts');
    const out = await PDFDocument.load(exported);
    const xobjects = out.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    const image = out.context.lookup(xobjects.entries()[0][1]);
    assert.equal(image.dict.get(PDFName.of('Filter')).toString(), '/DCTDecode');
    const jpeg = image.getContents().toString('base64');
    const dark = await page.evaluate(async b64 => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'image/jpeg' }));
      const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
      const k = bitmap.width / 595;
      const mean = (x0, y0, x1, y1) => { const d = ctx.getImageData(Math.round(x0 * k), Math.round(y0 * k), Math.round((x1 - x0) * k), Math.round((y1 - y0) * k)).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3; return s / (d.length / 4); };
      // Display y of a baseline at pdf y: 842 - y; sample the glyph body just above it. Lines are at pdf y 760, 720, 680, 640.
      return { nif: mean(95, 842 - 760 - 9, 140, 842 - 760 - 1), iban: mean(95, 842 - 720 - 9, 240, 842 - 720 - 1), email: mean(95, 842 - 680 - 9, 160, 842 - 680 - 1) };
    }, jpeg);
    assert.ok(dark.nif < 30, `NIF box must be black, mean ${dark.nif}`);
    assert.ok(dark.iban < 30, `IBAN box must be black, mean ${dark.iban}`);
    assert.ok(dark.email > 150, `unselected email stays visible, mean ${dark.email}`);
    assert.deepEqual(external, [], 'personal data requested external resources');
    console.log('PASS personal data detection, redaction and exported pixels');
  } finally { await context.close(); }
}
async function renameConflictWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'base.pdf', mimeType: 'application/pdf', buffer: await textPdf(['Ordinary']) });
    await cards(page).first().waitFor({ timeout: 30000 });
    await desktopAction(page, 'Rename PDFs');
    const dialog = page.locator('dialog[open]').last();
    const doc = await textPdf(['Fatura', 'N.º: FT-1', 'Data 5 de março de 2024']);
    const protectedBytes = Buffer.from((await readFile('src/lib/sources.test.ts', 'utf8')).match(/const bytes = \(\) => Uint8Array\.from\(atob\(\s*'([^']+)'/)[1], 'base64');
    await dialog.locator('input[type=file]').setInputFiles([{ name: 'a.pdf', mimeType: 'application/pdf', buffer: doc }, { name: 'b.pdf', mimeType: 'application/pdf', buffer: doc }, { name: 'locked.pdf', mimeType: 'application/pdf', buffer: protectedBytes }]);
    await dialog.getByRole('button', { name: 'Analyze', exact: true }).click();
    const password = page.locator('dialog[open]').last();
    await password.getByLabel('Password', { exact: true }).fill('secret');
    await password.getByRole('button', { name: 'Open', exact: true }).click();
    const rows = dialog.locator('.rename-preview li');
    await rows.nth(2).waitFor({ timeout: 60000 });
    assert.equal(await rows.nth(0).locator('input').inputValue(), 'Fatura_2024-03-05_FT-1');
    assert.equal(await rows.nth(1).locator('input').inputValue(), 'Fatura_2024-03-05_FT-1 (2)');
    assert.match(await rows.nth(1).innerText(), /Duplicate name: becomes Fatura_2024-03-05_FT-1 \(2\)\.pdf/);
    await dialog.getByLabel('If two files get the same name').selectOption('skip');
    assert.match(await rows.nth(1).innerText(), /will not be downloaded/);
    await dialog.getByLabel('If two files get the same name').selectOption('original');
    assert.equal(await rows.nth(1).locator('input').inputValue(), 'b');
    await dialog.getByLabel('Ready-made templates').selectOption('{seq}_{tipo}_{data}');
    assert.equal(await rows.nth(0).locator('input').inputValue(), '001_Fatura_2024-03-05');
    await rows.nth(0).locator('input').fill('Custom name');
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').last().getByRole('button', { name: 'Download', exact: true }).click()]);
    const zip = unzipSync(new Uint8Array(await readFile(await download.path())));
    assert.ok(Object.keys(zip).includes('Custom name.pdf') && Object.keys(zip).includes('002_Fatura_2024-03-05.pdf'), Object.keys(zip).join(','));
    console.log('PASS smart rename template, conflicts and password');
  } finally { await context.close(); }
}
async function receiptsPortugueseWorkflow() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  try {
    await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
    const page = await context.newPage(); await page.goto(appOrigin);
    await page.locator('.catalog-card').filter({ has: page.getByText('Organize receipts and invoices', { exact: true }) }).first().click();
    const dialog = page.locator('dialog[open]').first();
    const receipt = await textPdf(['Papelaria Central, Lda.', 'Fatura FT 2024/123', 'Contribuinte 123456789', 'ATCUD: ABCD1234-123', 'Data: 05/03/2024', 'Total IVA: 2,30 EUR', 'Total a pagar: 12,30 EUR'], 12);
    const protectedBytes = Buffer.from((await readFile('src/lib/sources.test.ts', 'utf8')).match(/const bytes = \(\) => Uint8Array\.from\(atob\(\s*'([^']+)'/)[1], 'base64');
    await dialog.locator('input[type=file]').first().setInputFiles([{ name: 'loja.pdf', mimeType: 'application/pdf', buffer: receipt }, { name: 'locked.pdf', mimeType: 'application/pdf', buffer: protectedBytes }]);
    await dialog.getByRole('button', { name: 'Analyze', exact: true }).click();
    const password = page.locator('dialog[open]').last();
    await password.getByLabel('Password', { exact: true }).fill('secret');
    await password.getByRole('button', { name: 'Open', exact: true }).click();
    const value = async label => dialog.getByLabel(`loja.pdf ${label}`, { exact: true }).inputValue();
    await dialog.getByLabel('loja.pdf Total', { exact: true }).waitFor({ timeout: 60000 });
    assert.equal(await value('Merchant'), 'Papelaria Central, Lda.');
    assert.equal(await value('Date'), '2024-03-05');
    assert.equal(await value('Total'), '12,30');
    assert.equal(await value('VAT'), '2,30');
    assert.equal(await value('ATCUD'), 'ABCD1234-123');
    assert.equal(await value('NIF'), '123456789');
    // The AT QR payload (pasted, since this browser build has no bundled decoder) overrides guessed fields.
    const qr = dialog.getByLabel('loja.pdf QR code (AT)', { exact: true });
    await qr.fill('A:123456789*B:999999990*C:PT*D:FT*E:N*F:20240305*G:FT 2024/123*H:ABCD1234-123*I1:PT*N:2.30*O:12.30*Q:AbCd*R:1234');
    assert.equal(await value('Number'), 'FT 2024/123');
    assert.equal(await value('Total'), '12.30');
    await qr.fill('A:1*G:x');
    await dialog.getByRole('alert').filter({ hasText: 'Invalid AT QR content' }).waitFor();
    // Password-protected PDFs cannot be merged, but CSV works.
    await dialog.getByRole('button', { name: 'Download merged PDF' }).click();
    await dialog.getByRole('alert').filter({ hasText: 'cannot be merged' }).waitFor({ timeout: 30000 });
    await dialog.getByRole('button', { name: 'Download CSV' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').last().getByRole('button', { name: 'Download', exact: true }).click()]);
    const csv = (await readFile(await download.path(), 'utf8'));
    assert.ok(csv.startsWith('﻿'), 'BOM');
    const [header, ...records] = csv.trim().split('\r\n');
    assert.equal(header, '"File";"Merchant";"Date";"Total";"VAT";"Currency";"Number";"ATCUD";"NIF"');
    assert.ok(records.some(r => r.includes('"Papelaria Central, Lda.";"2024-03-05";"12.30";"2.30";"EUR";"FT 2024/123";"ABCD1234-123";"123456789"')), records.join('\n'));
    console.log('PASS receipts PT fields, QR payload, password and CSV');
  } finally { await context.close(); }
}
async function languagePrecedence() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const page = await context.newPage();
    await page.goto(`${appOrigin}/?lang=pt&example=1#test`);
    await page.waitForFunction(() => document.documentElement.lang === 'pt-PT');
    await preferences(page, 'pt', 'en');
    assert.equal(new URL(page.url()).searchParams.get('lang'), 'en');
    assert.equal(new URL(page.url()).searchParams.get('example'), '1');
    assert.equal(new URL(page.url()).hash, '#test');
    await page.reload();
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    await page.goto(`${appOrigin}/?lang=pt`);
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await page.evaluate(() => localStorage.getItem('pdf-toolbox.lang')), 'en');
    console.log('PASS language preference precedence');
  } finally { await context.close(); }
}
async function translationWorkflow() {
  const context = await browser.newContext();
  try {
    const external = watchRequests(context, appOrigin); const page = await context.newPage();
    await page.goto(appOrigin);
    await page.evaluate(() => localStorage.setItem('pdf-toolbox.lang', 'en'));
    await page.reload();
    await page.locator('header').waitFor({ state: 'visible' });
    const menu = page.locator('.header-compact:visible');
    await menu.locator('summary').click();
    await menu.getByRole('button', { name: 'Settings and privacy', exact: true }).click();
    const section = page.getByRole('region', { name: 'Translation packs' });
    for (const direction of ['Portuguese → English', 'English → Portuguese']) {
      const row = section.locator('.translation-pack').filter({ hasText: direction });
      await row.getByRole('button', { name: 'Download', exact: true }).click();
      await row.getByText('Available', { exact: false }).waitFor({ timeout: 120000 });
    }
    const row = section.locator('.translation-pack').filter({ hasText: 'Portuguese → English' });
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.getByText('Not downloaded', { exact: false }).waitFor();
    // A pending pack download must not recreate files after the user clears storage.
    let releaseDownload;
    let downloadStarted;
    const downloadGate = new Promise(resolve => { releaseDownload = resolve; });
    const requestStarted = new Promise(resolve => { downloadStarted = resolve; });
    await page.route('**/translation-models/pten/**', async route => {
      downloadStarted();
      await downloadGate;
      await route.continue().catch(() => {});
    });
    await row.getByRole('button', { name: 'Download', exact: true }).click();
    await requestStarted;
    const settings = page.locator('dialog[open]');
    await settings.getByRole('button', { name: 'Delete everything stored in this browser' }).click();
    await settings.locator('button.danger').click();
    releaseDownload();
    await row.getByText('Not downloaded', { exact: false }).waitFor();
    await section.locator('.translation-pack').filter({ hasText: 'English → Portuguese' }).getByText('Not downloaded', { exact: false }).waitFor();
    await page.waitForFunction(async () => (await (await caches.open('translation-packs-v1')).keys()).length === 0);
    await page.unroute('**/translation-models/pten/**');
    await page.goto(`${appOrigin}/?tool=translate&lang=en`);
    const pdf = await PDFDocument.create(); const pdfPage = pdf.addPage([600, 400]);
    for (const [i, [left, right]] of [
      ['The buyer agrees', 'The seller must'],
      ['to pay within', 'deliver the goods'],
      ['thirty days.', 'before Friday.'],
    ].entries()) {
      pdfPage.drawText(left, { x: 40, y: 330 - i * 14, size: 12 });
      pdfPage.drawText(right, { x: 300, y: 330 - i * 14, size: 12 });
    }
    await page.locator('input[type=file]').first().setInputFiles({ name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Translate', exact: true }).click();
    await dialog.getByText('Download the translation pack to this browser first.').waitFor({ timeout: 120000 });
    // Hold the first model request so cancellation is observable and deterministic.
    let releaseModel, modelRequested;
    const modelGate = new Promise(resolve => { releaseModel = resolve; });
    const modelRequest = new Promise(resolve => { modelRequested = resolve; });
    await page.route('**/translation-models/enpt/**', async route => {
      modelRequested();
      await modelGate;
      await route.continue().catch(() => {});
    });
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    await modelRequest;
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    releaseModel();
    await dialog.getByText('Processing cancelled.', { exact: true }).last().waitFor();
    assert.equal(await dialog.getByText('Download the translation pack to this browser first.').count(), 0);
    assert.equal(await dialog.locator('.translation-pair').count(), 0);
    await page.unroute('**/translation-models/enpt/**');
    await dialog.getByRole('button', { name: 'Translate', exact: true }).click();
    await dialog.getByText('Download the translation pack to this browser first.').waitFor({ timeout: 120000 });
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    const pair = dialog.locator('.translation-pair').first(); await pair.waitFor({ timeout: 180000 });
    const original = await pair.locator('p').nth(0).innerText(); const translated = await pair.locator('p').nth(1).innerText();
    assert.equal(original, 'The buyer agrees to pay within thirty days.');
    assert.equal(await dialog.locator('.translation-pair').nth(1).locator('p').nth(0).innerText(), 'The seller must deliver the goods before Friday.');
    assert.ok(translated.trim()); assert.notEqual(translated.trim(), original.trim());
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    const download = await downloadPromise; assert.equal(download.suggestedFilename(), 'contract (translated PT).docx');
    assert.ok((await readFile(await download.path())).length > 100);
    // Packs and app resources are installed; now verify the actual workflow offline.
    await dialog.getByRole('button', { name: 'Process another' }).click();
    await context.setOffline(true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    await dialog.getByRole('button', { name: 'Translate', exact: true }).click();
    const offlinePair = dialog.locator('.translation-pair').first();
    await offlinePair.waitFor({ timeout: 180000 });
    const offlineOriginal = await offlinePair.locator('p').nth(0).innerText();
    const offlineTranslation = await offlinePair.locator('p').nth(1).innerText();
    assert.ok(offlineTranslation.trim()); assert.notEqual(offlineTranslation.trim(), offlineOriginal.trim());
    const offlineDownloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download', exact: true }).click();
    const offlineDownload = await offlineDownloadPromise;
    assert.equal(offlineDownload.suggestedFilename(), 'contract (translated PT).docx');
    assert.ok((await readFile(await offlineDownload.path())).length > 100);
    assert.deepEqual(external, [], 'Translation requested external resources');

    console.log('PASS offline translation packs and engine');
  } finally { await context.close(); }
}
try {
  let reuse = process.env.E2E_REUSE_DIST === '1';
  const savedPorts = reuse ? JSON.parse(await readFile(resolve('dist', 'e2e-origins.json'), 'utf8').catch(() => '{"appPort":4173,"sitePort":10092}')) : null;
  if (reuse && !(await portAvailable(savedPorts.appPort))) {
    console.warn('Saved app port is busy; rebuilding with fresh origins.');
    reuse = false;
  }
  server = await staticSite();
  try {
    await new Promise((ok, fail) => { server.once('error', fail); server.listen(reuse ? savedPorts.sitePort : 0, 'localhost', ok); });
  } catch (error) {
    if (!reuse || error.code !== 'EADDRINUSE') throw error;
    console.warn('Saved site port is busy; rebuilding with fresh origins.');
    reuse = false;
    server = await staticSite();
    await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, 'localhost', ok); });
  }
  const sitePort = server.address().port;
  const appPort = reuse ? savedPorts.appPort : await availablePort();
  appOrigin = `http://localhost:${appPort}`;
  siteOrigin = `http://localhost:${sitePort}`;
  env = { ...process.env, VITE_LOCAL_PREVIEW: 'true', VITE_SITE_URL: siteOrigin, VITE_APP_ORIGIN: appOrigin, VITE_ADS_ENABLED: 'false' };
  await mkdir(screens, { recursive: true });
  await mkdir(baselines, { recursive: true });
  if (process.env.UPDATE_BASELINES !== '1' && !(await readdir(baselines)).some(name => name.endsWith('.png'))) {
    visualBaselinesAvailable = false;
    console.warn('SKIP visual comparisons: no baselines present; run UPDATE_BASELINES=1 npm run test:e2e to create them.');
  }
  if (!reuse) {
    await command(['npm', 'run', 'build']);
    // The site config enforces HTTPS in production mode; e2e mode allows local HTTP origins.
    await command(['npm', 'run', 'build:site', '--', '--mode', 'e2e']);
    await writeFile(resolve('dist', 'e2e-origins.json'), JSON.stringify({ appPort, sitePort }));
  }
  const preview = command(['node', 'node_modules/vite/bin/vite.js', 'preview', '--config', 'e2e/preview.config.mjs', '--host', 'localhost', '--port', String(appPort), '--strictPort'], { background: true });
  await Promise.all([ready(appOrigin, preview), ready(siteOrigin)]);
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const auditSuite = audits({ browser, appOrigin, siteOrigin, cards, openDemo, openHelp, labels, enterSign, textPdf, desktopAction });
  if (process.env.E2E_ONLY) {
    const only = { translationWorkflow, securityAndOffline, seoChecks, matrix, a11yAudit: auditSuite.a11yAudit, perfAudit: auditSuite.perfAudit, formsOutlineSignatureWorkflow, personalDataWorkflow, renameConflictWorkflow, receiptsPortugueseWorkflow };
    for (const name of process.env.E2E_ONLY.split(',')) await only[name]();
  } else {
  await translationWorkflow(); await heicWorkflow(); await heicDevelopmentImport(); await heicWorkerFailure(); await heicErrorRecovery(); await heicPrimaryChoice(); await heicCollectionCancelAndLicense(); await heicSiteResources(); await heicOtherWorkflows(); await heicFirstFrameFallback(); await heicMixedImport(); await heicReceiptCancellation(); await controlRegression(); await languagePrecedence(); await backupRecovery(); await matrix(); await largeDocumentAndPerformance(); await workflows(); await mergeWorkflow(); await batchWorkflow(); await reviewWorkflows(); await duplicateConfidenceAndMarks(); await duplicateEditedPreview(); await protectedReviewRemoval(); await photoScanLanguage(); await idCopyProcessingLock(); await conversionWorkflows(); await docxVisibleImagesWorkflow(); await keyboardEditorWorkflow(); await keyboardEditorWorkflow(true); await mobileTouchWorkflow(); await groupedToolbarWorkflows(); await groupedToolbarViewportRegression();
  await existingTextWorkflow(); await focusedWorkflows(); await personalDataWorkflow(); await renameConflictWorkflow(); await receiptsPortugueseWorkflow(); await formsOutlineSignatureWorkflow(); await seoChecks(); await securityAndOffline();
  await auditSuite.a11yAudit(); await auditSuite.perfAudit();
  }
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  if (browser) await browser.close();
  for (const child of children) { child.kill('SIGTERM'); await new Promise(ok => { if (child.exitCode !== null) ok(); else { child.once('exit', ok); setTimeout(ok, 3000).unref(); } }); }
  if (server) await new Promise(ok => server.close(ok));
}
