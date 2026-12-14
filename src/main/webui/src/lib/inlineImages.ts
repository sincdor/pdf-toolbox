import { PDFArray, PDFContext, PDFDict, PDFHexString, PDFName, PDFRawStream } from 'pdf-lib';
import { tokenizeContent } from './contentText';
import { decodeImageFilters } from './imageFilters';

const ws = (b: number) => b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32;
const aliases: Record<string, string> = { W: 'Width', H: 'Height', BPC: 'BitsPerComponent', CS: 'ColorSpace', F: 'Filter', D: 'Decode', IM: 'ImageMask', DP: 'DecodeParms', G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed', Fl: 'FlateDecode', AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', RL: 'RunLengthDecode', DCT: 'DCTDecode', CCF: 'CCITTFaxDecode', JPX: 'JPXDecode' };

/** Locate inline images while retaining their dictionaries and exact data. */
export function splitInlineImages(input: Uint8Array, context: PDFContext, resources?: PDFDict): { content: Uint8Array; images: PDFRawStream[] } {
  const copy = input.slice(), images: PDFRawStream[] = [];
  let pos = 0;
  while (pos < input.length) {
    let start = -1;
    // A candidate must itself be a token, not text inside a comment or string.
    for (let i = pos; i + 2 < input.length; i++) {
      if (input[i] !== 66 || input[i + 1] !== 73 || (i && !ws(input[i - 1])) || !ws(input[i + 2])) continue;
      try {
        const prefix = input.subarray(pos, i), probe = new Uint8Array(prefix.length + 2);
        probe.set(prefix); probe.set([32, 88], prefix.length);
        const parsed = tokenizeContent(probe);
        if (parsed.at(-1)?.value !== 'X') continue;
        start = i; break;
      } catch { /* inside a literal */ }
    }
    if (start < 0) break;
    try {
    let id = -1, tokens: ReturnType<typeof tokenizeContent> = [];
    for (let i = start + 2; i + 2 < input.length; i++) {
      if (input[i] !== 73 || input[i + 1] !== 68 || !ws(input[i - 1]) || !ws(input[i + 2])) continue;
      try {
        const prefix = input.subarray(start + 2, i), probe = new Uint8Array(prefix.length + 2);
        probe.set(prefix); probe.set([32, 88], prefix.length);
        const parsed = tokenizeContent(probe); if (parsed.at(-1)?.value !== 'X') continue;
        tokens = parsed.slice(0, -1); id = i; break;
      } catch { /* inside a string */ }
    }
    if (id < 0) throw new Error('Invalid inline image');
    let j = 0;
    const parse = (): unknown => {
      const t = tokens[j++]; if (!t) throw new Error('Missing inline value');
      if (t.kind === 'name') return PDFName.of(aliases[t.value!] ?? t.value!);
      if (t.kind === 'hex' || t.kind === 'string') return PDFHexString.of((t.bytes ?? []).map(b => b.toString(16).padStart(2, '0')).join(''));
      if (t.kind === 'array-open') { const a: unknown[] = []; while (tokens[j]?.kind !== 'array-close') a.push(parse()); j++; return a; }
      if (t.kind === 'other' && input.subarray(start + 2 + t.start, start + 2 + t.end).length === 2) {
        const d: Record<string, unknown> = {};
        while (tokens[j] && !(tokens[j].kind === 'other' && tokens[j].end - tokens[j].start === 2)) {
          const k = tokens[j++]; if (k.kind !== 'name') throw new Error('Invalid inline dictionary'); d[aliases[k.value!] ?? k.value!] = parse();
        }
        if (!tokens[j++]) throw new Error('Unterminated inline dictionary'); return d;
      }
      if (t.kind === 'word') { if (t.value === 'true') return true; if (t.value === 'false') return false; if (Number.isFinite(Number(t.value))) return Number(t.value); }
      throw new Error('Invalid inline value');
    };
    const obj: Record<string, unknown> = {};
    while (j < tokens.length) { const k = tokens[j++]; if (k.kind !== 'name') throw new Error('Invalid inline key'); obj[aliases[k.value!] ?? k.value!] = parse(); }
    let dataStart = id + 3; if (input[id + 2] === 13 && input[dataStart] === 10) dataStart++;
    let end = -1, after = -1;
    let space: unknown = obj.ColorSpace;
    const spaces = resources?.lookup(PDFName.of('ColorSpace'));
    if (space instanceof PDFName && spaces instanceof PDFDict && spaces.has(space)) space = spaces.lookup(space);
    const cs = space instanceof PDFName ? space.decodeText() : space instanceof PDFArray && space.lookup(0) instanceof PDFName ? (space.lookup(0) as PDFName).decodeText() : Array.isArray(space) && space[0] instanceof PDFName ? space[0].decodeText() : '';
    const channels = cs === 'DeviceRGB' ? 3 : cs === 'DeviceCMYK' ? 4 : (cs === 'DeviceGray' || cs === 'Indexed' || obj.ImageMask) ? 1 : 0;
    const length = channels && Math.ceil(Number(obj.Width) * channels * (Number(obj.BitsPerComponent) || (obj.ImageMask ? 1 : 8)) / 8) * Number(obj.Height);
    if (!obj.Filter && Number.isSafeInteger(length) && length > 0) {
      const candidate = dataStart + length; let e = candidate; while (ws(input[e])) e++;
      if (input[e] === 69 && input[e + 1] === 73 && (e + 2 === input.length || ws(input[e + 2]))) { end = candidate; after = e + 2; }
    } else {
      const candidates: number[] = [];
      for (let i = dataStart + 1; i + 2 <= input.length; i++) if (input[i] === 69 && input[i + 1] === 73 && ws(input[i - 1]) && (i + 2 === input.length || ws(input[i + 2]))) candidates.push(i);
      for (const i of candidates) {
        const dataEnd = input[i - 1] === 10 && input[i - 2] === 13 ? i - 2 : i - 1;
        const bytes = input.slice(dataStart, dataEnd), stream = context.stream(bytes, obj as Parameters<PDFContext['stream']>[1]);
        const filters = (Array.isArray(obj.Filter) ? obj.Filter : [obj.Filter]).map(f => f instanceof PDFName ? f.decodeText() : '');
        const filter = filters.at(-1) ?? '';
        try {
          if (filter === 'DCTDecode' || filter === 'JPXDecode') {
            const encoded = filters.length > 1 ? decodeImageFilters(stream, filters.length - 1) : bytes;
            // Validate the terminal codec, after removing any outer filters.
            const startValid = filter === 'DCTDecode' ? encoded[0] === 255 && encoded[1] === 216 : (encoded[0] === 255 && encoded[1] === 79) || (encoded[0] === 0 && encoded[1] === 0 && encoded[2] === 0 && encoded[3] === 12 && encoded[4] === 106 && encoded[5] === 80);
            if (!startValid || encoded[encoded.length - 2] !== 255 || encoded[encoded.length - 1] !== 217) continue;
          } else if (['FlateDecode', 'ASCIIHexDecode', 'ASCII85Decode', 'RunLengthDecode', 'LZWDecode'].includes(filter)) {
            const decoded = decodeImageFilters(stream);
            if (Number.isSafeInteger(length) && length > 0 && decoded.length !== length) continue;
          } else if (filter !== 'CCITTFaxDecode') continue;
          end = dataEnd; after = i + 2; break;
        } catch { /* EI occurred within compressed data */ }
      }
    }
    if (end < 0) throw new Error('Invalid inline boundary');
    images.push(context.stream(input.slice(dataStart, end), obj as Parameters<PDFContext['stream']>[1]));
    copy.fill(32, start, after);
    const marker = new TextEncoder().encode(` inlineImage${images.length} `);
    if (marker.length <= after - start) copy.set(marker, start);
    pos = after;
    } catch {
      // Recover at an inline terminator so later drawing operators remain visible.
      let e = start + 2;
      while (e + 1 < input.length && !(input[e] === 69 && input[e + 1] === 73 && ws(input[e - 1]) && (e + 2 === input.length || ws(input[e + 2])))) e++;
      const after = e + 1 < input.length ? e + 2 : input.length;
      images.push(context.stream(new Uint8Array(), {}));
      copy.fill(32, start, after); pos = after;
    }
  }
  return { content: copy, images };
}
