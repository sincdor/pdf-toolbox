import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';

it('bundles the local translation engine without remote registries', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'translation-bundle-'));
  try {
    await build({ mode: 'test', logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } });
    const engine = join(dir, 'translation-engine');
    const files = await readdir(engine);
    expect(files).toEqual(expect.arrayContaining(['worker.js', 'translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']));
    const scripts = await Promise.all(files.filter(f => f.endsWith('.js')).map(f => readFile(join(engine, f), 'utf8')));
    const appFiles = await readdir(join(dir, 'assets'));
    scripts.push(...await Promise.all(appFiles.filter(f => f.endsWith('.js')).map(f => readFile(join(dir, 'assets', f), 'utf8'))));
    expect(scripts.join('\n')).not.toMatch(/googleapis|storage\.google|remote.registry/i);
    const sw = await readFile(join(dir, 'sw.js'), 'utf8');
    expect(sw).not.toContain('/translation-models/');
    expect(sw.split('const LAZY')[0]).not.toContain('/translation-engine/');
    expect(sw).toContain('translation-engine/bergamot-translator-worker.wasm');
    expect(sw).toContain('/theme-init.js');
    expect(sw).not.toContain('/_headers');
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 120000);
