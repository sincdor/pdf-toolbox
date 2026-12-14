import { Unzlib } from 'fflate';

// Validate PNG chunks and decode the bounded scanline stream without a DOM or canvas.
export function validBackupPng(binary: string, width: number, height: number): boolean {
  try {
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const u32 = (i: number) => new DataView(bytes.buffer).getUint32(i);
    if (bytes.length < 57 || binary.slice(0, 8) !== '\x89PNG\r\n\x1a\n') return false;
    let pos = 8, header = false, ended = false, seenData = false, dataEnded = false, palette = false;
    let bits = 0, interlace = 0, seenPalette = false;
    const parts: Uint8Array[] = [];
    while (pos + 12 <= bytes.length) {
      const len = u32(pos), end = pos + 12 + len;
      if (end > bytes.length) return false;
      const type = binary.slice(pos + 4, pos + 8);
      if (!/^[A-Za-z]{4}$/.test(type)) return false;
      let crc = 0xffffffff;
      for (let i = pos + 4; i < end - 4; i++) {
        crc ^= bytes[i];
        for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
      if ((crc ^ 0xffffffff) >>> 0 !== u32(end - 4)) return false;
      if (!header) {
        if (type !== 'IHDR' || len !== 13 || u32(pos + 8) !== width || u32(pos + 12) !== height) return false;
        const depth = bytes[pos + 16], color = bytes[pos + 17];
        const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
        if (!depths[color]?.includes(depth) || bytes[pos + 18] || bytes[pos + 19] || bytes[pos + 20] > 1) return false;
        bits = depth * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[color];
        interlace = bytes[pos + 20]; header = true;
        palette = color !== 3;
      } else if (type === 'PLTE') {
        if (seenData || seenPalette || !len || len > 768 || len % 3) return false;
        palette = true; seenPalette = true;
      } else if (type === 'IDAT') {
        if (dataEnded || !palette) return false;
        seenData = true; parts.push(bytes.subarray(pos + 8, end - 4));
      } else if (type === 'IEND') {
        if (len || !seenData || end !== bytes.length) return false;
        ended = true; break;
      } else {
        if (seenData) dataEnded = true;
        if (type === 'IHDR' || type.charCodeAt(0) < 97) return false;
      }
      pos = end;
    }
    if (!ended) return false;
    const passes = interlace ? [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]] : [[0,0,1,1]];
    const rows: number[] = [];
    for (const [x, y, dx, dy] of passes) {
      const w = Math.max(0, Math.ceil((width - x) / dx)), h = Math.max(0, Math.ceil((height - y) / dy));
      if (w) for (let i = 0; i < h; i++) rows.push(1 + Math.ceil(w * bits / 8));
    }
    const expected = rows.reduce((a, b) => a + b, 0);
    if (expected > 64 * 1024 * 1024) return false;
    let count = 0, row = 0, offset = 0, a = 1, b = 0;
    const stream = new Unzlib(chunk => {
      for (const value of chunk) {
        if (count >= expected || (offset === 0 && value > 4)) throw new Error('Invalid scanline');
        a = (a + value) % 65521; b = (b + a) % 65521;
        count++; if (++offset === rows[row]) { row++; offset = 0; }
      }
    });
    const compressed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0; for (const part of parts) { compressed.set(part, at); at += part.length; }
    if (compressed.length < 6) return false;
    for (let i = 0; i < compressed.length; i += 1024) stream.push(compressed.subarray(i, i + 1024), i + 1024 >= compressed.length);
    const checksum = new DataView(compressed.buffer).getUint32(compressed.length - 4);
    return count === expected && (((b << 16) | a) >>> 0) === checksum;
  } catch { return false; }
}
