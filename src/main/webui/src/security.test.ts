import { describe, expect, it } from 'vitest';
import { appHeaders, siteHeaders, validateOrigins } from '../security/headers';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

describe('deployment headers', () => {
  it('requires distinct HTTPS production origins', () => {
    expect(() => validateOrigins('https://site.example', 'https://app.example', true)).not.toThrow();
    for (const [site, app] of [['https://same.example', 'https://same.example'], ['http://site.example', 'https://app.example'], ['https://site.example/path', 'https://app.example']]) expect(() => validateOrigins(site, app, true)).toThrow();
    expect(() => validateOrigins('http://localhost:10092', 'http://localhost:10091', false)).not.toThrow();
  });
  it('isolates app and site policies', () => {
    for (const headers of [appHeaders(), siteHeaders()]) {
      expect(headers).toContain("frame-ancestors 'none'");
      expect(headers).toContain("form-action 'self'");
      expect(headers).toContain('Referrer-Policy: no-referrer');
      expect(headers).not.toContain('googlesyndication');
    }
    expect(appHeaders()).toContain("connect-src 'self'");
    expect(siteHeaders()).toContain("frame-src 'none'");
  });
  it('keeps the app origin out of search results', () => {
    expect(appHeaders()).toContain('X-Robots-Tag: noindex, nofollow');
    expect(siteHeaders()).not.toContain('X-Robots-Tag');
    expect(readFileSync('index.html', 'utf8')).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(appHeaders()).not.toContain("'unsafe-eval'");
  });
  it('detects unexpected absolute third-party URLs in the app bundle', () => {
    // Libraries contain inert XML namespace, documentation and diagnostic URLs.
    const inert = new Set(['www.w3.org', 'www.apache.org', 'www.xfa.org', 'www.aiim.org', 'ns.adobe.com', 'purl.org', 'purl.oclc.org', 'schemas.openxmlformats.org', 'schemas.microsoft.com', 'answers.microsoft.com', 'github.com', 'react.dev', 'foo.bar', 'example.com', 'rolldown.rs', 'opencollective.com', 'localhost']);
    const walk = (dir: string, extensions: string[]): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry: { name: string; isDirectory(): boolean }) => entry.isDirectory() ? walk(join(dir, entry.name), extensions) : extensions.some(ext => entry.name.endsWith(ext)) ? [join(dir, entry.name)] : []);
    if (existsSync('dist')) {
      const files = walk('dist', ['.js', '.mjs']);
      expect(files.some(file => /pdf\.worker(?:\.min)?[-.].*\.mjs$/.test(file)), 'PDF.js worker must be scanned').toBe(true);
      for (const file of files) {
        const content: string = readFileSync(file, 'utf8');
        const hosts = [...content.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)].map(m => m[1]);
        expect(hosts.filter(host => !inert.has(host)), file).toEqual([]);
        expect(content).not.toMatch(/(?:fetch|import)\s*\(\s*['"`]https?:\/\//);
      }
    } else {
      for (const file of walk('src', ['.ts', '.tsx'])) expect(readFileSync(file, 'utf8')).not.toMatch(/(?:fetch|import)\s*\(\s*['"`]https?:\/\//);
    }
  });
});

it('builds app chunks without JavaScript string evaluation', async () => {
  const { build } = await import('vite');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const out = mkdtempSync(join(tmpdir(), 'pdf-security-'));
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.(?:js|mjs)$/.test(entry.name) ? [join(dir, entry.name)] : []);
  const siteUrl = process.env.VITE_SITE_URL, appOrigin = process.env.VITE_APP_ORIGIN;
  process.env.VITE_SITE_URL = 'https://site.example'; process.env.VITE_APP_ORIGIN = 'https://app.example';
  try {
    await build({ mode: 'production', logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
    const files = walk(out);
    expect(files.some(file => /heif-decoder\.worker-/.test(file))).toBe(true);
    for (const file of files) {
      let code = readFileSync(file, 'utf8');
      // Tesseract's webpack globalThis fallback is unreachable in supported browsers.
      // Permit only this exact existing expression, not the rest of the OCR worker.
      if (file === join(out, 'ocr', 'worker.min.js')) {
        expect(code.split('new Function("return this")')).toHaveLength(2);
        code = code.replace('new Function("return this")', 'globalThis');
      }
      expect(code, file).not.toMatch(/(?:__)?translationTest/);
      expect(code, file).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(/);
    }
  } finally {
    if (siteUrl === undefined) delete process.env.VITE_SITE_URL; else process.env.VITE_SITE_URL = siteUrl;
    if (appOrigin === undefined) delete process.env.VITE_APP_ORIGIN; else process.env.VITE_APP_ORIGIN = appOrigin;
    rmSync(out, { recursive: true, force: true });
  }
}, 30000);
