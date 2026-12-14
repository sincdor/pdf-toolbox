export const MAX_SIDE_PX = 8192;
export const MAX_PIXELS = 16_000_000;

/** Shared upper bound for raster dimensions and area. */
export function boundedScale(width: number, height: number, scale: number, unit = 1): number {
  const w = Math.max(1, width * unit), h = Math.max(1, height * unit);
  return Math.max(Number.MIN_VALUE, Math.min(scale, MAX_SIDE_PX / w, MAX_SIDE_PX / h, Math.sqrt(MAX_PIXELS / (w * h))));
}

export function boundedDimensions(width: number, height: number): [number, number] {
  const s = boundedScale(width, height, 1);
  return [Math.max(1, Math.floor(width * s)), Math.max(1, Math.floor(height * s))];
}

/** Read the PNG IHDR before any image decoder can allocate its pixel buffer. */
export function pngDimensionsWithinBudget(header: Uint8Array): boolean | null {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (header.length < 24 || !signature.every((byte, i) => header[i] === byte) ||
      header[8] !== 0 || header[9] !== 0 || header[10] !== 0 || header[11] !== 13 ||
      header[12] !== 73 || header[13] !== 72 || header[14] !== 68 || header[15] !== 82) return null;
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height) return null;
  return width <= MAX_SIDE_PX && height <= MAX_SIDE_PX && width * height <= MAX_PIXELS;
}

/** Inspect supported raster headers without invoking an image decoder. */
export function imageDimensionsWithinBudget(bytes: Uint8Array): boolean | null {
  const png = pngDimensionsWithinBudget(bytes);
  if (png !== null) return png;
  const within = (w: number, h: number) => w > 0 && h > 0 ? w <= MAX_SIDE_PX && h <= MAX_SIDE_PX && w * h <= MAX_PIXELS : null;
  if (bytes.length >= 10 && String.fromCharCode(...bytes.slice(0, 3)) === 'GIF')
    return within(bytes[6] | bytes[7] << 8, bytes[8] | bytes[9] << 8);
  if (bytes.length >= 30 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    const kind = String.fromCharCode(...bytes.slice(12, 16));
    if (kind === 'VP8X') return within(1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16));
    if (kind === 'VP8L' && bytes[20] === 0x2f) return within(1 + bytes[21] + ((bytes[22] & 63) << 8), 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 15) << 10));
    if (kind === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) return within((bytes[26] | bytes[27] << 8) & 0x3fff, (bytes[28] | bytes[29] << 8) & 0x3fff);
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i++] !== 0xff) return null;
    while (bytes[i] === 0xff) i++;
    const marker = bytes[i++];
    if (marker === 0xd9 || marker === 0xda || marker === undefined) return null;
    if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 2 > bytes.length) return null;
    const length = (bytes[i] << 8) | bytes[i + 1];
    if (length < 2 || i + length > bytes.length) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      if (length < 8) return null;
      return within((bytes[i + 5] << 8) | bytes[i + 6], (bytes[i + 3] << 8) | bytes[i + 4]);
    }
    i += length;
  }
  return null;
}
