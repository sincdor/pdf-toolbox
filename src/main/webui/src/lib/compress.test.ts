import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { compressPdf, formatBytes, type JpegRecoder } from './compress';

/** PDF com uma "imagem JPEG" de 2000×3000 (os bytes não importam: o recodificador é simulado). */
async function pdfWithJpeg(colorSpace: string, size = 400_000) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Texto que tem de ficar intacto', { x: 50, y: 800, size: 12, font });
  const dict = doc.context.obj({
    Type: 'XObject', Subtype: 'Image', Width: 2000, Height: 3000, BitsPerComponent: 8,
    ColorSpace: colorSpace, Filter: 'DCTDecode',
  });
  const ref = doc.context.register(PDFRawStream.of(dict, new Uint8Array(size).fill(7)));
  return { bytes: await doc.save(), ref };
}

const fakeRecoder: JpegRecoder = async (_jpeg, maxPx) => {
  const s = Math.min(1, maxPx / 3000);
  return { bytes: new Uint8Array(20_000).fill(1), width: Math.round(2000 * s), height: Math.round(3000 * s) };
};

describe('compressPdf', () => {
  it('recomprime JPEG RGB e reduz para a resolução do nível', async () => {
    const { bytes, ref } = await pdfWithJpeg('DeviceRGB');
    const calls: number[] = [];
    const r = await compressPdf(bytes, 'balanced', async (j, maxPx, q) => { calls.push(maxPx); return fakeRecoder(j, maxPx, q); });
    expect(calls).toEqual([Math.round((842 / 72) * 150)]);
    expect(r.keptOriginal).toBe(false);
    expect(r.imagesRecompressed).toBe(1);
    expect(r.resultSize).toBeLessThan(r.originalSize / 5);
    const out = await PDFDocument.load(r.bytes);
    const img = out.context.lookup(ref) as PDFRawStream;
    expect((img.dict.lookup(PDFName.of('Height')) as PDFNumber).asNumber()).toBe(1754);
    expect(img.dict.lookup(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
    expect(out.getPageCount()).toBe(1);
  });

  it('JPEG em cinzento passa a RGB (o browser só codifica a cores)', async () => {
    const { bytes, ref } = await pdfWithJpeg('DeviceGray');
    const r = await compressPdf(bytes, 'strong', fakeRecoder);
    const img = (await PDFDocument.load(r.bytes)).context.lookup(ref) as PDFRawStream;
    expect(img.dict.lookup(PDFName.of('ColorSpace'))).toBe(PDFName.of('DeviceRGB'));
  });

  it('não toca em imagens CMYK', async () => {
    const { bytes } = await pdfWithJpeg('DeviceCMYK');
    let called = false;
    const r = await compressPdf(bytes, 'strong', async (j, m, q) => { called = true; return fakeRecoder(j, m, q); });
    expect(called).toBe(false);
    expect(r.imagesRecompressed).toBe(0);
  });

  it('mantém o original quando não há ganho', async () => {
    const { bytes } = await pdfWithJpeg('DeviceRGB', 1000);
    const r = await compressPdf(bytes, 'light', async () => ({ bytes: new Uint8Array(5000), width: 10, height: 10 }));
    expect(r.keptOriginal).toBe(true);
    expect(r.bytes).toBe(bytes);
  });

  it('stops after cancellation during image recoding', async () => {
    const { bytes } = await pdfWithJpeg('DeviceRGB');
    const controller = new AbortController();
    await expect(compressPdf(bytes, 'balanced', async () => { controller.abort(); return null; }, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ignora imagens que o browser não consegue ler', async () => {
    const { bytes } = await pdfWithJpeg('DeviceRGB');
    const r = await compressPdf(bytes, 'balanced', async () => { throw new Error('bad jpeg'); });
    expect(r.imagesRecompressed).toBe(0);
  });
});

describe('formatBytes', () => {
  it('formata no idioma', () => {
    expect(formatBytes(2_516_582, 'pt-PT')).toBe('2,4 MB');
    expect(formatBytes(2_516_582, 'en')).toBe('2.4 MB');
    expect(formatBytes(624_640, 'pt-PT')).toBe('610 KB');
    expect(formatBytes(512, 'en')).toBe('512 B');
  });
});
