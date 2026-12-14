/** Read Unicode coverage from a TrueType cmap, rejecting malformed or unsupported fonts. */
export function trueTypeCoverage(bytes: Uint8Array): ((codePoint: number) => boolean) | undefined {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (o: number) => view.getUint16(o), u32 = (o: number) => view.getUint32(o);
    if (u32(0) !== 0x00010000 && u32(0) !== 0x74727565) return undefined;
    const count = u16(4); let cmap = 0, cmapLength = 0, maxp = 0;
    for (let i = 0; i < count; i++) {
      const p = 12 + i * 16, tag = u32(p), offset = u32(p + 8), length = u32(p + 12);
      if (offset + length > bytes.length) return undefined;
      if (tag === 0x636d6170) { cmap = offset; cmapLength = length; }
      if (tag === 0x6d617870 && length >= 6) maxp = offset;
    }
    if (!cmap || !maxp || cmapLength < 4) return undefined;
    const glyphCount = u16(maxp + 4), tables: { offset: number; end: number; format: number }[] = [];
    for (let i = 0; i < u16(cmap + 2); i++) {
      const p = cmap + 4 + i * 8;
      if (p + 8 > cmap + cmapLength) return undefined;
      const platform = u16(p), encoding = u16(p + 2), offset = cmap + u32(p + 4);
      if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) || offset + 4 > cmap + cmapLength) continue;
      const format = u16(offset), length = format === 4 ? u16(offset + 2) : format === 12 && offset + 8 <= cmap + cmapLength ? u32(offset + 4) : 0;
      if (length && offset + length <= cmap + cmapLength) tables.push({ offset, end: offset + length, format });
    }
    if (!tables.length) return undefined;
    // Validate each lookup against its subtable, even when the font is untrusted.
    return cp => tables.some(({ offset: o, end, format }) => {
      try {
        let glyph = 0;
        if (format === 12) {
          if (o + 16 > end) return false;
          const n = u32(o + 12); if (n > (end - o - 16) / 12) return false;
          for (let i = 0; i < n; i++) { const p = o + 16 + i * 12, a = u32(p), b = u32(p + 4); if (cp >= a && cp <= b) { glyph = u32(p + 8) + cp - a; break; } }
        } else if (cp <= 0xffff) {
          const n = u16(o + 6) / 2, ends = o + 14, starts = ends + n * 2 + 2, deltas = starts + n * 2, ranges = deltas + n * 2;
          if (!Number.isInteger(n) || ranges + n * 2 > end) return false;
          for (let i = 0; i < n; i++) if (cp <= u16(ends + 2*i)) {
            if (cp < u16(starts + 2*i)) break;
            const delta = u16(deltas + 2*i), range = u16(ranges + 2*i);
            if (!range) glyph = (cp + delta) & 0xffff;
            else { const pos = ranges + 2*i + range + 2*(cp-u16(starts+2*i)); if (pos + 2 > end) return false; glyph = u16(pos); if (glyph) glyph = (glyph + delta) & 0xffff; }
            break;
          }
        }
        return glyph > 0 && glyph < glyphCount;
      } catch { return false; }
    });
  } catch { return undefined; }
}

/** Extract names from a conventional encrypted Type 1 CharStrings dictionary.
 * Reject unusual programs instead of inferring glyphs from their PDF widths. */
export function type1GlyphNames(bytes: Uint8Array): Set<string> | undefined {
  try {
    const latin = (b: Uint8Array) => Array.from(b, x => String.fromCharCode(x)).join('');
    const raw = latin(bytes), marker = /\beexec(?:\r\n|[ \t\r\n])/.exec(raw);
    if (!marker) return undefined;
    let data = bytes.subarray(marker.index + marker[0].length);
    const prefix = latin(data.subarray(0, Math.min(64, data.length)));
    if (/^(?:\s*[0-9a-fA-F]){32}/.test(prefix)) {
      const hex = latin(data).replace(/\s/g, '').match(/^[0-9a-fA-F]+/)?.[0] ?? '';
      if (hex.length < 8) return undefined;
      data = Uint8Array.from(hex.match(/../g) ?? [], x => parseInt(x, 16));
    }
    let key = 55665; const decrypted = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) { const cipher = data[i]; decrypted[i] = cipher ^ (key >> 8); key = ((cipher + key) * 52845 + 22719) & 65535; }
    const text = latin(decrypted.subarray(4));
    const start = /\/CharStrings\s+(\d+)\s+dict\b/.exec(text);
    if (!start) return undefined;
    const expected = Number(start[1]); if (!expected || expected > 65536) return undefined;
    let pos = start.index + start[0].length;
    const begin = /\bbegin\b/g; begin.lastIndex = pos; const found = begin.exec(text); if (!found) return undefined; pos = begin.lastIndex;
    const names = new Set<string>();
    while (names.size < expected) {
      const entry = /\s*\/([^\s/()<>\[\]{}%]+)\s+(\d+)\s+(?:RD|-\|)\s/g;
      entry.lastIndex = pos; const match = entry.exec(text); if (!match || match.index !== pos) return undefined;
      const length = Number(match[2]); if (!length || entry.lastIndex + length > text.length) return undefined;
      names.add(match[1]); pos = entry.lastIndex + length;
      const finish = /\s*(?:ND\b|\|-|noaccess\s+def\b|def\b)/g; finish.lastIndex = pos;
      const terminator = finish.exec(text); if (!terminator || terminator.index !== pos) return undefined; pos = finish.lastIndex;
    }
    return names.has('.notdef') ? names : undefined;
  } catch { return undefined; }
}
