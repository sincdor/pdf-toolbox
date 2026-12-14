/** A byte-preserving lexer for PDF content streams. Offsets refer to Latin-1 bytes. */
export interface ContentToken {
  kind: 'string' | 'hex' | 'name' | 'word' | 'array-open' | 'array-close' | 'other';
  start: number;
  end: number;
  bytes?: number[];
  value?: string;
}

const space = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const delimiter = (c: number) => space(c) || '()<>[]{}/%'.includes(String.fromCharCode(c));

/** Reject malformed strings and inline images rather than guessing at token boundaries. */
export function tokenizeContent(input: Uint8Array): ContentToken[] {
  const out: ContentToken[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (space(c)) { i++; continue; }
    if (c === 37) { while (i < input.length && input[i] !== 10 && input[i] !== 13) i++; continue; }
    const start = i++;
    if (c === 40) {
      let depth = 1;
      const bytes: number[] = [];
      while (i < input.length && depth) {
        let b = input[i++];
        if (b === 92) {
          if (i >= input.length) throw new Error('Unterminated escape');
          b = input[i++];
          if (b === 10) continue;
          if (b === 13) { if (input[i] === 10) i++; continue; }
          const escapes: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
          if (b >= 48 && b <= 55) {
            let n = b - 48;
            for (let k = 0; k < 2 && i < input.length && input[i] >= 48 && input[i] <= 55; k++) n = n * 8 + input[i++] - 48;
            bytes.push(n & 255);
          } else bytes.push(escapes[b] ?? b);
        } else if (b === 40) { depth++; bytes.push(b); }
        else if (b === 41) { if (--depth) bytes.push(b); }
        else if (b === 13) { if (input[i] === 10) i++; bytes.push(10); }
        else bytes.push(b);
      }
      if (depth) throw new Error('Unterminated literal string');
      out.push({ kind: 'string', start, end: i, bytes });
    } else if (c === 60 && input[i] !== 60) {
      const digits: string[] = [];
      while (i < input.length && input[i] !== 62) {
        const b = input[i++];
        if (space(b)) continue;
        const ch = String.fromCharCode(b);
        if (!/[0-9a-f]/i.test(ch)) throw new Error('Invalid hex string');
        digits.push(ch);
      }
      if (i >= input.length) throw new Error('Unterminated hex string');
      i++;
      if (digits.length % 2) digits.push('0');
      const bytes: number[] = [];
      for (let j = 0; j < digits.length; j += 2) bytes.push(parseInt(digits[j] + digits[j + 1], 16));
      out.push({ kind: 'hex', start, end: i, bytes });
    } else if (c === 91 || c === 93) out.push({ kind: c === 91 ? 'array-open' : 'array-close', start, end: i });
    else if (c === 47) {
      while (i < input.length && !delimiter(input[i])) i++;
      out.push({ kind: 'name', start, end: i, value: String.fromCharCode(...input.subarray(start + 1, i)) });
    } else if (c === 60 || c === 62) {
      if (input[i] === c) i++;
      out.push({ kind: 'other', start, end: i });
    } else if (delimiter(c)) out.push({ kind: 'other', start, end: i });
    else {
      while (i < input.length && !delimiter(input[i])) i++;
      const value = String.fromCharCode(...input.subarray(start, i));
      if (value === 'BI') throw new Error('Inline images are unsupported');
      out.push({ kind: 'word', start, end: i, value });
    }
  }
  return out;
}

/** Text-showing operators, with the exact operands retained for later eligibility checks. */
export interface TextShowOperation {
  operator: string; operands: ContentToken[]; operatorToken: ContentToken;
  font?: string; fontSize?: number; textMatrix: number[]; lineMatrix: number[]; ctm: number[];
  /** False when an earlier advance could not be calculated. */
  positionKnown: boolean;
  charSpacing: number; wordSpacing: number; horizontalScale: number; renderingMode: number;
}

const identity = () => [1, 0, 0, 1, 0, 0];
const multiply = (a: number[], b: number[]) => [
  a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1],
  a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3],
  a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5],
];

/** Return glyph widths in thousandths of an em, or undefined when unknown. */
export type GlyphWidth = (font: string, code: number) => number | undefined;

export function textShowOperations(input: Uint8Array, glyphWidth?: GlyphWidth): TextShowOperation[] {
  const tokens = tokenizeContent(input);
  const result: TextShowOperation[] = [];
  let operands: ContentToken[] = [], inText = false, arrayDepth = 0;
  let font: string | undefined, fontSize: number | undefined, leading = 0;
  let charSpacing = 0, wordSpacing = 0, horizontalScale = 100, renderingMode = 0;
  let textMatrix = identity(), lineMatrix = identity(), ctm = identity(), positionKnown = true;
  const stack: { ctm: number[]; font?: string; fontSize?: number; leading: number; charSpacing: number; wordSpacing: number; horizontalScale: number; renderingMode: number }[] = [];
  const nums = () => operands.map(x => Number(x.value));
  const moveLine = (x: number, y: number) => { lineMatrix = multiply(lineMatrix, [1, 0, 0, 1, x, y]); textMatrix = [...lineMatrix]; positionKnown = true; };
  for (const token of tokens) {
    if (token.kind === 'array-open') arrayDepth++;
    if (token.kind === 'array-close' && --arrayDepth < 0) throw new Error('Unbalanced array');
    if (token.kind === 'word' && arrayDepth === 0 && token.value && !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token.value)) {
      const op = token.value;
      if (op === 'q') stack.push({ ctm: [...ctm], font, fontSize, leading, charSpacing, wordSpacing, horizontalScale, renderingMode });
      if (op === 'Q') { const state = stack.pop(); if (!state) throw new Error('Unbalanced graphics state'); ({ ctm, font, fontSize, leading, charSpacing, wordSpacing, horizontalScale, renderingMode } = state); }
      // ExtGState may replace the font and size. Refuse text until an explicit Tf
      // establishes both again; q/Q still restore the previous state.
      if (op === 'gs') { font = undefined; fontSize = undefined; }
      if (op === 'cm' && operands.length === 6 && nums().every(Number.isFinite)) ctm = multiply(ctm, nums());
      if (op === 'BT') { if (inText) throw new Error('Nested text object'); inText = true; textMatrix = identity(); lineMatrix = identity(); positionKnown = true; }
      if (op === 'ET') { if (!inText) throw new Error('Unexpected ET'); inText = false; }
      if (inText && op === 'Tf' && operands.length === 2) { font = operands[0].value; fontSize = Number(operands[1].value); }
      if (inText && op === 'TL') leading = Number(operands[0]?.value);
      if (inText && op === 'Tc') charSpacing = Number(operands[0]?.value);
      if (inText && op === 'Tw') wordSpacing = Number(operands[0]?.value);
      if (inText && op === 'Tz') horizontalScale = Number(operands[0]?.value);
      if (inText && op === 'Tr') { renderingMode = Number(operands[0]?.value); if (!Number.isInteger(renderingMode) || renderingMode < 0 || renderingMode > 7) throw new Error('Invalid text rendering mode'); }
      if (inText && op === '"') { wordSpacing = Number(operands[0]?.value); charSpacing = Number(operands[1]?.value); }
      if (inText && op === 'Tm' && operands.length === 6 && nums().every(Number.isFinite)) { textMatrix = lineMatrix = nums(); positionKnown = true; }
      if (inText && (op === 'Td' || op === 'TD') && operands.length === 2 && nums().every(Number.isFinite)) { const [x, y] = nums(); if (op === 'TD') leading = -y; moveLine(x, y); }
      if (inText && (op === 'T*' || op === "'" || op === '"')) moveLine(0, -leading);
      if (inText && (op === 'Tj' || op === 'TJ' || op === "'" || op === '"')) {
        result.push({ operator: op, operands, operatorToken: token, font, fontSize, textMatrix: [...textMatrix], lineMatrix: [...lineMatrix], ctm: [...ctm], positionKnown, charSpacing, wordSpacing, horizontalScale, renderingMode });
        let advance = 0;
        if (!font || fontSize === undefined || !glyphWidth || ![fontSize, charSpacing, wordSpacing, horizontalScale].every(Number.isFinite)) positionKnown = false;
        else for (const operand of operands) {
          if (operand.bytes) for (const code of operand.bytes) {
            const width = glyphWidth(font, code);
            if (width === undefined || !Number.isFinite(width)) { positionKnown = false; break; }
            advance += width * fontSize / 1000 + charSpacing + (code === 32 ? wordSpacing : 0);
          }
          else if (op === 'TJ' && operand.kind === 'word') {
            const n = Number(operand.value);
            if (!Number.isFinite(n)) positionKnown = false;
            else advance -= n * fontSize / 1000;
          }
        }
        if (positionKnown) textMatrix = multiply(textMatrix, [1, 0, 0, 1, advance * horizontalScale / 100, 0]);
      }
      operands = [];
    } else operands.push(token);
  }
  if (arrayDepth || inText) throw new Error('Unterminated content object');
  return result;
}

/** Replace one operand without reserializing unrelated PDF bytes. The caller must validate the font and text state. */
export function replaceStringOperand(input: Uint8Array, token: ContentToken, encoded: Uint8Array): Uint8Array {
  if (token.kind !== 'string' && token.kind !== 'hex') throw new Error('Not a string operand');
  if (token.start < 0 || token.end > input.length || token.start >= token.end) throw new Error('Invalid operand bounds');
  const hex = `<${Array.from(encoded, b => b.toString(16).padStart(2, '0')).join('').toUpperCase()}>`;
  const replacement = Uint8Array.from(hex, c => c.charCodeAt(0));
  const output = new Uint8Array(input.length - (token.end - token.start) + replacement.length);
  output.set(input.subarray(0, token.start));
  output.set(replacement, token.start);
  output.set(input.subarray(token.end), token.start + replacement.length);
  return output;
}

/** Replace a show operand and preserve the text position after it. Advances are in
 * thousandths of text space, including character and word spacing. */
export function replaceStringPreservingAdvance(input: Uint8Array, operation: TextShowOperation, token: ContentToken, encoded: Uint8Array, originalAdvance: number, replacementAdvance: number, wholeArray = false): Uint8Array {
  if (!operation.operands.includes(token) || (token.kind !== 'string' && token.kind !== 'hex')) throw new Error('Invalid text operand');
  if (![originalAdvance, replacementAdvance].every(Number.isFinite)) throw new Error('Invalid text advance');
  const adjustment = replacementAdvance - originalAdvance;
  const hex = `<${Array.from(encoded, b => b.toString(16).padStart(2, '0')).join('').toUpperCase()}>`;
  let start: number, end: number, value: string;
  if (operation.operator === 'TJ') {
    if (!wholeArray) { start = token.start; end = token.end; value = `${hex} ${adjustment}`; } else {
    const open = operation.operands.find(t => t.kind === 'array-open');
    const close = operation.operands.find(t => t.kind === 'array-close');
    if (!open || !close) throw new Error('Invalid TJ array');
    const leading = operation.operands.slice(operation.operands.indexOf(open) + 1, operation.operands.indexOf(token))
      .filter(t => t.kind === 'word').reduce((sum, t) => sum + Number(t.value), 0);
    if (!Number.isFinite(leading)) throw new Error('Invalid TJ adjustment');
    start = open.start; end = close.end; value = `[${leading} ${hex} ${adjustment - leading}]`;
    }
  } else {
    const strings = operation.operands.filter(t => t.kind === 'string' || t.kind === 'hex');
    if (strings.length !== 1 || strings[0] !== token) throw new Error('Invalid show operation');
    start = operation.operands[0].start; end = operation.operatorToken.end;
    const prefix = operation.operator === "'" ? 'T* ' : operation.operator === '"'
      ? `${operation.operands[0].value} Tw ${operation.operands[1].value} Tc T* ` : '';
    value = `${prefix}[${hex} ${adjustment}] TJ`;
  }
  const replacement = Uint8Array.from(value, c => c.charCodeAt(0));
  const output = new Uint8Array(input.length - (end - start) + replacement.length);
  output.set(input.subarray(0, start)); output.set(replacement, start); output.set(input.subarray(end), start + replacement.length);
  return output;
}
