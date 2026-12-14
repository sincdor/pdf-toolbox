import { describe, expect, it } from 'vitest';
import { textShowOperations, tokenizeContent } from './contentText';

const bytes = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));

describe('PDF content lexer', () => {
  it('decodes escapes, nested parentheses, octal bytes and line continuations', () => {
    const [token] = tokenizeContent(bytes('(a\\(b\\) (c) \\053\\\r\nd)'));
    expect(String.fromCharCode(...token.bytes!)).toBe('a(b) (c) +d');
  });
  it('decodes whitespace and odd digits in hexadecimal strings', () => {
    expect(tokenizeContent(bytes('<41 42 3>'))[0].bytes).toEqual([65, 66, 48]);
  });
  it('retains string and kerning operands in TJ and recognizes quote operators', () => {
    const ops = textShowOperations(bytes('BT /F1 12 Tf [(A) -120 <42>] TJ (C) \' 1 2 (D) " ET'));
    expect(ops.map(x => x.operator)).toEqual(['TJ', "'", '"']);
    expect(ops[0].operands.map(x => x.kind)).toEqual(['array-open', 'string', 'word', 'hex', 'array-close']);
  });
  it('fails closed on malformed or inline-image content', () => {
    for (const s of ['(abc', '<x1>', 'BT [(A) TJ ET', 'BI /W 1 ID x EI']) expect(() => textShowOperations(bytes(s))).toThrow();
  });
});

it('replaces only the selected string operand with a safe hexadecimal string', async () => {
  const { replaceStringOperand } = await import('./contentText');
  const input = bytes('BT [(old) -20 (old)] TJ ET');
  const token = textShowOperations(input)[0].operands[1];
  const result = replaceStringOperand(input, token, bytes('new'));
  expect(String.fromCharCode(...result)).toBe('BT [<6E6577> -20 (old)] TJ ET');
});

describe('text state and position-preserving replacement', () => {
  it('tracks font, line positioning and saved graphics state', () => {
    const ops = textShowOperations(bytes('q 2 0 0 2 10 20 cm BT /F1 12 Tf 1 0 0 1 30 40 Tm 0 -15 TD (A) Tj T* (B) Tj ET Q'));
    expect(ops[0]).toMatchObject({ font: 'F1', fontSize: 12, ctm: [2, 0, 0, 2, 10, 20], textMatrix: [1, 0, 0, 1, 30, 25] });
    expect(ops[1].textMatrix).toEqual([1, 0, 0, 1, 30, 10]);
  });
  it('compensates a replaced TJ string before the next string and its kerning', async () => {
    const { replaceStringPreservingAdvance } = await import('./contentText');
    const input = bytes('BT /F1 12 Tf [(A) -20 (B)] TJ ET');
    const op = textShowOperations(input)[0];
    const result = replaceStringPreservingAdvance(input, op, op.operands[1], bytes('AAAA'), 500, 2000);
    expect(String.fromCharCode(...result)).toBe('BT /F1 12 Tf [<41414141> 1500 -20 (B)] TJ ET');
  });
  it('compensates a Tj before subsequent text and preserves quote semantics', async () => {
    const { replaceStringPreservingAdvance } = await import('./contentText');
    for (const [show, expected] of [['(A) Tj', '[<4141> 500] TJ'], ["(A) '", 'T* [<4141> 500] TJ'], ['2 3 (A) "', '2 Tw 3 Tc T* [<4141> 500] TJ']]) {
      const input = bytes(`BT ${show} (B) Tj ET`);
      const op = textShowOperations(input)[0];
      const token = op.operands.find(x => x.kind === 'string')!;
      const result = replaceStringPreservingAdvance(input, op, token, bytes('AA'), 500, 1000);
      expect(String.fromCharCode(...result)).toBe(`BT ${expected} (B) Tj ET`);
    }
  });
});

describe('text advances', () => {
  const width = (_font: string, code: number) => code === 32 ? 250 : 500;
  it('tracks kerning, character spacing, word spacing, and horizontal scaling', () => {
    const ops = textShowOperations(bytes('BT /F1 10 Tf 2 Tc 3 Tw 50 Tz 1 0 0 1 10 20 Tm [(A ) 100 (B)] TJ (C) Tj ET'), width);
    // (5+2) + (2.5+2+3) - 1 + (5+2), scaled by 0.5
    expect(ops[1].textMatrix[4]).toBeCloseTo(20.25);
    expect(ops[1].positionKnown).toBe(true);
  });
  it('restores spacing with graphics state and applies quote spacing before showing text', () => {
    const ops = textShowOperations(bytes('BT /F1 10 Tf 1 Tc q 4 Tc (A) Tj Q (B) Tj 8 3 (C) " (D) Tj ET'), width);
    expect(ops[1].charSpacing).toBe(1);
    expect(ops[2]).toMatchObject({ charSpacing: 3, wordSpacing: 8 });
    expect(ops[3].textMatrix[4]).toBeCloseTo(8);
  });
  it('marks subsequent positions unknown when a glyph width is unavailable, until a new line matrix', () => {
    const ops = textShowOperations(bytes('BT /F1 10 Tf (A) Tj (B) Tj 10 20 Td (C) Tj ET'), () => undefined);
    expect(ops.map(x => x.positionKnown)).toEqual([true, false, true]);
  });
});

 it('tracks clipping rendering mode across saved graphics state and text objects', () => {
  const ops = textShowOperations(bytes('BT /F 12 Tf 7 Tr (A) Tj q 0 Tr (B) Tj Q (C) Tj ET BT (D) Tj ET'));
  expect(ops.map(op => op.renderingMode)).toEqual([7, 0, 7, 7]);
});

it('checks encrypted Type 1 CharStrings rather than trusting widths', async () => {
  const { type1GlyphNames } = await import('./embeddedGlyphs');
  const plain = bytes('abcd/CharStrings 3 dict dup begin\n/.notdef 1 RD x ND\n/H 1 RD y ND\n/e 1 RD z ND');
  let key = 55665; const encrypted = plain.map(value => { const cipher = value ^ (key >> 8); key = ((cipher + key) * 52845 + 22719) & 65535; return cipher; });
  const prefix = bytes('%!PS\ncurrentfile eexec\n');
  const program = new Uint8Array(prefix.length + encrypted.length); program.set(prefix); program.set(encrypted, prefix.length);
  const glyphs = type1GlyphNames(program);
  expect(glyphs?.has('H')).toBe(true); expect(glyphs?.has('W')).toBe(false);
  expect(type1GlyphNames(program.subarray(0, program.length - 5))).toBeUndefined();
});
