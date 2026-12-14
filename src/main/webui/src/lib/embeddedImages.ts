import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import { MAX_PIXELS, MAX_SIDE_PX } from './rasterBudget';
import { AppError } from './errors';
import { isSafeComparisonSource } from './compareSafety';
import type { Doc, Sources } from './types';
import { decodePageContent } from './contentStreams';
import { tokenizeContent } from './contentText';
import { splitInlineImages } from './inlineImages';
import { decodeImageFilters } from './imageFilters';
import { Jbig2Image, JpxImage } from './pdfImageWasm';
import { JpegImage } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs';

export interface EmbeddedImage { page: number; name: string; width: number; height: number; format?: 'jpg' | 'png'; bytes?: Uint8Array }
const key = (s: string) => PDFName.of(s);
const name = (v: unknown) => v instanceof PDFName ? v.decodeText() : '';
const number = (v: unknown) => v instanceof PDFNumber ? v.asNumber() : 0;

/** Convert supported 8-bit samples without changing their values. */
export function samplesToRgba(data: Uint8Array, width: number, height: number, channels: 1 | 3): Uint8ClampedArray {
  if (!Number.isSafeInteger(width * height) || width <= 0 || height <= 0 || width > MAX_SIDE_PX || height > MAX_SIDE_PX || width * height > MAX_PIXELS || data.length !== width * height * channels) throw new Error('Invalid image samples');
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    out[i * 4] = data[i * channels]; out[i * 4 + 1] = data[i * channels + (channels === 3 ? 1 : 0)]; out[i * 4 + 2] = data[i * channels + (channels === 3 ? 2 : 0)]; out[i * 4 + 3] = 255;
  }
  return out;
}

/** Decode packed PDF samples, applying the image Decode mapping and colour-key mask. */
export function decodeSamples(data: Uint8Array, width: number, height: number, bits: number, color: 'gray' | 'rgb' | 'cmyk' | 'indexed', decode?: number[], palette?: Uint8Array, mask?: number[], hival = palette ? palette.length / 3 - 1 : 0): Uint8ClampedArray {
  if (width <= 0 || height <= 0 || width > MAX_SIDE_PX || height > MAX_SIDE_PX || width * height > MAX_PIXELS || ![1, 2, 4, 8].includes(bits)) throw new Error('Invalid image');
  const channels = color === 'rgb' ? 3 : color === 'cmyk' ? 4 : 1;
  const rowBytes = Math.ceil(width * channels * bits / 8), max = (1 << bits) - 1;
  if (data.length !== rowBytes * height || (color === 'indexed' && !palette)) throw new Error('Invalid samples');
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const raw: number[] = [], values: number[] = [];
    for (let c = 0; c < channels; c++) {
      const offset = (x * channels + c) * bits;
      const sample = (data[y * rowBytes + (offset >> 3)] >> (8 - bits - (offset & 7))) & max;
      raw.push(sample);
      const low = decode?.[2 * c] ?? 0, high = decode?.[2 * c + 1] ?? (color === 'indexed' ? max : 1);
      const mapped = low + sample / max * (high - low);
      values.push(color === 'indexed' ? mapped : Math.max(0, Math.min(1, mapped)));
    }
    let rgb: number[];
    if (color === 'indexed') { const i = Math.min(hival, Math.max(0, Math.round(values[0]))) * 3; if (i + 2 >= palette!.length) throw new Error('Invalid palette'); rgb = [...palette!.subarray(i, i + 3)]; }
    else if (color === 'gray') rgb = Array(3).fill(values[0] * 255);
    else if (color === 'rgb') rgb = values.map(v => v * 255);
    else rgb = values.slice(0, 3).map(v => 255 * (1 - Math.min(1, v + values[3])));
    const i = (y * width + x) * 4; out.set(rgb, i);
    out[i + 3] = mask && raw.every((v, c) => v >= mask[c * 2] && v <= mask[c * 2 + 1]) ? 0 : 255;
  }
  return out;
}
const numbers = (value: unknown): number[] | undefined => value instanceof PDFArray ? value.asArray().map((_, i) => number(value.lookup(i))) : undefined;
const finalDecodeParams = (dict: PDFDict): unknown => {
  const params = dict.lookup(key('DecodeParms'));
  return params instanceof PDFArray ? params.lookup(params.size() - 1) : params;
};
async function rawRgba(stream: PDFRawStream, resources: PDFDict | undefined, compressed?: (bytes: Uint8Array, mime: string, width: number, height: number) => Promise<Uint8ClampedArray>): Promise<Uint8ClampedArray> {
  const dict = stream.dict, w = number(dict.lookup(key('Width'))), h = number(dict.lookup(key('Height'))), bits = number(dict.lookup(key('BitsPerComponent'))) || (dict.lookup(key('ImageMask')) === PDFBool.True ? 1 : 0);
  const imageMask = dict.lookup(key('ImageMask')) === PDFBool.True;
  let cs = dict.lookup(key('ColorSpace'));
  const spaces = resources?.lookup(key('ColorSpace'));
  if (cs instanceof PDFName && spaces instanceof PDFDict && spaces.has(cs)) cs = spaces.lookup(cs);
  let color: 'gray' | 'rgb' | 'cmyk' | 'indexed'; let palette: Uint8Array | undefined;
  const n = name(cs);
  const filter = dict.lookup(key('Filter'));
  const filters = filter instanceof PDFArray ? filter.asArray().map((_, i) => name(filter.lookup(i))) : filter ? [name(filter)] : [];
  const filterName = filters.at(-1) ?? '';
  let encoded = stream.getContents();
  if (filters.length > 1 && (['DCTDecode', 'JPXDecode', 'CCITTFaxDecode', 'JBIG2Decode'].includes(filterName))) {
    encoded = decodeImageFilters(stream, filters.length - 1);
  }
  let hival: number | undefined;
  if (imageMask || n === 'DeviceGray') color = 'gray'; else if (n === 'DeviceRGB') color = 'rgb'; else if (n === 'DeviceCMYK') color = 'cmyk';
  else if (cs instanceof PDFArray && name(cs.lookup(0)) === 'Indexed') {
    color = 'indexed'; const table = cs.lookup(3), base = name(cs.lookup(1)); hival = number(cs.lookup(2));
    let lookup: Uint8Array | undefined;
    if (table instanceof PDFString || table instanceof PDFHexString) lookup = table.asBytes();
    else if (table instanceof PDFRawStream) lookup = decodePDFRawStream(table).decode();
    const baseColor = base === 'DeviceGray' ? 'gray' : base === 'DeviceRGB' ? 'rgb' : base === 'DeviceCMYK' ? 'cmyk' : undefined;
    if (!lookup || !baseColor || !Number.isInteger(hival) || hival < 0 || hival > 255) throw new Error('Invalid palette');
    const count = hival + 1, channels = baseColor === 'gray' ? 1 : baseColor === 'rgb' ? 3 : 4;
    if (lookup.length < count * channels) throw new Error('Invalid palette');
    const converted = decodeSamples(lookup.subarray(0, count * channels), count, 1, 8, baseColor);
    palette = new Uint8Array(count * 3); for (let i = 0; i < count; i++) palette.set(converted.subarray(i * 4, i * 4 + 3), i * 3);
  } else if (!cs && filterName === 'JPXDecode') color = 'rgb';
  else throw new Error('Unsupported colour space');
  const mask = dict.lookup(key('Mask'));
  let rgba: Uint8ClampedArray;
  if (filterName === 'DCTDecode') {
    const params = finalDecodeParams(dict);
    const transform = params instanceof PDFDict ? params.lookup(key('ColorTransform')) : undefined;
    const jpeg = new JpegImage({ colorTransform: transform instanceof PDFNumber ? transform.asNumber() : undefined }); jpeg.parse(encoded);
    if (jpeg.width !== w || jpeg.height !== h || jpeg.numComponents !== (color === 'gray' ? 1 : color === 'rgb' ? 3 : color === 'cmyk' ? 4 : 1)) throw new Error('Invalid JPEG');
    const samples: Uint8Array = jpeg.getData({ width: w, height: h, isSourcePDF: true });
    rgba = decodeSamples(samples, w, h, 8, color, numbers(dict.lookup(key('Decode'))), palette, numbers(mask), hival);
  } else if (filterName === 'JPXDecode') {
    if (color === 'cmyk' && (dict.has(key('Decode')) || mask instanceof PDFArray)) {
      const samples = await JpxImage.instance.decode(encoded, { numComponents: 4 });
      rgba = decodeSamples(samples, w, h, 8, 'cmyk', numbers(dict.lookup(key('Decode'))), undefined, numbers(mask));
    } else {
    if (!compressed) throw new Error('Unsupported JPX');
    rgba = await compressed(encoded, 'image/jp2', w, h);
    if (rgba.length !== w * h * 4) throw new Error('Invalid JPX');
    if (dict.has(key('Decode')) || mask instanceof PDFArray) {
      if (color !== 'gray' && color !== 'rgb') throw new Error('Unsupported JPX mapping');
      const channels = color === 'gray' ? 1 : 3, samples = new Uint8Array(w * h * channels);
      for (let i = 0; i < w * h; i++) for (let j = 0; j < channels; j++) samples[i * channels + j] = rgba[i * 4 + j];
      const mapped = decodeSamples(samples, w, h, 8, color, numbers(dict.lookup(key('Decode'))), undefined, numbers(mask));
      for (let i = 0; i < w * h; i++) mapped[i * 4 + 3] = Math.round(mapped[i * 4 + 3] * rgba[i * 4 + 3] / 255);
      rgba = mapped;
    }
    }
  } else if (filterName === 'CCITTFaxDecode' || filterName === 'JBIG2Decode') {
    const params = finalDecodeParams(dict);
    const param = (n: string) => params instanceof PDFDict ? params.lookup(key(n)) : undefined;
    const bool = (n: string) => param(n) === PDFBool.True;
    const globalsStream = param('JBIG2Globals');
    let globals = globalsStream instanceof PDFRawStream ? (globalsStream.dict.has(key('Filter')) ? decodePDFRawStream(globalsStream).decode() : globalsStream.getContents()) : null;
    const strip = (b: Uint8Array) => b[0] === 0x97 && b[1] === 0x4a && b[2] === 0x42 && b[3] === 0x32 ? b.subarray((b[8] & 2) === 0 ? 13 : 9) : b;
    if (globals) globals = strip(globals);
    const options = filterName === 'CCITTFaxDecode' ? { K: number(param('K')), EndOfLine: bool('EndOfLine'), EncodedByteAlign: bool('EncodedByteAlign'), BlackIs1: bool('BlackIs1'), Columns: number(param('Columns')) || 1728, Rows: number(param('Rows')) } : undefined;
    const data = await Jbig2Image.instance.decode(strip(encoded), w, h, globals, options);
    rgba = decodeSamples(data, w, h, 1, color, numbers(dict.lookup(key('Decode'))), palette, numbers(mask), hival);
  } else {
    const data = filter ? decodeImageFilters(stream) : stream.getContents();
    rgba = decodeSamples(data, w, h, bits, color, numbers(dict.lookup(key('Decode'))), palette, numbers(mask), hival);
  }
  if (imageMask) for (let i = 0; i < w * h; i++) { const alpha = 255 - rgba[i * 4]; rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 0; rgba[i * 4 + 3] = alpha; }
  const alpha = dict.lookup(key('SMask')) ?? (mask instanceof PDFRawStream ? mask : undefined);
  if (alpha instanceof PDFRawStream) {
    const aw = number(alpha.dict.lookup(key('Width'))), ah = number(alpha.dict.lookup(key('Height')));
    const pixels = await rawRgba(alpha, resources, compressed), stencil = alpha.dict.lookup(key('ImageMask')) === PDFBool.True;
    const matte = numbers(alpha.dict.lookup(key('Matte')));
    let matteRgb: number[] | undefined;
    if (matte) {
      if (color === 'gray' && matte.length === 1) matteRgb = Array(3).fill(matte[0] * 255);
      else if (color === 'rgb' && matte.length === 3) matteRgb = matte.map(v => v * 255);
      else if (color === 'cmyk' && matte.length === 4) matteRgb = matte.slice(0, 3).map(v => 255 * (1 - Math.min(1, v + matte[3])));
      else throw new Error('Unsupported matte colour space');
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, sample = Math.min(ah - 1, Math.floor((y + 0.5) * ah / h)) * aw + Math.min(aw - 1, Math.floor((x + 0.5) * aw / w));
      const opacity = pixels[sample * 4 + (stencil ? 3 : 0)] / 255;
      if (matteRgb) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = opacity ? (rgba[i * 4 + c] - matteRgb[c] * (1 - opacity)) / opacity : 0;
      rgba[i * 4 + 3] = Math.round(rgba[i * 4 + 3] * opacity);
    }
  }
  return rgba;
}

export async function extractEmbeddedImages(doc: Doc, sources: Sources, signal: AbortSignal, png: (rgba: Uint8ClampedArray, w: number, h: number) => Promise<Uint8Array>, progress: (n: number, total: number) => void, compressed?: (bytes: Uint8Array, mime: string, width: number, height: number) => Promise<Uint8ClampedArray>): Promise<EmbeddedImage[]> {

  const pages = doc.pages;
  const result: EmbeddedImage[] = [];
  const loaded = new Map<string, PDFDocument>();
  const check = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  for (const [i, page] of pages.entries()) {
    check();
    await new Promise<void>(resolve => setTimeout(resolve, 0)); check();
    if (page.src !== null && !!sources.get(page.src) && isSafeComparisonSource(sources.get(page.src)!, doc, sources)) {
      const source = sources.get(page.src);
      if (!source) throw new AppError(t => t.embeddedImages.failed);
      if (!source.encrypted) {
        let pdf = loaded.get(page.src);
        if (!pdf) { pdf = await PDFDocument.load(source.bytes, { updateMetadata: false }); loaded.set(page.src, pdf); }
        const visited = new Set<PDFRawStream>();
        const walk = async (resources: PDFDict | undefined, content: Uint8Array) => {
          let used: Set<string>, inline: PDFRawStream[];
          try {
            const split = splitInlineImages(content, pdf!.context, resources); inline = split.images;
            const tokens = tokenizeContent(split.content);
            used = new Set(tokens.flatMap((token, j) => token.kind === 'word' && token.value === 'Do' && tokens[j - 1]?.kind === 'name' ? [PDFName.of(tokens[j - 1].value!).decodeText()] : []));
          } catch { result.push({ page: i + 1, name: 'BI', width: 0, height: 0 }); return; }
          const objects = resources?.lookup(key('XObject'));
          const entries: [string, PDFRawStream][] = inline.map((stream, n) => [`BI${n + 1}`, stream]);
          if (objects instanceof PDFDict) for (const [label] of objects.entries()) {
            if (!used.has(label.decodeText())) continue;
            const stream = objects.lookup(label);
            if (stream instanceof PDFRawStream && !visited.has(stream)) { visited.add(stream); entries.push([label.decodeText(), stream]); }
          }
          for (const [label, stream] of entries) {
            check();
            const dict = stream.dict, subtype = name(dict.lookup(key('Subtype')));
            if (subtype === 'Form') { await walk((dict.lookup(key('Resources')) as PDFDict | undefined) ?? resources, decodePDFRawStream(stream).decode()); continue; }
            if (subtype !== 'Image' && !label.startsWith('BI')) continue;
            const w = number(dict.lookup(key('Width'))), h = number(dict.lookup(key('Height')));
            const item: EmbeddedImage = { page: i + 1, name: label, width: w, height: h };
            result.push(item);
            const filter = dict.lookup(key('Filter'));
            let jpegSpace = dict.lookup(key('ColorSpace'));
            const spaces = resources?.lookup(key('ColorSpace'));
            if (jpegSpace instanceof PDFName && spaces instanceof PDFDict && spaces.has(jpegSpace)) jpegSpace = spaces.lookup(jpegSpace);
            if (name(filter) === 'DCTDecode' && !(finalDecodeParams(dict) instanceof PDFDict && (finalDecodeParams(dict) as PDFDict).has(key('ColorTransform'))) && !dict.has(key('SMask')) && !dict.has(key('Mask')) && !dict.has(key('Decode')) && (name(jpegSpace) === 'DeviceRGB' || name(jpegSpace) === 'DeviceGray')) { item.format = 'jpg'; item.bytes = stream.getContents().slice(); continue; }
            try {
              if (!Number.isSafeInteger(w * h) || w <= 0 || h <= 0 || w > MAX_SIDE_PX || h > MAX_SIDE_PX || w * h > MAX_PIXELS) continue;
              const rgba = await rawRgba(stream, resources, compressed);
              item.bytes = await png(rgba, w, h); check(); item.format = 'png';
            } catch (e) { check(); if (e instanceof DOMException && e.name === 'AbortError') throw e; }
          }
        };
        const resources = pdf.getPage(page.index).node.Resources();
        await walk(resources, decodePageContent(pdf.getPage(page.index)));
      }
    }
    progress(i + 1, pages.length);
  }
  check(); return result;
}
