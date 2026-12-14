import { MAX_PIXELS, MAX_SIDE_PX } from './rasterBudget';
import { AppError } from './errors';

/** Repackage the first independently decodable HEVC sample as a HEIF image item. */
export function heifFirstFrame(data: Uint8Array): Uint8Array {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  type Box = { type: string; start: number; end: number; body: number };
  const boxes = (start: number, end: number): Box[] => {
    const out: Box[] = [];
    while (start < end) {
      if (start + 8 > end) throw Error('Invalid box');
      let size = v.getUint32(start), header = 8;
      if (size === 1) { if (start + 16 > end) throw Error('Invalid box'); const n = v.getBigUint64(start + 8); if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Invalid box'); size = Number(n); header = 16; }
      if (!size) size = end - start;
      if (size < header || start + size > end) throw Error('Invalid box');
      out.push({ type: String.fromCharCode(...data.subarray(start + 4, start + 8)), start, end: start + size, body: start + header }); start += size;
    }
    return out;
  };
  const child = (b: Box, type: string, skip = 0) => { const x = boxes(b.body + skip, b.end).find(x => x.type === type); if (!x) throw Error('Missing box'); return x; };
  const u32 = (p: number, end: number) => { if (p + 4 > end) throw Error('Invalid box'); return v.getUint32(p); };
  const root: Box = { type: '', start: 0, body: 0, end: data.length };
  const moov = child(root, 'moov');
  for (const track of boxes(moov.body, moov.end).filter(x => x.type === 'trak')) {
    try {
      const mdia = child(track, 'mdia'), hdlr = child(mdia, 'hdlr');
      if (String.fromCharCode(...data.subarray(hdlr.body + 8, hdlr.body + 12)) !== 'vide' && String.fromCharCode(...data.subarray(hdlr.body + 8, hdlr.body + 12)) !== 'pict') continue;
      const stbl = child(child(child(mdia, 'minf'), 'stbl'), 'stsd');
      const entry = boxes(stbl.body + 8, stbl.end).find(x => x.type === 'hvc1' || x.type === 'hev1');
      if (!entry || entry.body + 78 > entry.end) continue;
      const width = v.getUint16(entry.body + 24), height = v.getUint16(entry.body + 26);
      if (!width || !height) throw Error('Invalid dimensions');
      if (width > MAX_SIDE_PX || height > MAX_SIDE_PX || width * height > MAX_PIXELS) throw new AppError(t => t.errors.imageTooLarge);
      const config = child(entry, 'hvcC', 78);
      const table = child(child(mdia, 'minf'), 'stbl');
      const stsz = child(table, 'stsz'), stco = boxes(table.body, table.end).find(x => x.type === 'stco' || x.type === 'co64');
      if (!stco || u32(stsz.body + 8, stsz.end) < 1 || u32(stco.body + 4, stco.end) < 1) throw Error('Missing sample');
      const size = u32(stsz.body + 4, stsz.end) || u32(stsz.body + 12, stsz.end);
      const offset = stco.type === 'stco' ? u32(stco.body + 8, stco.end) : Number(v.getBigUint64(stco.body + 8));
      if (!size || !Number.isSafeInteger(offset) || offset + size > data.length) throw Error('Invalid sample');
      const stss = boxes(table.body, table.end).find(x => x.type === 'stss');
      if (stss && (!u32(stss.body + 4, stss.end) || u32(stss.body + 8, stss.end) !== 1)) throw Error('First frame is not independent');
      const cat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
      const n32 = (n: number) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
      const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
      const box = (name: string, ...parts: Uint8Array[]) => { const contents = cat(...parts); return cat(n32(contents.length + 8), ascii(name), contents); };
      const full = new Uint8Array(4), id = new Uint8Array([0, 1]);
      const ftyp = box('ftyp', ascii('heic'), n32(0), ascii('mif1heic'));
      const pitm = box('pitm', full, id);
      const infe = box('infe', new Uint8Array([2, 0, 0, 0]), id, new Uint8Array(2), ascii('hvc1'), new Uint8Array(1));
      const iinf = box('iinf', full, id, infe);
      const ispe = box('ispe', full, n32(width), n32(height));
      const ipco = box('ipco', data.slice(config.start, config.end), ispe);
      const ipma = box('ipma', full, n32(1), id, new Uint8Array([2, 0x81, 0x82]));
      const iprp = box('iprp', ipco, ipma);
      const h = box('hdlr', full, n32(0), ascii('pict'), new Uint8Array(12), new Uint8Array(1));
      const makeMeta = (sampleOffset: number) => box('meta', full, h, pitm, iinf, box('iloc', full, new Uint8Array([0x44, 0]), id, id, new Uint8Array(2), id, n32(sampleOffset), n32(size)), iprp);
      const meta = makeMeta(ftyp.length + makeMeta(0).length + 8);
      return cat(ftyp, meta, box('mdat', data.slice(offset, offset + size)));
    } catch (e) { if (e instanceof AppError) throw e; }
  }
  throw new AppError(t => t.heif.noStill);
}
