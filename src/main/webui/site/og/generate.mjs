// Renders the 1200x630 social preview images (site/assets/og-pt.png, og-en.png) with the local Chromium.
// Run manually when the wording changes: `npm run build:og`. The images are committed, so the site build needs no browser.
import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../assets');
const copy = {
  pt: { brand: 'Ferramentas PDF', line: 'Edita, assina e comprime PDFs no teu browser', sub: 'Sem enviar ficheiros. Sem conta. Grátis.', tags: ['Juntar', 'Dividir', 'Assinar', 'Comprimir', 'Ocultar dados', 'OCR'] },
  en: { brand: 'PDF Toolbox', line: 'Edit, sign and compress PDFs in your browser', sub: 'No uploads. No account. Free.', tags: ['Merge', 'Split', 'Sign', 'Compress', 'Redact', 'OCR'] },
};
const page = c => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:linear-gradient(135deg,#1e3f94,#2b59c3 55%,#4a76e0);color:#fff;font-family:system-ui,"Segoe UI",Helvetica,Arial,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 84px;position:relative;overflow:hidden}
.logo{width:92px;height:116px;background:#fff;border-radius:14px;position:relative;margin-bottom:34px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.logo:after{content:"";position:absolute;left:18px;right:18px;top:48px;height:30px;border-bottom:7px solid #2b59c3;border-radius:50%}
.brand{font-size:38px;font-weight:700;letter-spacing:.5px;opacity:.92;margin-bottom:14px}
h1{font-size:68px;line-height:1.1;margin:0 0 20px;font-weight:800;max-width:960px}
.sub{font-size:34px;opacity:.92;margin-bottom:38px}
.tags{display:flex;gap:14px}.tags span{font-size:24px;padding:8px 20px;border:2px solid rgba(255,255,255,.65);border-radius:999px}
.sheet{position:absolute;right:-70px;bottom:-90px;width:330px;height:420px;background:rgba(255,255,255,.14);border-radius:24px;transform:rotate(12deg)}
</style><div class="logo"></div><div class="brand">${c.brand}</div><h1>${c.line}</h1><div class="sub">${c.sub}</div><div class="tags">${c.tags.map(t => `<span>${t}</span>`).join('')}</div><div class="sheet"></div>`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
for (const lang of ['pt', 'en']) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await p.setContent(page(copy[lang]));
  await writeFile(resolve(out, `og-${lang}.png`), await p.screenshot({ type: 'png' }));
  await p.close();
}
await browser.close();
