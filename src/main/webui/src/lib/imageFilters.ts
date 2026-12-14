import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

const key = (s: string) => PDFName.of(s);
const value = (d: PDFDict, s: string, fallback: number) => { const n = d.lookup(key(s)); return n instanceof PDFNumber ? n.asNumber() : fallback; };

/** Reverse PDF TIFF or PNG prediction after decompression, including packed samples. */
export function reversePredictor(data: Uint8Array, params?: PDFDict): Uint8Array {
  if (!params) return data;
  const predictor = value(params, 'Predictor', 1);
  if (predictor === 1) return data;
  const colors = value(params, 'Colors', 1), bits = value(params, 'BitsPerComponent', 8), columns = value(params, 'Columns', 1);
  if (![1, 2, 4, 8, 16].includes(bits) || !Number.isSafeInteger(colors * columns) || colors < 1 || columns < 1 || colors * columns * bits > 268435456) throw new Error('Invalid predictor parameters');
  const row = Math.ceil(colors * columns * bits / 8);
  if (predictor === 2) {
    if (data.length % row) throw new Error('Invalid TIFF predictor data');
    const out = data.slice(), max = 2 ** bits - 1;
    for (let y = 0; y < out.length; y += row) {
      const get = (i: number) => { let v = 0; for (let b = 0; b < bits; b++) { const p = i * bits + b; v = v * 2 + ((out[y + (p >> 3)] >> (7 - (p & 7))) & 1); } return v; };
      const set = (i: number, v: number) => { for (let b = 0; b < bits; b++) { const p = i * bits + b, mask = 1 << (7 - (p & 7)); out[y + (p >> 3)] = (out[y + (p >> 3)] & ~mask) | (((v >> (bits - b - 1)) & 1) ? mask : 0); } };
      for (let i = colors; i < columns * colors; i++) set(i, (get(i) + get(i - colors)) & max);
    }
    return out;
  }
  if (predictor < 10 || predictor > 15 || data.length % (row + 1)) throw new Error('Invalid PNG predictor data');
  const out = new Uint8Array(data.length / (row + 1) * row), bpp = Math.ceil(colors * bits / 8);
  for (let y = 0; y < out.length / row; y++) {
    const filter = data[y * (row + 1)]; if (filter > 4) throw new Error('Invalid PNG predictor');
    for (let x = 0; x < row; x++) {
      const left = x >= bpp ? out[y * row + x - bpp] : 0, up = y ? out[(y - 1) * row + x] : 0, upperLeft = y && x >= bpp ? out[(y - 1) * row + x - bpp] : 0;
      const p = left + up - upperLeft, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upperLeft);
      const prediction = filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : filter === 4 ? (pa <= pb && pa <= pc ? left : pb <= pc ? up : upperLeft) : 0;
      out[y * row + x] = (data[y * (row + 1) + 1 + x] + prediction) & 255;
    }
  }
  return out;
}

/** Decode a filter chain, applying each filter's predictor before the next filter. */
export function decodeImageFilters(stream: PDFRawStream, count?: number): Uint8Array {
  const dict = stream.dict, filters = dict.lookup(key('Filter')), parms = dict.lookup(key('DecodeParms'));
  const list = filters instanceof PDFArray ? filters.asArray().map((_, i) => filters.lookup(i)) : filters ? [filters] : [];
  let data = stream.getContents();
  for (let i = 0; i < Math.min(count ?? list.length, list.length); i++) {
    const filter = list[i]; if (!(filter instanceof PDFName)) throw new Error('Invalid filter');
    const param = parms instanceof PDFArray ? parms.lookup(i) : parms;
    const d = dict.context.obj({}); d.set(key('Filter'), filter); if (param instanceof PDFDict) d.set(key('DecodeParms'), param);
    data = decodePDFRawStream(PDFRawStream.of(d, data)).decode();
    if (filter === key('FlateDecode') || filter === key('LZWDecode')) data = reversePredictor(data, param instanceof PDFDict ? param : undefined);
  }
  return data;
}
