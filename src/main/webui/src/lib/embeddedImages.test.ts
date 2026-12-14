import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { zlibSync } from 'fflate';
import { PDFDocument, PDFName, PDFHexString } from 'pdf-lib';
import { JpxImage } from './pdfImageWasm';
import { decodeSamples, extractEmbeddedImages, samplesToRgba } from './embeddedImages';
import type { Doc, Source } from './types';

const page = { id: 'p', src: 's', index: 0, rot: 0 };
const doc: Doc = { pages: [page], placements: [] };
async function fixture() {
  const pdf = await PDFDocument.create();
  const image = pdf.context.register(pdf.context.flateStream(new Uint8Array([1, 2, 3]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }));
  const p = pdf.addPage();
  p.node.set(PDFName.of('Resources'), pdf.context.obj({ XObject: { Im: image } }));
  p.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream('/Im Do')));
  const bytes = await pdf.save();
  const source = { id: 's', bytes, encrypted: false } as Source;
  return { bytes, sources: new Map([['s', source]]) };
}
describe('embedded images', () => {
  it('decodes packed, inverted, indexed, CMYK and colour-key samples', () => {
    expect([...decodeSamples(Uint8Array.of(0x80), 2, 1, 1, 'gray', [1, 0])]).toEqual([0,0,0,255,255,255,255,255]);
    expect([...decodeSamples(Uint8Array.of(0x10), 2, 1, 4, 'indexed', undefined, Uint8Array.of(0,0,0,255,0,0))]).toEqual([255,0,0,255,0,0,0,255]);
    expect([...decodeSamples(Uint8Array.of(0,255,255,0), 1, 1, 8, 'cmyk')]).toEqual([255,0,0,255]);
    expect(decodeSamples(Uint8Array.of(12), 1, 1, 8, 'gray', undefined, undefined, [12,12])[3]).toBe(0);
  });
  it('converts samples and rejects invalid lengths', () => {
    expect([...samplesToRgba(new Uint8Array([12]), 1, 1, 1)]).toEqual([12, 12, 12, 255]);
    expect(() => samplesToRgba(new Uint8Array(1), 1, 1, 3)).toThrow();
  });
  it('extracts image resources without modifying source bytes', async () => {
    const { bytes, sources } = await fixture(); const before = bytes.slice();
    const png = vi.fn(async (rgba: Uint8ClampedArray) => new Uint8Array(rgba));
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, png, () => {});
    expect(found).toHaveLength(1); expect(found[0].format).toBe('png'); expect([...found[0].bytes!]).toEqual([1, 2, 3, 255]);
    expect(bytes).toEqual(before); expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it('extracts only invoked images and applies a generated soft mask', async () => {
    const pdf = await PDFDocument.create(), ctx = pdf.context;
    const mask = ctx.register(ctx.flateStream(Uint8Array.of(64), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const image = ctx.register(ctx.flateStream(Uint8Array.of(200, 100, 50), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: mask }));
    const unused = ctx.register(ctx.flateStream(Uint8Array.of(1), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const p = pdf.addPage(); p.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { Im: image, Unused: unused } }));
    p.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream('/Im Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes, encrypted: false } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect(found).toHaveLength(1); expect([...found[0].bytes!]).toEqual([200, 100, 50, 64]);
  });
  it('removes a soft mask matte from generated colour samples', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    const mask = c.register(c.flateStream(Uint8Array.of(128), { Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Matte: [1, 1, 1] }));
    const image = c.register(c.flateStream(Uint8Array.of(255, 127, 127), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: mask }));
    p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } })); p.node.set(PDFName.of('Contents'), c.register(c.stream('/Im Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect([...found[0].bytes!]).toEqual([255, 0, 0, 128]);
  });
  it('clamps decoded CMYK components before converting a generated PDF image', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    const image = c.register(c.flateStream(Uint8Array.of(0, 0, 0, 255), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Decode: [-1, 1, 0, 1, 0, 1, 0, 1] }));
    p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } })); p.node.set(PDFName.of('Contents'), c.register(c.stream('/Im Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect([...found[0].bytes!]).toEqual([0, 0, 0, 255]);
  });
  it('decodes generated packed, indexed bases, CMYK, explicit masks and inline images', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    const mk = (data: number[], extra: Record<string, unknown>) => c.register(c.flateStream(Uint8Array.from(data), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8, ...extra } as Parameters<typeof c.flateStream>[1]));
    const mask = mk([0x80], { ImageMask: true, BitsPerComponent: 1, Decode: [1, 0] });
    const resources = {
      Gray: mk([0xf0], { BitsPerComponent: 4, ColorSpace: ['Indexed', 'DeviceGray', 1, PDFHexString.of('20C0')] }),
      Cmyk: mk([0x10], { BitsPerComponent: 4, ColorSpace: ['Indexed', 'DeviceCMYK', 1, PDFHexString.of('0000000000FFFF00')] }),
      Masked: mk([10,20,30], { ColorSpace: 'DeviceRGB', Mask: mask }),
      Stencil: mask,
      Raw: mk([0,255,255,0], { ColorSpace: 'DeviceCMYK' }),
      Packed: mk([0x80], { BitsPerComponent: 1, ColorSpace: 'DeviceGray', Decode: [1,0] }),
    };
    const page = pdf.addPage(); page.node.set(PDFName.of('Resources'), c.obj({ XObject: resources }));
    page.node.set(PDFName.of('Contents'), c.register(c.stream(Uint8Array.from([...new TextEncoder().encode('/Gray Do /Cmyk Do /Masked Do /Stencil Do /Raw Do /Packed Do BI /W 1 /H 1 /BPC 8 /CS /RGB ID '), 1, 2, 3, ...new TextEncoder().encode(' EI /Gray Do')]))));
    const bytes = await pdf.save(); const sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    const pixels = (name: string) => [...found.find(x => x.name === name)!.bytes!];
    expect(pixels('BI1')).toEqual([1,2,3,255]);
    expect(pixels('Gray')).toEqual([192,192,192,255]);
    expect(pixels('Cmyk')).toEqual([255,0,0,255]);
    expect(pixels('Masked')).toEqual([10,20,30,255]);
    expect(pixels('Stencil')).toEqual([0,0,0,255]);
    expect(pixels('Raw')).toEqual([255,0,0,255]);
    expect(pixels('Packed')).toEqual([0,0,0,255]);
  });
  it('decodes a generated JPEG with Decode and soft mask, and reports JPX support', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    const jpeg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJiANYif/9k='), ch => ch.charCodeAt(0));
    const mask = c.register(c.flateStream(Uint8Array.of(128), { Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const jpg = c.register(c.stream(jpeg, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1,0,1,0,1,0], SMask: mask }));
    const noTransform = c.register(c.stream(jpeg, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', DecodeParms: { ColorTransform: 0 } }));
    const transform = c.register(c.stream(new TextEncoder().encode(Array.from(jpeg, b => b.toString(16).padStart(2, '0')).join('') + '>'), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: ['ASCIIHexDecode', 'DCTDecode'], DecodeParms: [null, { ColorTransform: 1 }] }));
    const jpxBytes = Uint8Array.from(atob('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAAQAAAAEAAw8HAAAAAAAPY29scgEAAAAAABAAAACTanAyY/9P/1EALwAAAAAAAQAAAAEAAAAAAAAAAAAAAAEAAAABAAAAAAAAAAAAAw8BAQ8BAQ8BAf9SAAwAAAABAQAEBAAB/1wABECA/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAGwAB/5PP/DAIB7eA3/iQEAE//9k='), ch => ch.charCodeAt(0));
    const jpx = c.register(c.stream(jpxBytes, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, Filter: 'JPXDecode' }));
    const inline = Array.from(jpeg, b => b.toString(16).padStart(2, '0')).join('') + '>';
    const p = pdf.addPage(); p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Jpeg: jpg, Jpx: jpx, NoTransform: noTransform, Transform: transform } })); p.node.set(PDFName.of('Contents'), c.register(c.flateStream(`/Jpeg Do /Jpx Do /NoTransform Do /Transform Do BI /W 1 /H 1 /BPC 8 /CS /RGB /F [/AHx /DCT] ID ${inline} EI`)));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const run = (compressed: (bytes: Uint8Array, mime: string, w: number, h: number) => Promise<Uint8ClampedArray>) => extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {}, compressed);
    const supported = await run(async (input, mime) => { expect(input).toEqual(jpxBytes); expect(mime).toBe('image/jp2'); return Uint8ClampedArray.of(4,5,6,255); });
    expect(supported.find(x => x.name === 'NoTransform')!.format).toBe('png');
    expect([...supported.find(x => x.name === 'NoTransform')!.bytes!]).toEqual([69, 168, 93, 255]);
    expect([...supported.find(x => x.name === 'Transform')!.bytes!]).toEqual([20, 80, 140, 255]);
    expect(supported.find(x => x.name === 'BI1')).toMatchObject({ width: 1, height: 1, format: 'png' });
    expect([...supported.find(x => x.name === 'BI1')!.bytes!]).toEqual([20, 80, 140, 255]);
    const pixel = supported.find(x => x.name === 'Jpeg')!.bytes!;
    expect(pixel[0]).toBeGreaterThan(220); expect(pixel[1]).toBeGreaterThan(160); expect(pixel[2]).toBeGreaterThan(100); expect(pixel[3]).toBe(128);
    expect([...supported.find(x => x.name === 'Jpx')!.bytes!]).toEqual([4,5,6,255]);
    const unsupported = await run(async () => { throw new Error('unsupported'); });
    expect(unsupported.find(x => x.name === 'Jpx')!.bytes).toBeUndefined();
  });
  it('converts an inverted CMYK DCT image from a generated PDF', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    const jpeg = Uint8Array.from(atob('/9j/7gAOQWRvYmUAZAAAAAAC/9sAQwADAgICAgIDAgICAwMDAwQGBAQEBAQIBgYFBgkICgoJCAkJCgwPDAoLDgsJCQ0RDQ4PEBAREAoMEhMSEBMPEBAQ/9sAQwEDAwMEAwQIBAQIEAsJCxAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/8AAFAgAAQABBAERAAIRAQMRAQQRAP/EABUAAQEAAAAAAAAAAAAAAAAAAAgJ/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABUBAQEAAAAAAAAAAAAAAAAAAAcJ/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAA4EAQACEQMRBAAAPwBEHNKpVN//2Q=='), ch => ch.charCodeAt(0));
    const image = c.register(c.stream(jpeg, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'NamedCMYK', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1,0,1,0,1,0,1,0] }));
    const plain = c.register(c.stream(jpeg, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'NamedCMYK', BitsPerComponent: 8, Filter: 'DCTDecode' }));
    const p = pdf.addPage(); p.node.set(PDFName.of('Resources'), c.obj({ ColorSpace: { NamedCMYK: 'DeviceCMYK' }, XObject: { Im: image, Plain: plain } })); p.node.set(PDFName.of('Contents'), c.register(c.flateStream('/Im Do /Plain Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect(found.find(x => x.name === 'Plain')?.format).toBe('png');
    const pixel = found[0].bytes!; expect(pixel[0]).toBeGreaterThan(240); expect(pixel[1]).toBeLessThan(15); expect(pixel[2]).toBeLessThan(15); expect(pixel[3]).toBe(255);
  });
  it('resolves named palettes in nested Forms, resamples masks and decodes filter chains', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context;
    const mask = c.register(c.flateStream(Uint8Array.of(0, 255), { Width: 2, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const image = c.register(c.flateStream(Uint8Array.of(0, 1, 1, 0), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 1, ColorSpace: 'Palette', BitsPerComponent: 8, SMask: mask }));
    const form = c.register(c.flateStream('/Im Do', { Type: 'XObject', Subtype: 'Form', BBox: [0,0,4,1], Resources: { XObject: { Im: image }, ColorSpace: { Palette: ['Indexed', 'DeviceRGB', 1, PDFHexString.of('000000FF0000')] } } }));
    const page = pdf.addPage(); page.node.set(PDFName.of('Resources'), c.obj({ XObject: { Form: form } }));
    page.node.set(PDFName.of('Contents'), c.register(c.flateStream('/Form Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect([...found[0].bytes!]).toEqual([0,0,0,0, 255,0,0,0, 255,0,0,255, 0,0,0,255]);
  });
  it('parses inline palette strings, nested parameters and ignores BI in comments', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    p.node.set(PDFName.of('Contents'), c.register(c.stream(Uint8Array.from([...new TextEncoder().encode('% BI ignored\nBI /W 1 /H 1 /BPC 1 /CS [/I /RGB 1 <000000FF0000>] /DP << /Predictor 1 /Nested [1 [2 3]] >> ID '), 128, ...new TextEncoder().encode(' EI')]))));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect(found).toHaveLength(1); expect([...found[0].bytes!]).toEqual([255,0,0,255]);
  });
  it('decodes a generated ASCIIHex and Flate filter chain', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    const zipped = zlibSync(Uint8Array.of(1, 2, 3));
    const hex = new TextEncoder().encode(Array.from(zipped, b => b.toString(16).padStart(2, '0')).join('') + '>');
    const image = c.register(c.stream(hex, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: ['ASCIIHexDecode', 'FlateDecode'] }));
    p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } })); p.node.set(PDFName.of('Contents'), c.register(c.stream('/Im Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect([...found[0].bytes!]).toEqual([1,2,3,255]);
  });
  it('extracts named inline colour spaces, consecutive JPX boundaries and a colour-key mask', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    const masked = c.register(c.flateStream(Uint8Array.of(10,20,30), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Mask: [10,10,20,20,30,30] }));
    p.node.set(PDFName.of('Resources'), c.obj({ ColorSpace: { NamedRGB: 'DeviceRGB', NamedCMYK: 'DeviceCMYK' }, XObject: { Masked: masked } }));
    const enc = (s: string) => [...new TextEncoder().encode(s)];
    p.node.set(PDFName.of('Contents'), c.register(c.stream(Uint8Array.from([
      ...enc('BI /W 1 /H 1 /BPC 8 /CS /NamedRGB ID '), 1,2,3, ...enc(' EI BI /W 1 /H 1 /BPC 8 /CS /NamedCMYK ID '), 0,255,255,0,
      ...enc(' EI BI /W 1 /H 1 /CS /RGB /F /JPX ID '), 255,79,1,255,217, ...enc(' EI /Masked Do BI /W 1 /H 1 /CS /RGB /F /JPX ID '), 255,79,2,255,217, ...enc(' EI')
    ]))));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {}, async data => Uint8ClampedArray.of(data[2],0,0,255));
    expect([...found.find(x => x.name === 'BI1')!.bytes!]).toEqual([1,2,3,255]);
    expect([...found.find(x => x.name === 'BI2')!.bytes!]).toEqual([255,0,0,255]);
    expect([...found.find(x => x.name === 'BI3')!.bytes!]).toEqual([1,0,0,255]);
    expect([...found.find(x => x.name === 'BI4')!.bytes!]).toEqual([2,0,0,255]);
    expect([...found.find(x => x.name === 'Masked')!.bytes!]).toEqual([10,20,30,0]);
  });
  it('applies CMYK JPX Decode to four decoded components', async () => {
    const decoder = vi.spyOn(JpxImage.instance, 'decode').mockResolvedValue(Uint8Array.of(255,0,0,255));
    try {
      const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
      const image = c.register(c.stream(Uint8Array.of(255,79,255,217), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'JPXDecode', Decode: [1,0,1,0,1,0,1,0] }));
      p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } })); p.node.set(PDFName.of('Contents'), c.register(c.stream('/Im Do')));
      const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
      const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
      expect([...found[0].bytes!]).toEqual([255,0,0,255]); expect(decoder).toHaveBeenCalled();
    } finally { decoder.mockRestore(); }
  });
  it('extracts a generated CCITT Group 4 image', async () => {
    const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
    // Eight pixels, generated as a Group 4 TIFF strip by Pillow.
    const image = c.register(c.stream(Uint8Array.of(0x23,0x8c,0,0x40,4), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 8, Rows: 1 } }));
    p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } })); p.node.set(PDFName.of('Contents'), c.register(c.stream('/Im Do')));
    const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
    const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
    expect(found[0].format).toBe('png'); expect(found[0].bytes).toHaveLength(32);
    expect(new Set(Array.from(found[0].bytes!).filter((_, i) => i % 4 === 0)).size).toBe(2);
  });
  it('never opens sensitive or encrypted sources', async () => {
    const { sources } = await fixture(); const png = vi.fn();
    expect(await extractEmbeddedImages({ ...doc, sensitiveSources: ['s'] }, sources, new AbortController().signal, png, () => {})).toEqual([]);
    sources.get('s')!.encrypted = true;
    expect(await extractEmbeddedImages(doc, sources, new AbortController().signal, png, () => {})).toEqual([]);
    expect(png).not.toHaveBeenCalled();
  });
  it('cancels without returning partial results', async () => {
    const { sources } = await fixture(); const controller = new AbortController(); controller.abort();
    await expect(extractEmbeddedImages(doc, sources, controller.signal, vi.fn(), () => {})).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('stops between pages when cancellation arrives during extraction', async () => {
    const { sources } = await fixture(); const controller = new AbortController();
    const multiPage = { ...doc, pages: [page, { ...page, id: 'p2' }] };
    const progress = vi.fn(() => controller.abort());
    await expect(extractEmbeddedImages(multiPage, sources, controller.signal, vi.fn(async () => new Uint8Array()), progress)).rejects.toMatchObject({ name: 'AbortError' });
    expect(progress).toHaveBeenCalledTimes(1);
  });
});

it('extracts predicted inline and XObject samples, CCITT inline data and recovers after malformed inline dictionaries', async () => {
  const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
  const image = c.register(c.stream(zlibSync(Uint8Array.of(1, 10, 10, 10)), { Type: 'XObject', Subtype: 'Image', Width: 3, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Columns: 3 } }));
  p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im: image } }));
  const enc = (s: string) => [...new TextEncoder().encode(s)];
  p.node.set(PDFName.of('Contents'), c.register(c.stream(Uint8Array.from([
    ...enc('BI /W 3 /H 1 /BPC 8 /CS /G /F /Fl /DP << /Predictor 15 /Columns 3 >> ID '), ...zlibSync(Uint8Array.of(1,10,10,10)), ...enc(' EI '),
    ...enc('BI /W 8 /H 1 /BPC 1 /CS /G /F /CCF /DP << /K -1 /Columns 8 /Rows 1 >> ID '), 0x23,0x8c,0,0x40,4, ...enc(' EI '),
    ...enc('BI /W nonsense ID bad EI /Im Do')
  ]))));
  const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
  const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
  expect([...found.find(x => x.name === 'BI1')!.bytes!]).toEqual([10,10,10,255,20,20,20,255,30,30,30,255]);
  expect(found.find(x => x.name === 'BI2')!.bytes).toHaveLength(32);
  expect([...found.find(x => x.name === 'Im')!.bytes!]).toEqual([10,10,10,255,20,20,20,255,30,30,30,255]);
});

it('decodes encoded four-component JPEG 2000 and JBIG2 MMR image fixtures', async () => {
  const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
  const jpx = c.register(c.stream(readFileSync(new URL('./fixtures/cmyk.jp2', import.meta.url)), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 1, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'JPXDecode', Decode: [1,0,1,0,1,0,1,0] }));
  const jbig = c.register(c.stream(readFileSync(new URL('./fixtures/mmr.jb2', import.meta.url)), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'JBIG2Decode' }));
  p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Jpx: jpx, Jbig: jbig } }));
  p.node.set(PDFName.of('Contents'), c.register(c.stream('/Jpx Do /Jbig Do')));
  const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
  const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
  expect([...found.find(x => x.name === 'Jpx')!.bytes!]).toEqual([255,0,0,255,255,0,0,255]);
  const monochrome = found.find(x => x.name === 'Jbig')!.bytes!;
  expect(monochrome).toHaveLength(32);
  expect(new Set(Array.from(monochrome).filter((_, i) => i % 4 === 0)).size).toBe(2);
});

it('extracts TIFF and PNG predicted indexed, CMYK and one-bit images', async () => {
  const pdf = await PDFDocument.create(), c = pdf.context, p = pdf.addPage();
  const make = (data: number[], extra: Record<string, unknown>) => c.register(c.stream(zlibSync(Uint8Array.from(data)), { Type: 'XObject', Subtype: 'Image', Height: 1, Filter: 'FlateDecode', ...extra } as Parameters<typeof c.stream>[1]));
  const indexed = make([0x10], { Width: 2, BitsPerComponent: 4, ColorSpace: ['Indexed', 'DeviceRGB', 1, PDFHexString.of('000000FF0000')], DecodeParms: { Predictor: 2, Columns: 2, BitsPerComponent: 4 } });
  const cmyk = make([1,0,255,255,0, 0,0,0,0], { Width: 2, BitsPerComponent: 8, ColorSpace: 'DeviceCMYK', DecodeParms: { Predictor: 15, Colors: 4, Columns: 2 } });
  const packed = make([0,0x80], { Width: 2, BitsPerComponent: 1, ColorSpace: 'DeviceGray', DecodeParms: { Predictor: 15, Columns: 2, BitsPerComponent: 1 } });
  p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Indexed: indexed, Cmyk: cmyk, Packed: packed } }));
  p.node.set(PDFName.of('Contents'), c.register(c.stream('/Indexed Do /Cmyk Do /Packed Do')));
  const bytes = await pdf.save(), sources = new Map([['s', { id: 's', bytes } as Source]]);
  const found = await extractEmbeddedImages(doc, sources, new AbortController().signal, async rgba => new Uint8Array(rgba), () => {});
  expect([...found.find(x => x.name === 'Indexed')!.bytes!]).toEqual([255,0,0,255,255,0,0,255]);
  expect([...found.find(x => x.name === 'Cmyk')!.bytes!]).toEqual([255,0,0,255,255,0,0,255]);
  expect([...found.find(x => x.name === 'Packed')!.bytes!]).toEqual([255,255,255,255,0,0,0,255]);
});
