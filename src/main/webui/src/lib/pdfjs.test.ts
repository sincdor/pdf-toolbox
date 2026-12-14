import { afterEach, expect, it, vi } from 'vitest';

it('creates the shared worker with diagnostics disabled', async () => {
  const worker = vi.fn(function () {});
  vi.resetModules();
  vi.stubGlobal('window', {});
  vi.doMock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, PDFWorker: worker }));
  await import('./pdfjs');
  expect(worker).toHaveBeenCalledWith({ verbosity: 0 });
});
afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('pdfjs-dist'); vi.resetModules(); });
