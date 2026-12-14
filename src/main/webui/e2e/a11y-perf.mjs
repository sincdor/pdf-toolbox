// P14 (WCAG 2.2 AA audit with axe-core) and P15 (interaction latency and heap budgets).
// Loaded by run.mjs, which passes its helpers in `h` once servers and the browser exist.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PDFDocument } from 'pdf-lib';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// Budgets (ms) for the INP-like latency of one interaction (input to next paint).
export const BUDGET = { desktop: 200, throttled: 500 };
// Heap budgets (bytes): after closing, retained memory over the empty-app baseline.
export const HEAP = { retained: 30 * 1024 * 1024, cycleDrift: 12 * 1024 * 1024 };

export function audits(h) {
  const { browser, cards, openDemo, openHelp, labels } = h;
  const origin = () => h.appOrigin;
  const site = () => h.siteOrigin;
  const violations = [];
  const report = { scans: 0, states: [], excluded: [], keyboard: [], perf: {} };
  let axeSource;

  async function scan(page, state, cfg) {
    axeSource ??= await readFile(resolve('node_modules/axe-core/axe.min.js'), 'utf8');
    if (!await page.evaluate(() => typeof window.axe !== 'undefined')) await page.addScriptTag({ content: axeSource });
    // Let entry animations finish so opacity does not skew contrast results.
    await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))]));
    await page.waitForTimeout(120);
    const result = await page.evaluate(tags => window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }), TAGS);
    report.scans++;
    const label = `${cfg} | ${state}`;
    report.states.push(label);
    for (const v of result.violations) {
      if (!['serious', 'critical'].includes(v.impact)) continue;
      if (process.env.A11Y_VERBOSE) console.log(`VIOL ${label} :: ${v.id} :: ${v.nodes.slice(0,3).map(n=>n.target.join(' ')+' '+(n.any[0]?.message??'').slice(0,120)).join(' ;; ')}`);
      violations.push(`${label} :: ${v.id} (${v.impact}) ${v.help} :: ${v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' ' + (n.any[0]?.message ?? n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 160)).join(' ;; ')}`);
    }
  }
  async function guard(page, state, cfg, fn) {
    // A failing scenario step is a test failure, not a skipped state.
    try { await fn(); } catch (e) { if (process.env.A11Y_VERBOSE) console.log(`SCEN ${cfg} | ${state} :: ${String(e.message).split('\n')[0]}`); violations.push(`${cfg} | ${state} :: SCENARIO ERROR ${String(e.message).split('\n')[0]}`); return false; }
    return true;
  }

  async function settle(page) { await page.waitForTimeout(350); }
  async function closeDialogs(page) {
    for (let i = 0; i < 4 && await page.locator('dialog[open]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  }
  async function freshDemo(page, lang) {
    await page.goto(origin()); await openDemo(page, lang);
  }
  // Header settings entry for desktop, compact and phone layouts.
  async function openSettings(page, lang) {
    await page.locator('header').waitFor({ state: 'visible' });
    const name = labels[lang].settings;
    const compact = page.locator('.header-compact:visible'), mobile = page.locator('.mobile-more:visible');
    if (await compact.count()) { await compact.locator('summary').click(); await compact.getByRole('button', { name, exact: true }).click(); }
    else if (await mobile.count()) { await mobile.locator('summary').click(); await mobile.locator('.mobile-more-menu').getByRole('button', { name, exact: true }).click(); }
    else await page.getByRole('button', { name, exact: true }).first().click();
    await page.locator('dialog[open]').waitFor();
  }

  async function auditApp(lang, theme, mobile) {
    const cfg = `app ${lang}/${theme}/${mobile ? '390' : '1366'}`;
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1366, height: 800 };
    const context = await browser.newContext({ viewport, colorScheme: theme, bypassCSP: true, acceptDownloads: true, hasTouch: mobile, isMobile: mobile });
    const init = (seenTours) => context.addInitScript(([lang, theme, tours]) => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.theme', theme); if (tours) localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, [lang, theme, seenTours]);
    try {
      await init(true);
      const page = await context.newPage();
      page.on('pageerror', e => { if (process.env.A11Y_VERBOSE) console.log(`SCEN ${cfg} :: page error ${e.message}`); violations.push(`${cfg} :: page error ${e.message}`); });
      // Home (empty workspace).
      await page.goto(origin()); await page.locator('header').waitFor({ state: 'visible' });
      await scan(page, 'home', cfg);
      // Settings dialog and help menu / shortcuts.
      if (await guard(page, 'settings', cfg, () => openSettings(page, lang))) { await scan(page, 'settings dialog', cfg); await closeDialogs(page); }
      if (await guard(page, 'help', cfg, () => openHelp(page, lang))) { await scan(page, 'help menu', cfg); await page.keyboard.press('Escape'); }
      if (!mobile && await guard(page, 'shortcuts', cfg, async () => { await page.locator('body').click({ position: { x: 5, y: 400 } }); await page.keyboard.press('Shift+?'); await page.locator('dialog[open]').waitFor({ timeout: 3000 }); })) { await scan(page, 'shortcuts dialog', cfg); await closeDialogs(page); }
      // Merge and compare dialogs open from the home screen and header.
      if (await guard(page, 'merge dialog', cfg, async () => { await page.goto(`${origin()}?tool=merge`); await page.locator('.feature.id-feature').first().click(); await page.locator('dialog[open]').waitFor({ timeout: 5000 }); })) { await scan(page, 'merge dialog', cfg); await closeDialogs(page); }
      await page.goto(origin()); await page.locator('header').waitFor({ state: 'visible' });
      for (const [state, re] of [['compare dialog', /^(Compare PDFs|Comparar PDFs)$/]]) {
        if (await guard(page, state, cfg, async () => {
          const direct = page.getByRole('button', { name: re }).and(page.locator(':visible')).first();
          if (!await direct.count()) {
            const compact = page.locator('.header-compact:visible, .mobile-more:visible').first();
            await compact.locator('summary').click();
          }
          await page.getByRole('button', { name: re }).and(page.locator(':visible')).first().click();
          await page.locator('dialog[open]').waitFor({ timeout: 5000 });
        })) { await scan(page, state, cfg); await closeDialogs(page); } else await page.goto(origin());
      }
      // Organizer.
      await openDemo(page, lang);
      await scan(page, 'organizer', cfg);
      await cards(page).first().click();
      await scan(page, 'organizer with selection', cfg);
      await crawlDialogs(page, lang, mobile, cfg);
      await freshDemo(page, lang);
      // Header export (organizer): options and finished state.
      if (await guard(page, 'export', cfg, async () => { await page.locator('header [data-tour=export]').click(); await page.locator('dialog[open]').waitFor(); })) {
        await scan(page, 'export dialog', cfg);
        if (await guard(page, 'export done', cfg, async () => { await page.locator('dialog[open]').getByRole('button', { name: labels[lang].export, exact: true }).click(); await page.locator('dialog[open]').getByRole('button', { name: labels[lang].download, exact: true }).waitFor({ timeout: 60000 }); })) await scan(page, 'export finished', cfg);
        await closeDialogs(page);
      }
      // Sign editor.
      await h.enterSign(page, lang);
      await scan(page, 'sign editor with placement', cfg);
      const toggle = page.locator('.sheet-toggle');
      if (mobile && await toggle.isVisible()) {
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
        await page.locator('dialog[open]').waitFor().catch(() => {});
        await scan(page, 'sign tools sheet', cfg);
        await closeDialogs(page);
        if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
      }
      await crawlSignTools(page, lang, mobile, cfg);
      await closeDialogs(page);
      // Tours need a context where they have not been marked as seen.
      await tourScan(lang, theme, viewport, mobile, cfg);
      // Workflows with their own fixtures.
      await specialDialogs(lang, theme, viewport, mobile, cfg);
    } finally { await context.close(); }
  }

  // Open every toolbar / "More" action and scan whatever it opens.
  async function crawlDialogs(page, lang, mobile, cfg) {
    if (!mobile) {
      const toolbar = page.locator('.grouped-toolbar:visible');
      const groups = await toolbar.locator(':scope > .toolbar-menu-wrap > button').count();
      for (let g = 0; g < groups; g++) {
        const btn = () => toolbar.locator(':scope > .toolbar-menu-wrap > button').nth(g);
        await btn().click();
        const items = toolbar.getByRole('menuitem');
        const names = await items.evaluateAll(els => els.map(e => [e.getAttribute('aria-label') || e.textContent, e.getAttribute('aria-disabled') === 'true']));
        await scan(page, `toolbar menu ${g}`, cfg);
        await page.keyboard.press('Escape');
        for (let j = 0; j < names.length; j++) {
          const [name, disabled] = names[j];
          if (disabled) continue;
          const state = `toolbar ${g}/${name}`;
          let opened = false;
          const ok = await guard(page, state, cfg, async () => {
            await btn().click(); await toolbar.getByRole('menuitem').nth(j).click(); await settle(page);
            opened = await page.locator('dialog[open]').count() > 0;
          });
          if (!ok) { await freshDemo(page, lang); continue; }
          await scan(page, opened ? `dialog ${name}` : `inline ${name}`, cfg);
          await closeDialogs(page);
          if (!opened || await cards(page).count() !== 4) await freshDemo(page, lang);
        }
      }
    } else {
      const more = page.locator('.organizer-phone-actions').getByRole('button', { name: lang === 'pt' ? 'Mais' : 'More', exact: true });
      await more.click();
      const names = await page.locator('.organizer-more-menu button').evaluateAll(els => els.map(e => [e.getAttribute('aria-label') || e.textContent.trim(), e.disabled]));
      await scan(page, 'organizer more sheet', cfg);
      await closeDialogs(page);
      for (let k = 0; k < names.length; k++) {
        const [name, disabled] = names[k];
        if (disabled) continue;
        let opened = false;
        const ok = await guard(page, `more/${name}`, cfg, async () => {
          await more.click(); await page.locator('.organizer-more-menu button').nth(k).click(); await settle(page);
          opened = await page.locator('dialog[open]').count() > 0;
        });
        if (!ok) { await freshDemo(page, lang); continue; }
        await scan(page, opened ? `dialog ${name}` : `inline ${name}`, cfg);
        await closeDialogs(page);
        if (!opened || await cards(page).count() !== 4) await freshDemo(page, lang);
      }
    }
  }

  // Each sign tool shows a different sidebar panel.
  async function crawlSignTools(page, lang, mobile, cfg) {
    // On phones, choosing a tool opens its options in a modal sheet, which Escape closes.
    await closeDialogs(page);
    const names = await page.locator('.tool-picker [role=radio]:visible').evaluateAll(els => els.map(e => e.textContent.trim()));
    for (let i = 0; i < names.length; i++) {
      await guard(page, `tool ${names[i]}`, cfg, async () => { await closeDialogs(page); await page.locator('.tool-picker [role=radio]:visible').nth(i).click(); await settle(page); });
      await scan(page, `sign tool ${names[i]}`, cfg);
    }
    await closeDialogs(page);
    // Form creation widgets.
    await guard(page, 'form creator', cfg, async () => {
      await page.locator('.tool-picker [role=radio]:visible').filter({ hasText: lang === 'pt' ? /campos/i : /form fields/i }).click(); await settle(page);
      await page.locator('.form-creator').getByRole('button', { name: lang === 'pt' ? /^Texto$/ : /^Text$/ }).click();
      await closeDialogs(page);
      await page.locator('.epage .overlay.can-place').first().click({ position: { x: 120, y: 150 } });
      await page.locator('.new-form-widget').first().waitFor();
    });
    await scan(page, 'form creator with widget', cfg);
  }

  async function tourScan(lang, theme, viewport, mobile, cfg) {
    const context = await browser.newContext({ viewport, colorScheme: theme, bypassCSP: true, hasTouch: mobile, isMobile: mobile });
    try {
      await context.addInitScript(([lang, theme]) => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.theme', theme); }, [lang, theme]);
      const page = await context.newPage(); await page.goto(origin());
      await openDemo(page, lang);
      let ok = await guard(page, 'organize tour', cfg, () => page.locator('.tour').waitFor({ timeout: 8000 }));
      for (let step = 0; ok && step < 12; step++) {
        await scan(page, `organize tour step ${step + 1}`, cfg);
        const next = page.locator('.tour .tour-actions .primary');
        const last = await page.locator('.tour-count').textContent().then(s => { const [a, b] = s.split('/').map(Number); return a === b; });
        await next.click(); await page.waitForTimeout(250);
        if (last) break;
      }
      await h.enterSign(page, lang).catch(() => {});
      if (await page.locator('.tour').count() || await page.locator('.tour').waitFor({ timeout: 4000 }).then(() => true, () => false)) {
        for (let step = 0; step < 12; step++) {
          await scan(page, `sign tour step ${step + 1}`, cfg);
          const last = await page.locator('.tour-count').textContent().then(s => { const [a, b] = s.split('/').map(Number); return a === b; });
          await page.locator('.tour .tour-actions .primary').click(); await page.waitForTimeout(250);
          if (last) break;
        }
      }
    } finally { await context.close(); }
  }

  // Dialogs that need their own input: password, HEIC, personal data, signature verification.
  async function specialDialogs(lang, theme, viewport, mobile, cfg) {
    const context = await browser.newContext({ viewport, colorScheme: theme, bypassCSP: true, hasTouch: mobile, isMobile: mobile });
    try {
      await context.addInitScript(([lang, theme]) => { localStorage.setItem('pdf-toolbox.lang', lang); localStorage.setItem('pdf-toolbox.theme', theme); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); }, [lang, theme]);
      const page = await context.newPage(); await page.goto(origin());
      // Password prompt.
      await guard(page, 'password', cfg, async () => {
        const fixture = await readFile('src/lib/sources.test.ts', 'utf8');
        const encoded = fixture.match(/const bytes = \(\) => Uint8Array\.from\(atob\(\s*'([^']+)'/)[1];
        await page.locator('input[type=file]').first().setInputFiles({ name: 'protected.pdf', mimeType: 'application/pdf', buffer: Buffer.from(encoded, 'base64') });
        await page.locator('dialog[open] input[type=password]').waitFor();
      });
      await scan(page, 'password dialog', cfg);
      await closeDialogs(page);
      // HEIC collection chooser.
      await page.goto(origin());
      await guard(page, 'heic', cfg, async () => {
        await page.locator('input[type=file]').first().setInputFiles({ name: 'libheif-example.heic', mimeType: 'image/heic', buffer: await readFile(resolve('e2e/fixtures/heic/libheif-example.heic')) });
        await page.locator('dialog[open]').waitFor({ timeout: 30000 });
        await page.waitForTimeout(800);
      });
      await scan(page, 'heic dialog', cfg);
      await closeDialogs(page);
      // Personal data (analysis results), signature verification (empty).
      await page.goto(origin());
      await page.locator('input[type=file]').first().setInputFiles({ name: 'personal.pdf', mimeType: 'application/pdf', buffer: await h.textPdf(['NIF: 123456789', 'IBAN: PT50 0002 0123 1234 5678 9015 4', 'Email: ana@example.pt']) });
      await cards(page).first().waitFor({ timeout: 30000 });
      await guard(page, 'personal data', cfg, async () => {
        await openByLabel(page, lang, mobile, lang === 'pt' ? /dados pessoais/i : /personal data/i);
        const dialog = page.locator('dialog[open]').last();
        await dialog.getByRole('button', { name: lang === 'pt' ? /^Analisar$/ : /^Analyze$/ }).click();
        await dialog.locator('.pd-list li').nth(2).waitFor({ timeout: 60000 });
      });
      await scan(page, 'personal data results', cfg);
      await closeDialogs(page);
      await guard(page, 'verify signature', cfg, () => openByLabel(page, lang, mobile, lang === 'pt' ? /verificar assinatura|assinaturas/i : /verify.*signature|signature/i));
      await scan(page, 'signature verification', cfg);
      await closeDialogs(page);
    } finally { await context.close(); }
  }
  async function openByLabel(page, lang, mobile, re) {
    if (mobile) {
      await page.locator('.organizer-phone-actions').getByRole('button', { name: lang === 'pt' ? 'Mais' : 'More', exact: true }).click();
      await page.locator('.organizer-more-menu').getByRole('button', { name: re }).first().click();
    } else {
      const toolbar = page.locator('.grouped-toolbar:visible');
      const buttons = toolbar.locator(':scope > .toolbar-menu-wrap > button');
      for (let i = 0; i < await buttons.count(); i++) {
        await buttons.nth(i).click();
        const item = toolbar.getByRole('menuitem', { name: re });
        if (await item.count()) { await item.first().click(); break; }
        await buttons.nth(i).click();
      }
    }
    await page.locator('dialog[open]').waitFor();
  }

  async function auditSite(lang, theme, mobile) {
    const cfg = `site ${lang}/${theme}/${mobile ? '390' : '1366'}`;
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 800 }, colorScheme: theme, bypassCSP: true, hasTouch: mobile, isMobile: mobile });
    try {
      await context.addInitScript(([theme]) => localStorage.setItem('pdf-toolbox.theme', theme), [theme]);
      const page = await context.newPage();
      for (const [state, path] of [['home', lang === 'en' ? '/en/' : '/'], ['tool page', lang === 'en' ? '/en/organize-pdf/' : '/organizar-pdf/'], ['batch page', lang === 'en' ? '/en/batch-pdf/' : '/processar-pdf-em-lote/']]) {
        await page.goto(`${site()}${path}`); await page.waitForTimeout(200);
        await scan(page, state, cfg);
      }
    } finally { await context.close(); }
  }

  // 2.4.11 (focus not obscured), 2.5.7 (dragging alternatives), 3.3.8 (accessible authentication), keyboard reachability.
  async function manualCriteria() {
    for (const mobile of [false, true]) {
      const cfg = mobile ? '390' : '1366';
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 800 }, bypassCSP: true, hasTouch: mobile, isMobile: mobile });
      try {
        await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
        const page = await context.newPage(); await page.goto(origin()); await openDemo(page, 'en');
        const obscured = async (views) => {
          const bad = [];
          for (let i = 0; i < views; i++) {
            await page.keyboard.press('Tab');
            const r = await page.evaluate(() => {
              const el = document.activeElement; if (!el || el === document.body) return null;
              el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
              const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null;
              // Sample the corners-inset and centre: focus is "not entirely hidden" if any sample reaches the element.
              const pts = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.15], [0.5, 0.85]].map(([x, y]) => [b.left + b.width * x, b.top + b.height * y]);
              const inView = pts.filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
              const reach = inView.some(([x, y]) => { const top = document.elementFromPoint(x, y); return top && (el.contains(top) || top.contains(el) || (el.tagName === 'INPUT' && top.closest('label') === el.closest('label'))); });
              const cover = inView.map(([x, y]) => { const t = document.elementFromPoint(x, y); if (!t) return null; const r = t.closest('.sidebar,.pages-scroll,header,.mobile-workspace-nav,dialog')?.getBoundingClientRect(); return t.tagName + '.' + String(t.className).slice(0, 20) + '<' + (t.closest('.sidebar,.pages-scroll,header,.mobile-workspace-nav,dialog')?.className ?? '') + '@' + (r ? Math.round(r.top) + '-' + Math.round(r.bottom) : '') + ' me@' + Math.round(b.top) + '-' + Math.round(b.bottom); }).slice(0, 1).join(',');
              return { ok: inView.length > 0 && reach, cover, inView: inView.length, tag: el.tagName, text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30), cls: String(el.className).slice(0, 40) };
            });
            if (r && !r.ok) bad.push(r);
          }
          return bad;
        };
        let bad = await obscured(60);
        assert.deepEqual(bad, [], `2.4.11 focus obscured in organizer ${cfg}: ${JSON.stringify(bad)}`);
        if (!mobile) {
          // 2.5.7 on desktop: reorder with the toolbar and with Alt+Arrow, no dragging.
          await page.reload(); await openDemo(page, 'en');
          const order = () => cards(page).evaluateAll(els => els.map(el => el.getAttribute('data-e2e-original')));
          await cards(page).evaluateAll(els => els.forEach((el, i) => el.setAttribute('data-e2e-original', String(i))));
          await cards(page).first().click();
          await h.desktopAction(page, 'Move right');
          assert.deepEqual(await order(), ['1', '0', '2', '3'], '2.5.7 toolbar Move right must reorder without dragging');
          await cards(page).nth(2).locator('.card-select').focus();
          await page.keyboard.press('Alt+ArrowLeft');
          assert.deepEqual(await order(), ['1', '2', '0', '3'], '2.5.7 Alt+ArrowLeft must reorder without dragging');
          report.keyboard.push('2.5.7 1366: pages reordered with the toolbar "Move right" and Alt+Arrow (no dragging)');
        }
        await h.enterSign(page, 'en');
        // 2.5.7: placements and page order have single-pointer / keyboard equivalents.
        assert.ok(await page.locator('.keyboard-place').count() >= 1, '2.5.7 keyboard placement button missing');
        await page.locator('.placement').first().focus();
        const before = await page.locator('.placement').first().evaluate(e => e.getAttribute('style'));
        await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown');
        const after = await page.locator('.placement').first().evaluate(e => e.getAttribute('style'));
        assert.notEqual(before, after, '2.5.7 placements must move with arrow keys');
        await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {});
        bad = await obscured(60);
        assert.deepEqual(bad, [], `2.4.11 focus obscured in editor ${cfg}: ${JSON.stringify(bad)}`);
        report.keyboard.push(`2.4.11 ${cfg}: 120 Tab stops (organizer+editor) never fully covered`);
        report.keyboard.push(`2.5.7 ${cfg}: placement moved with arrow keys; keyboard-place button present`);
      } finally { await context.close(); }
    }
    // Page reorder without dragging: phone controls and move-to selector.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, bypassCSP: true, hasTouch: true, isMobile: true });
    try {
      await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      const page = await context.newPage(); await page.goto(origin()); await openDemo(page, 'en');
      await cards(page).evaluateAll(els => els.forEach((el, i) => el.setAttribute('data-e2e-original', String(i))));
      await cards(page).first().click();
      await page.getByRole('button', { name: labels.en.move, exact: true }).click();
      const order = await cards(page).evaluateAll(els => els.map(el => el.getAttribute('data-e2e-original')));
      assert.deepEqual(order, ['1', '0', '2', '3'], '2.5.7 page order must be changeable by button (no drag)');
      report.keyboard.push('2.5.7 390: pages reordered with the Move buttons (no dragging)');
    } finally { await context.close(); }
    // 3.3.8: the only authentication-like field is the PDF password; paste and autofill must work and no cognitive test.
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, bypassCSP: true });
    try {
      await ctx.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      const page = await ctx.newPage(); await page.goto(origin());
      const fixture = await readFile('src/lib/sources.test.ts', 'utf8');
      const encoded = fixture.match(/const bytes = \(\) => Uint8Array\.from\(atob\(\s*'([^']+)'/)[1];
      await page.locator('input[type=file]').first().setInputFiles({ name: 'protected.pdf', mimeType: 'application/pdf', buffer: Buffer.from(encoded, 'base64') });
      const input = page.locator('dialog[open] input[type=password]'); await input.waitFor();
      assert.equal(await input.getAttribute('autocomplete'), 'current-password', '3.3.8 password field must allow password managers');
      const pasted = await input.evaluate(el => { el.focus(); const dt = new DataTransfer(); dt.setData('text/plain', 'secret'); const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev.defaultPrevented; });
      assert.equal(pasted, false, '3.3.8 paste must not be blocked');
      report.keyboard.push('3.3.8: PDF password field has autocomplete=current-password and does not block paste; no CAPTCHA or cognitive test exists');
    } finally { await ctx.close(); }
  }

  async function a11yAudit() {
    for (const lang of ['pt', 'en']) for (const theme of ['light', 'dark']) for (const mobile of [false, true]) {
      if (process.env.A11Y_COMBO && process.env.A11Y_COMBO !== `${lang}/${theme}/${mobile ? 390 : 1366}`) continue;
      if (!process.env.A11Y_ONLY_MANUAL) { await auditApp(lang, theme, mobile);
      await auditSite(lang, theme, mobile);
      console.log(`AXE ${lang}/${theme}/${mobile ? '390' : '1366'}: ${report.scans} scans so far, ${violations.length} serious/critical findings`); }
    }
    await manualCriteria();
    await writeFile(resolve('e2e/screenshots/a11y-report.json'), JSON.stringify({ scans: report.scans, violations, keyboard: report.keyboard, states: [...new Set(report.states.map(s => s.split(' | ')[1]))] }, null, 1));
    assert.deepEqual(violations, [], `WCAG audit: ${violations.length} serious/critical findings:\n${violations.join('\n')}`);
    console.log(`PASS WCAG 2.2 AA audit: ${report.scans} axe scans, 0 serious/critical violations`);
  }

  // ---------------- P15 ----------------
  const INP_INIT = () => {
    window.__inp = [];
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__inp.push({ name: e.name, id: e.interactionId, duration: e.duration, start: e.startTime }); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  };
  async function inp(page, action) {
    await page.evaluate(() => { window.__inp = []; });
    await action();
    await page.waitForTimeout(700);
    const entries = (await page.evaluate(() => window.__inp)).filter(e => e.id > 0);
    return entries.reduce((max, e) => Math.max(max, e.duration), 0);
  }
  async function heap(cdp) {
    await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage');
    await delay(300);
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(m => m.name === 'JSHeapUsedSize').value;
  }
  const mb = n => (n / 1048576).toFixed(1);

  async function perfProfile(name, opts, budget, throttle) {
    const context = await browser.newContext({ ...opts, acceptDownloads: true, bypassCSP: true });
    const out = { inp: {}, heap: {} };
    try {
      await context.addInitScript(() => { localStorage.setItem('pdf-toolbox.lang', 'en'); localStorage.setItem('pdf-toolbox.tours.v1', JSON.stringify({ organize: true, sign: true })); });
      await context.addInitScript(INP_INIT);
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await page.goto(origin()); await page.waitForLoadState('networkidle');
      if (throttle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const baseline = await heap(cdp);
      const pdf = await PDFDocument.create();
      for (let i = 0; i < 200; i++) pdf.addPage([300, 400]);
      const buffer = Buffer.from(await pdf.save());
      const mobile = !!opts.isMobile;
      // Open file: the click that triggers the picker, then the load itself.
      const chooser = page.waitForEvent('filechooser'); const t0 = Date.now();
      out.inp.openFileClick = await inp(page, async () => {
        const open = page.getByRole('button', { name: 'Choose files', exact: true }).first();
        await open.click(); (await chooser).setFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer });
      });
      await cards(page).first().waitFor({ timeout: 60000 });
      out.inp.openFileToFirstCardMs = Date.now() - t0 - 700;
      await page.waitForTimeout(1500);
      const loaded = await heap(cdp);
      // Sign: select tool + place + zoom + export.
      const tab = page.locator('[data-tour=sign-tab]');
      out.inp.openSignEditor = await inp(page, async () => { if (await tab.isVisible()) await tab.click(); else await page.locator('.mobile-workspace-nav > button').nth(2).click(); });
      await page.locator('.epage .overlay').first().waitFor();
      const toggle = page.locator('.sheet-toggle');
      if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      out.inp.addSignature = await inp(page, async () => { await page.getByRole('button', { name: labels.en.sample, exact: true }).click(); });
      if (await toggle.isVisible()) { await page.keyboard.press('Escape'); await page.locator('dialog[open]').waitFor({ state: 'hidden' }); }
      const overlay = page.locator('.epage .overlay.can-place').first();
      await overlay.scrollIntoViewIfNeeded();
      const placeInp = await inp(page, async () => { await overlay.click({ position: { x: 100, y: 100 } }); });
      await page.locator('.placement').first().waitFor();
      out.inp.placeSignature = placeInp;
      const zoomIn = page.locator('.zoom-bar').getByRole('button', { name: 'Zoom in', exact: true });
      const zoomOut = page.locator('.zoom-bar').getByRole('button', { name: 'Zoom out', exact: true });
      out.inp.zoom = Math.max(await inp(page, () => zoomIn.click()), await inp(page, () => zoomIn.click()), await inp(page, () => zoomOut.click()));
      // Export.
      const exportButton = page.locator('header [data-tour=export]');
      out.inp.exportOpen = await inp(page, () => exportButton.click());
      const dialog = page.locator('dialog[open]'); await dialog.waitFor();
      out.inp.exportRun = await inp(page, () => dialog.getByRole('button', { name: labels.en.export, exact: true }).click());
      await dialog.getByRole('button', { name: labels.en.download, exact: true }).waitFor({ timeout: 120000 });
      await page.keyboard.press('Escape');
      // Close the document.
      const home = page.locator('header button.brand:visible, header button[aria-label="Home"]:visible').first();
      if (await toggle.isVisible()) await page.keyboard.press('Escape').catch(() => {});
      await home.click();
      await page.getByRole('button', { name: 'Close document', exact: true }).click();
      await page.locator('dialog[open]').getByRole('button', { name: 'Close document', exact: true }).click();
      await page.locator('input[type=file]').first().waitFor({ state: 'attached' });
      await page.waitForTimeout(1500);
      const closed = await heap(cdp);
      // Repeat open/close cycles to detect growth that survives garbage collection.
      const cycle = async () => {
        await page.locator('input[type=file]').first().setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer });
        await cards(page).first().waitFor({ timeout: 60000 });
        await page.waitForTimeout(800);
        await page.locator('header button.brand:visible, header button[aria-label="Home"]:visible').first().click();
        await page.getByRole('button', { name: 'Close document', exact: true }).click();
        await page.locator('dialog[open]').getByRole('button', { name: 'Close document', exact: true }).click();
        await page.waitForTimeout(1200);
        return heap(cdp);
      };
      const second = await cycle(), third = await cycle();
      out.heap = { baseline, loaded, closed, second, third };
      for (const [k, v] of Object.entries(out.inp)) if (k !== 'openFileToFirstCardMs') assert.ok(v < budget, `${name}: INP-like latency for ${k} was ${v} ms (budget ${budget} ms)`);
      assert.ok(closed - baseline < HEAP.retained, `${name}: heap after close retained ${mb(closed - baseline)} MB over baseline (budget ${mb(HEAP.retained)} MB)`);
      assert.ok(third - second < HEAP.cycleDrift, `${name}: heap grew ${mb(third - second)} MB between repeated open/close cycles (budget ${mb(HEAP.cycleDrift)} MB)`);
      void mobile;
    } finally { await context.close(); }
    report.perf[name] = out;
    console.log(`PERF ${name}: INP-like ${JSON.stringify(out.inp)}; heap MB baseline ${mb(out.heap.baseline)}, loaded ${mb(out.heap.loaded)}, closed ${mb(out.heap.closed)}, cycle2 ${mb(out.heap.second)}, cycle3 ${mb(out.heap.third)}`);
  }

  async function perfAudit() {
    await perfProfile('desktop', { viewport: { width: 1366, height: 800 } }, BUDGET.desktop, false);
    await perfProfile('mobile-4x-cpu', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }, BUDGET.throttled, true);
    await perfProfile('desktop-4x-cpu', { viewport: { width: 1366, height: 800 } }, BUDGET.throttled, true);
    await writeFile(resolve('e2e/screenshots/perf-report.json'), JSON.stringify(report.perf, null, 1));
    console.log('PASS interaction latency and heap budgets');
  }
  return { a11yAudit, perfAudit };
}
