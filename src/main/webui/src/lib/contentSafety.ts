import { Encodings, Font, type IFontNames } from '@pdf-lib/standard-fonts';
import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, type PDFPage } from 'pdf-lib';
import { trueTypeCoverage, type1GlyphNames } from './embeddedGlyphs';
import { tokenizeContent } from './contentText';

const name = (value: string) => PDFName.of(value);

/** Fail closed when page content invokes an XObject. Its text cannot be addressed
 * by offsets in the page's own content stream and it may be shared. */
export function invokesXObject(content: Uint8Array): boolean {
  return tokenizeContent(content).some(token => token.kind === 'word' && token.value === 'Do');
}

/** Detect signature dictionaries even when they are not exposed as form widgets. */
export function hasSignatureDictionary(page: PDFPage): boolean {
  const seen = new Set<object>();
  const visit = (value: unknown): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (value instanceof PDFStream) return visit(value.dict);
    if (value instanceof PDFArray) return value.asArray().some(item => visit(page.doc.context.lookup(item)));
    if (!(value instanceof PDFDict)) return false;
    const type = value.lookup(name('Type')), ft = value.lookup(name('FT')), flags = value.lookup(name('SigFlags'));
    if (value.has(name('ByteRange')) || type === name('Sig') || ft === name('Sig') || (flags instanceof PDFNumber && flags.asNumber() !== 0)) return true;
    return value.keys().some(key => visit(value.lookup(key)));
  };
  return visit(page.doc.catalog) || page.doc.context.enumerateIndirectObjects().some(([, value]) => visit(value));
}

/** Resolve only unmodified built-in Type 1 fonts with explicit WinAnsi encoding.
 * Reject custom metrics and ToUnicode maps because they can change the mapping. */
export function standardWinAnsiFont(page: PDFPage, resource: string): string | undefined {
  const resources = page.node.Resources();
  const fonts = resources?.lookupMaybe(name('Font'), PDFDict);
  const font = fonts?.lookupMaybe(name(resource), PDFDict);
  if (!font || font.lookup(name('Subtype')) !== name('Type1') || font.lookup(name('Encoding')) !== name('WinAnsiEncoding')) return undefined;
  if (['Widths', 'FontDescriptor', 'ToUnicode'].some(key => font.has(name(key)))) return undefined;
  const base = font.lookup(name('BaseFont'));
  if (!(base instanceof PDFName)) return undefined;
  const fontName = base.decodeText();
  return /^(Helvetica(?:-Bold(?:Oblique)?|-Oblique)?|Times-(?:Roman|Bold|Italic|BoldItalic)|Courier(?:-Bold(?:Oblique)?|-Oblique)?)$/.test(fontName) ? fontName : undefined;
}

const standardFontCache = new Map<string, Promise<import('pdf-lib').PDFFont>>();

/** Encode and measure glyphs individually so font kerning is not introduced by
 * the helper: PDF text-showing operators apply only explicit TJ adjustments. */
export async function encodeStandardReplacement(fontName: string, text: string): Promise<{ bytes: Uint8Array; width: number } | undefined> {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  if (!(Object.values(StandardFonts) as string[]).includes(fontName) || fontName === 'Symbol' || fontName === 'ZapfDingbats') return undefined;
  let pending = standardFontCache.get(fontName);
  if (!pending) { pending = PDFDocument.create().then(pdf => pdf.embedFont(fontName as typeof StandardFonts[keyof typeof StandardFonts])); standardFontCache.set(fontName, pending); }
  const font = await pending;
  const allowed = new Set(font.getCharacterSet());
  const encoded: number[] = [];
  let width = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 32 || cp === 127 || !allowed.has(cp)) return undefined;
    try {
      const bytes = font.encodeText(ch).asBytes();
      if (bytes.length !== 1) return undefined;
      encoded.push(bytes[0]);
      width += font.widthOfTextAtSize(ch, 1000);
    } catch { return undefined; }
  }
  return { bytes: Uint8Array.from(encoded), width };
}

const StandardEncoding = ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "space", "exclam", "quotedbl", "numbersign", "dollar", "percent", "ampersand", "quoteright", "parenleft", "parenright", "asterisk", "plus", "comma", "hyphen", "period", "slash", "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "colon", "semicolon", "less", "equal", "greater", "question", "at", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "bracketleft", "backslash", "bracketright", "asciicircum", "underscore", "quoteleft", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z", "braceleft", "bar", "braceright", "asciitilde", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "exclamdown", "cent", "sterling", "fraction", "yen", "florin", "section", "currency", "quotesingle", "quotedblleft", "guillemotleft", "guilsinglleft", "guilsinglright", "fi", "fl", "", "endash", "dagger", "daggerdbl", "periodcentered", "", "paragraph", "bullet", "quotesinglbase", "quotedblbase", "quotedblright", "guillemotright", "ellipsis", "perthousand", "", "questiondown", "", "grave", "acute", "circumflex", "tilde", "macron", "breve", "dotaccent", "dieresis", "", "ring", "cedilla", "", "hungarumlaut", "ogonek", "caron", "emdash", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "AE", "", "ordfeminine", "", "", "", "", "Lslash", "Oslash", "OE", "ordmasculine", "", "", "", "", "", "ae", "", "", "", "dotlessi", "", "", "lslash", "oslash", "oe", "germandbls", "", "", "", ""];

export interface SafeFont { name: string; chars: string[]; widths: number[] }
/** Resolve single-byte encodings only where both Unicode and usable glyph widths are known. */
export function resolveSafeFont(page: PDFPage, resource: string): SafeFont | undefined {
  const font = page.node.Resources()?.lookupMaybe(name('Font'), PDFDict)?.lookupMaybe(name(resource), PDFDict);
  if (!font || ![name('Type1'), name('TrueType')].includes(font.lookup(name('Subtype') as PDFName) as PDFName)) return undefined;
  const base = font.lookup(name('BaseFont'));
  if (!(base instanceof PDFName)) return undefined;
  const baseName = base.decodeText();
  const enc = font.lookup(name('Encoding'));
  const encDict = enc instanceof PDFDict ? enc : undefined;
  const baseEnc = encDict?.lookup(name('BaseEncoding')) ?? enc;
  if (baseEnc && baseEnc !== name('WinAnsiEncoding') && baseEnc !== name('StandardEncoding')) return undefined;
  const glyphToUnicode = new Map<string, string>();
  const winNames: string[] = [];
  for (const cp of Encodings.WinAnsi.supportedCodePoints) {
    const glyph = Encodings.WinAnsi.encodeUnicodeCodePoint(cp);
    glyphToUnicode.set(glyph.name, String.fromCodePoint(cp)); winNames[glyph.code] = glyph.name;
  }
  // These StandardEncoding glyphs are distinct from ASCII apostrophe and grave.
  glyphToUnicode.set('space', ' ');
  glyphToUnicode.set('quoteright', '’'); glyphToUnicode.set('quoteleft', '‘');
  const glyphs = [...(baseEnc === name('WinAnsiEncoding') ? winNames : StandardEncoding)];
  const differences = encDict?.lookup(name('Differences'));
  if (differences) {
    if (!(differences instanceof PDFArray)) return undefined;
    let code = -1;
    for (const raw of differences.asArray()) {
      const v = page.doc.context.lookup(raw);
      if (v instanceof PDFNumber) code = v.asNumber();
      else if (v instanceof PDFName && code >= 0 && code < 256) glyphs[code++] = v.decodeText();
      else return undefined;
    }
  }
  const widths = Array<number>(256).fill(0);
  const widthsArray = font.lookup(name('Widths'));
  const first = font.lookup(name('FirstChar'));
  if (widthsArray instanceof PDFArray && first instanceof PDFNumber) {
    const descriptor = font.lookupMaybe(name('FontDescriptor'), PDFDict);
    const subtype = font.lookup(name('Subtype'));
    const file = descriptor?.lookup(name(subtype === name('TrueType') ? 'FontFile2' : 'FontFile'));
    if (!(file instanceof PDFRawStream)) return undefined;
    let coverage: ((ch: string, glyph: string) => boolean) | undefined;
    try {
      const program = decodePDFRawStream(file).decode();
      if (subtype === name('TrueType')) { const cmap = trueTypeCoverage(program); if (cmap) coverage = ch => cmap(ch.codePointAt(0)!); }
      else { const names = type1GlyphNames(program); if (names) coverage = (_ch, glyph) => names.has(glyph); }
    } catch { return undefined; }
    if (!coverage) return undefined;
    const start = first.asNumber();
    if (!Number.isInteger(start) || start < 0 || start + widthsArray.size() > 256) return undefined;
    for (let i = 0; i < widthsArray.size(); i++) {
      const value = widthsArray.lookup(i);
      const ch = glyphToUnicode.get(glyphs[start + i]);
      if (!(value instanceof PDFNumber)) return undefined;
      if (ch && coverage(ch, glyphs[start + i]) && value.asNumber() > 0) widths[start + i] = value.asNumber();
    }
  } else {
    if (font.has(name('FontDescriptor')) || widthsArray || first) return undefined;
    try { const metrics = Font.load(baseName as IFontNames); for (let i = 0; i < 256; i++) { const w = metrics.getWidthOfGlyph(glyphs[i]); if (w !== undefined && w > 0) widths[i] = w; } } catch { return undefined; }
  }
  const chars = Array.from({ length: 256 }, (_, i) => widths[i] > 0 ? glyphToUnicode.get(glyphs[i]) ?? '' : '');
  const unicode = font.lookup(name('ToUnicode'));
  if (unicode) {
    try { if (!(unicode instanceof PDFRawStream) || !compatibleToUnicode(decodePDFRawStream(unicode).decode(), chars)) return undefined; } catch { return undefined; }
  }
  return { name: baseName, chars, widths };
}
/** Accept only explicit, single-byte CMap entries matching the font encoding. */
export function compatibleToUnicode(data: Uint8Array, chars: string[]): boolean {
  const text = new TextDecoder('latin1').decode(data).replace(/%[^\r\n]*/g, '');
  if (/\b(?:usecmap|beginnotdefrange|beginnotdefchar)\b/i.test(text)) return false;
  let found = false, invalid = false;
  const check = (code: number, hex: string) => {
    if (hex.length !== 4 || code > 255 || chars[code] !== String.fromCharCode(parseInt(hex, 16))) invalid = true;
    found = true;
  };
  const blocks = /(?:\d+\s+beginbfchar([\s\S]*?)endbfchar|\d+\s+beginbfrange([\s\S]*?)endbfrange)/gi;
  let block: RegExpExecArray | null, blockCount = 0;
  while ((block = blocks.exec(text))) {
    blockCount++;
    const body = block[1] ?? block[2];
    const entry = block[1] ? /<([0-9a-f]{2})>\s*<([0-9a-f]+)>/gi : /<([0-9a-f]{2})>\s*<([0-9a-f]{2})>\s*<([0-9a-f]{4})>/gi;
    let m: RegExpExecArray | null, remaining = body;
    while ((m = entry.exec(body))) {
      remaining = remaining.replace(m[0], '');
      if (block[1]) check(parseInt(m[1], 16), m[2]);
      else { const start = parseInt(m[1], 16), end = parseInt(m[2], 16), target = parseInt(m[3], 16); if (end < start || target + end - start > 65535) invalid = true; else for (let i = start; i <= end; i++) check(i, (target + i - start).toString(16).padStart(4, '0')); }
    }
    if (remaining.trim()) invalid = true;
  }
  if ((text.match(/\bbeginbf(?:char|range)\b/gi) ?? []).length !== blockCount || (text.match(/\bendbf(?:char|range)\b/gi) ?? []).length !== blockCount) invalid = true;
  return found && !invalid;
}
export function encodeSafeReplacement(font: Pick<SafeFont, 'chars' | 'widths'>, text: string): { bytes: Uint8Array; width: number } | undefined {
  const bytes: number[] = []; let width = 0;
  for (const ch of text) { const code = font.chars.indexOf(ch); if (code < 0 || !Number.isFinite(font.widths[code]) || font.widths[code] <= 0) return undefined; bytes.push(code); width += font.widths[code]; }
  return { bytes: Uint8Array.from(bytes), width };
}
