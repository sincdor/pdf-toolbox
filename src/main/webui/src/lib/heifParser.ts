/** Bounded ISO BMFF metadata inspection. It never decodes image data. */
export interface HeifItem { id: number; type: string; width?: number; height?: number; rotation?: number; mirror?: number }
export interface HeifInfo { brands: string[]; primary?: number; sequence: boolean; handler?: string; items: HeifItem[]; inspectedItems: HeifItem[] }
type Box = { type: string; start: number; end: number };
export function parseHeif(data: Uint8Array): HeifInfo {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const need = (p: number, n: number, end: number) => { if (p < 0 || n < 0 || p + n > end) throw new Error('Invalid HEIF box'); };
  const u8 = (p: number, end: number) => { need(p, 1, end); return v.getUint8(p); };
  const u16 = (p: number, end: number) => { need(p, 2, end); return v.getUint16(p); };
  const u32 = (p: number, end: number) => { need(p, 4, end); return v.getUint32(p); };
  const str = (p: number, n: number, end: number) => { need(p, n, end); return String.fromCharCode(...data.subarray(p, p + n)); };
  const boxes = (start: number, end: number): Box[] => {
    const out: Box[] = [];
    while (start < end) {
      need(start, 8, end); let size = u32(start, end), header = 8;
      const type = str(start + 4, 4, end);
      if (size === 1) { need(start, 16, end); const big = v.getBigUint64(start + 8); if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid HEIF box'); size = Number(big); header = 16; }
      if (size === 0) size = end - start;
      if (size < header || start + size > end) throw new Error('Invalid HEIF box');
      out.push({ type, start: start + header, end: start + size }); start += size;
    }
    return out;
  };
  const root = boxes(0, data.length), ftyp = root.find(b => b.type === 'ftyp');
  if (!ftyp) throw new Error('Missing HEIF ftyp');
  need(ftyp.start, 8, ftyp.end);
  const brands = [str(ftyp.start, 4, ftyp.end)];
  for (let p = ftyp.start + 8; p + 4 <= ftyp.end; p += 4) brands.push(str(p, 4, ftyp.end));
  const info: HeifInfo = { brands, sequence: root.some(b => b.type === 'moov'), items: [], inspectedItems: [] };
  const meta = root.find(b => b.type === 'meta'); if (!meta) return info;
  need(meta.start, 4, meta.end);
  const children = boxes(meta.start + 4, meta.end), byId = new Map<number, HeifItem>(), excluded = new Set<number>();
  const pitm = children.find(b => b.type === 'pitm');
  if (pitm) info.primary = u8(pitm.start, pitm.end) === 0 ? u16(pitm.start + 4, pitm.end) : u32(pitm.start + 4, pitm.end);
  const hdlr = children.find(b => b.type === 'hdlr'); if (hdlr) info.handler = str(hdlr.start + 8, 4, hdlr.end);
  const iinf = children.find(b => b.type === 'iinf');
  if (iinf) {
    const version = u8(iinf.start, iinf.end), offset = iinf.start + 4 + (version === 0 ? 2 : 4);
    for (const b of boxes(offset, iinf.end)) if (b.type === 'infe') {
      const ver = u8(b.start, b.end); if (ver !== 2 && ver !== 3) continue;
      const id = ver === 2 ? u16(b.start + 4, b.end) : u32(b.start + 4, b.end);
      const type = str(b.start + (ver === 2 ? 8 : 10), 4, b.end); byId.set(id, { id, type });
      if (u32(b.start, b.end) & 1) excluded.add(id); // infe hidden-item flag
    }
  }
  const iref = children.find(b => b.type === 'iref');
  if (iref) { const wide = u8(iref.start, iref.end) !== 0; for (const b of boxes(iref.start + 4, iref.end)) {
    const step = wide ? 4 : 2, readId = wide ? u32 : u16;
    if (b.type === 'thmb' || b.type === 'auxl') excluded.add(readId(b.start, b.end));
    if (b.type === 'dimg') {
      const count = u16(b.start + step, b.end);
      for (let i = 0; i < count; i++) excluded.add(readId(b.start + step + 2 + i * step, b.end));
    }
  } }
  const iprp = children.find(b => b.type === 'iprp');
  if (iprp) {
    const parts = boxes(iprp.start, iprp.end), ipco = parts.find(b => b.type === 'ipco');
    const props = ipco ? boxes(ipco.start, ipco.end) : [];
    for (const ipma of parts.filter(b => b.type === 'ipma')) {
      const ver = u8(ipma.start, ipma.end), flags = u32(ipma.start, ipma.end) & 0xffffff, count = u32(ipma.start + 4, ipma.end); let p = ipma.start + 8;
      for (let i = 0; i < count; i++) {
        const id = ver < 1 ? u16(p, ipma.end) : u32(p, ipma.end); p += ver < 1 ? 2 : 4;
        const n = u8(p++, ipma.end), item = byId.get(id);
        for (let j = 0; j < n; j++) {
          const index = flags & 1 ? u16(p, ipma.end) & 0x7fff : u8(p, ipma.end) & 0x7f; p += flags & 1 ? 2 : 1;
          const prop = props[index - 1]; if (!item || !prop) continue;
          if (prop.type === 'ispe') { item.width = u32(prop.start + 4, prop.end); item.height = u32(prop.start + 8, prop.end); }
          if (prop.type === 'irot') item.rotation = u8(prop.start, prop.end) & 3;
          if (prop.type === 'imir') item.mirror = u8(prop.start, prop.end) & 1;
        }
      }
    }
  }
  info.inspectedItems = [...byId.values()].filter(item => ['hvc1', 'hev1', 'grid', 'iden', 'av01'].includes(item.type));
  info.items = info.inspectedItems.filter(item => !excluded.has(item.id));
  return info;
}
