import { PDFDocument, PDFRawStream } from 'pdf-lib';
import { expect, it } from 'vitest';
import { assembleRasterPages } from './prepareSendBrowser';

it('copies untouched pages together, preserving shared resources and page order', async () => {
  const source = await PDFDocument.create();
  const shared = source.context.register(PDFRawStream.of(source.context.obj({ Length: 200000 }), new Uint8Array(200000).fill(7)));
  for (const width of [100, 200, 300]) {
    const page = source.addPage([width, 100]);
    page.node.set(source.context.obj('Shared'), shared);
  }
  const result = await assembleRasterPages(await source.save(), new Map([[2, true]]), async (out) => { out.addPage([300, 100]); });
  const doc = await PDFDocument.load(result);
  expect(doc.getPages().map((p) => p.getWidth())).toEqual([100, 200, 300]);
  expect(result.length).toBeLessThan(250000);
});

it('stops raster reassembly between pages when cancelled', async () => {
  const source = await PDFDocument.create();
  for (let i = 0; i < 4; i++) source.addPage();
  const controller = new AbortController();
  let calls = 0;
  await expect(assembleRasterPages(await source.save(), new Map([[0, true], [1, true], [2, true]]), async out => {
    out.addPage();
    calls++;
    controller.abort();
  }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(calls).toBe(1);
});
