import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { optimizeDeps, resolveConfig } from 'vite';
import { expect, it, vi } from 'vitest';

it('removes document diagnostics from both development optimized PDF libraries', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'pdf-privacy-'));
  const warnings = (['warn', 'log', 'error'] as const).map(k => vi.spyOn(console, k).mockImplementation(() => {}));
  try {
    const config = await resolveConfig({ mode: 'development', cacheDir }, 'serve');
    const metadata = await optimizeDeps(config, true);
    const standard = await import(/* @vite-ignore */ pathToFileURL(metadata.optimized['pdf-lib'].file).href);
    const encrypted = await import(/* @vite-ignore */ pathToFileURL(metadata.optimized['@cantoo/pdf-lib'].file).href);
    const input = await standard.PDFDocument.create();
    input.addPage([200, 300]);
    const bytes = await input.save({ useObjectStreams: false });
    const secret = '123456789123456789123456789';
    const text = new TextDecoder().decode(bytes).replace('/Type /Catalog', `/Secret ${secret}\n/Type /Catalog`);
    for (const library of [standard, encrypted]) await library.PDFDocument.load(new TextEncoder().encode(text));
    expect(warnings.flatMap(spy => spy.mock.calls).flat().join(' ')).not.toContain(secret);
  } finally {
    warnings.forEach(spy => spy.mockRestore());
    await rm(cacheDir, { recursive: true, force: true });
  }
}, 60000);
