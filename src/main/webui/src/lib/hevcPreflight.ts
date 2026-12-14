import { MAX_PIXELS, MAX_SIDE_PX } from './rasterBudget';

/** Read HEVC SPS coded dimensions, before invoking the decoder. */
export function hevcSpsDimensions(nal: Uint8Array): [number, number] {
  if (nal.length < 4 || (nal[0] >> 1 & 63) !== 33) throw Error('Invalid SPS');
  const rbsp: number[] = [];
  for (let i = 2; i < nal.length; i++) {
    if (i >= 4 && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0) continue;
    rbsp.push(nal[i]);
  }
  let bit = 0;
  const read = (n: number) => { if (bit + n > rbsp.length * 8) throw Error('Truncated SPS'); let x = 0; while (n--) x = x * 2 + ((rbsp[bit >> 3] >> (7 - (bit++ & 7))) & 1); return x; };
  const skip = (n: number) => { while (n > 0) { const k = Math.min(n, 24); read(k); n -= k; } };
  const ue = () => { let zeros = 0; while (!read(1)) if (++zeros > 30) throw Error('Invalid SPS'); return 2 ** zeros - 1 + read(zeros); };
  skip(4); const sublayers = read(3); skip(1); skip(96);
  const flags = Array.from({ length: sublayers }, () => [read(1), read(1)]);
  if (sublayers) skip((8 - sublayers) * 2);
  for (const [profile, level] of flags) { if (profile) skip(88); if (level) skip(8); }
  ue(); const chroma = ue(); if (chroma > 3) throw Error('Invalid SPS'); if (chroma === 3) skip(1);
  const width = ue(), height = ue();
  if (!width || !height) throw Error('Invalid SPS');
  return [width, height];
}

/** Validate every decoder configuration and reject in-band parameter sets conservatively. */
export function validateHevcConfigurations(data: Uint8Array): void {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let configs = 0;
  const boxes = (start: number, end: number) => {
    const result: { type: string; body: number; end: number }[] = [];
    while (start < end) {
      if (start + 8 > end) throw Error('Invalid box');
      let size = v.getUint32(start), header = 8;
      if (size === 1) { if (start + 16 > end) throw Error('Invalid box'); size = Number(v.getBigUint64(start + 8)); header = 16; }
      if (!size) size = end - start;
      if (!Number.isSafeInteger(size) || size < header || start + size > end) throw Error('Invalid box');
      result.push({ type: String.fromCharCode(...data.subarray(start + 4, start + 8)), body: start + header, end: start + size }); start += size;
    }
    return result;
  };
  const meta = boxes(0, data.length).find(b => b.type === 'meta');
  if (!meta) throw Error('Missing meta');
  const iprp = boxes(meta.body + 4, meta.end).find(b => b.type === 'iprp');
  if (!iprp) throw Error('Missing properties');
  const ipco = boxes(iprp.body, iprp.end).find(b => b.type === 'ipco');
  if (!ipco) throw Error('Missing properties');
  for (const prop of boxes(ipco.body, ipco.end).filter(b => b.type === 'hvcC')) {
    const start = prop.body, end = prop.end;
    if (start + 23 > end) throw Error('Invalid HEVC configuration');
    if ((data[start + 21] & 3) !== 3) throw Error('Unsupported NAL length');
    configs++; let p = start + 23, found = false;
    const arrays = data[start + 22];
    for (let a = 0; a < arrays; a++) {
      if (p + 3 > end) throw Error('Invalid HEVC configuration');
      const type = data[p++] & 63, count = v.getUint16(p); p += 2;
      for (let n = 0; n < count; n++) {
        if (p + 2 > end) throw Error('Invalid HEVC configuration');
        const length = v.getUint16(p); p += 2;
        if (!length || p + length > end) throw Error('Invalid HEVC configuration');
        if (length < 2 || (data[p] >> 1 & 63) !== type) throw Error('Invalid NAL type');
        if (type === 33) { const [w, h] = hevcSpsDimensions(data.subarray(p, p + length)); if (w > MAX_SIDE_PX || h > MAX_SIDE_PX || w * h > MAX_PIXELS) throw Error('HEVC budget'); found = true; }
        p += length;
      }
    }
    if (!found || p !== end) throw Error('Missing SPS');
  }
  if (!configs) throw Error('Missing HEVC configuration');
}

/** Inspect all coded item extents: in-band parameter sets could override hvcC. */
export function validateHevcItemData(data: Uint8Array, items: { id: number; type: string }[]): void {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const boxes = (start: number, end: number) => {
    const out: { type: string; body: number; end: number }[] = [];
    while (start < end) {
      if (start + 8 > end) throw Error('Invalid box');
      let size = v.getUint32(start), header = 8;
      if (size === 1) { if (start + 16 > end) throw Error('Invalid box'); size = Number(v.getBigUint64(start + 8)); header = 16; }
      if (!size) size = end - start;
      if (!Number.isSafeInteger(size) || size < header || start + size > end) throw Error('Invalid box');
      out.push({ type: String.fromCharCode(...data.subarray(start + 4, start + 8)), body: start + header, end: start + size }); start += size;
    }
    return out;
  };
  const meta = boxes(0, data.length).find(x => x.type === 'meta'); if (!meta) throw Error('Missing meta');
  const children = boxes(meta.body + 4, meta.end), iloc = children.find(x => x.type === 'iloc'), idat = children.find(x => x.type === 'idat');
  if (!iloc) throw Error('Missing iloc');
  let p = iloc.body;
  const read = (n: number) => { if (n > 8 || p + n > iloc.end) throw Error('Invalid iloc'); let value = 0; while (n--) { value = value * 256 + data[p++]; if (!Number.isSafeInteger(value)) throw Error('Invalid iloc'); } return value; };
  const version = read(1); read(3); if (version > 2) throw Error('Unsupported iloc');
  const sizes = read(1), sizes2 = read(1), offsetSize = sizes >> 4, lengthSize = sizes & 15, baseSize = sizes2 >> 4, indexSize = version ? sizes2 & 15 : 0;
  const count = read(version < 2 ? 2 : 4), remaining = new Set(items.map(item => item.id));
  const types = new Map(items.map(item => [item.id, item.type]));
  for (let i = 0; i < count; i++) {
    const id = read(version < 2 ? 2 : 4), method = version ? read(2) & 15 : 0, reference = read(2), base = read(baseSize), extents = read(2);
    const pieces: Uint8Array[] = [];
    for (let j = 0; j < extents; j++) {
      if (indexSize) read(indexSize);
      const offset = read(offsetSize), length = read(lengthSize);
      if (!remaining.has(id)) continue;
      if (reference || method > 1 || (method === 1 && !idat)) throw Error('Unsupported HEVC location');
      const start = base + offset + (method === 1 ? idat!.body : 0), end = start + length;
      if (!length || !Number.isSafeInteger(end) || end > (method === 1 ? idat!.end : data.length)) throw Error('Invalid extent');
      pieces.push(data.subarray(start, end));
    }
    if (!remaining.has(id)) continue;
    remaining.delete(id);
    const payload = new Uint8Array(pieces.reduce((n, part) => n + part.length, 0)); let at = 0;
    for (const part of pieces) { payload.set(part, at); at += part.length; }
    const view = new DataView(payload.buffer); at = 0;
    if (types.get(id) === 'grid') {
      if (payload.length < 8 || payload[0] !== 0) throw Error('Invalid grid');
      const wide = payload[1] & 1;
      if (wide && payload.length < 12) throw Error('Invalid grid');
      const width = wide ? view.getUint32(4) : view.getUint16(4), height = wide ? view.getUint32(8) : view.getUint16(6);
      if (!width || !height || width > MAX_SIDE_PX || height > MAX_SIDE_PX || width * height > MAX_PIXELS) throw Error('Grid budget');
      continue;
    }
    while (at < payload.length) {
      if (at + 6 > payload.length) throw Error('Invalid NAL');
      const length = view.getUint32(at); at += 4;
      if (length < 2 || at + length > payload.length) throw Error('Invalid NAL');
      const type = payload[at] >> 1 & 63;
      if (type === 32 || type === 33 || type === 34) throw Error('In-band parameter set');
      at += length;
    }
    if (!payload.length) throw Error('Empty image');
  }
  if (remaining.size) throw Error('Missing image extent');
}
