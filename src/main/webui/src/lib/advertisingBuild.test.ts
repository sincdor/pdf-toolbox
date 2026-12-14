import { it, expect } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('keeps ad domains out of app and disabled site production builds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pdf-ad-build-'));
  const originalEnv = { ...process.env };
  Object.assign(process.env, { VITE_SITE_URL: 'https://site.example', VITE_APP_ORIGIN: 'https://app.example', VITE_ADS_ENABLED: 'false', VITE_ADSENSE_PUBLISHER_ID: '', VITE_ADSENSE_UNIT_A: '' });
  const contents = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map(entry => entry.isDirectory() ? contents(join(dir, entry.name)) : /\.(?:js|html)$|^_headers$/.test(entry.name) ? readFileSync(join(dir, entry.name), 'utf8') : '').join('\n');
  try {
    for (const site of [false, true]) {
      const out = join(root, site ? 'site' : 'app');
      await build({ configFile: site ? 'vite.site.config.ts' : 'vite.config.ts', configLoader: 'bundle', logLevel: 'silent', build: { outDir: out } });
      expect(contents(out)).not.toMatch(/(?:googlesyndication\.com|doubleclick\.net|fundingchoicesmessages\.google\.com)/i);
    }
    Object.assign(process.env, { VITE_ADS_ENABLED: 'true', VITE_ADSENSE_PUBLISHER_ID: 'ca-pub-1234567890123456', VITE_ADSENSE_UNIT_A: '123' });
    const enabled = join(root, 'enabled');
    await build({ configFile: 'vite.site.config.ts', configLoader: 'bundle', logLevel: 'silent', build: { outDir: enabled } });
    expect(readFileSync(join(enabled, '_headers'), 'utf8')).toContain('fundingchoicesmessages.google.com');
    expect(readFileSync(join(enabled, 'index.html'), 'utf8')).toContain('data-ad-slot="A"');
    expect(readFileSync(join(enabled, 'ads.txt'), 'utf8')).toContain('pub-1234567890123456');
  } finally { process.env = originalEnv; rmSync(root, { recursive: true, force: true }); }
}, 30000);
