import { describe, expect, it } from 'vitest';
import { detectTranslationLanguage, textParagraphs, translationFilename, translationFragments } from './translationDocument';
import type { Doc } from './types';

describe('document translation preparation', () => {
  it('detects common Portuguese and English text', () => {
    expect(detectTranslationLanguage('The contract is signed and the document is ready.')).toBe('en');
    expect(detectTranslationLanguage('O contrato está assinado e o documento está pronto.')).toBe('pt');
  });
  it('groups lines into paragraphs and retains page separation for DOCX', () => {
    const f = (text: string, y: number) => ({ text, x: 0, y, w: 50, h: 10 });
    expect(textParagraphs([f('First', 0), f('line', 12), f('Next', 40)])).toEqual(['First line', 'Next']);
    expect(translationFragments([['One', 'Two'], ['Three']]).map(p => p.length)).toEqual([2, 1]);
  });
  it('reconstructs both columns independently in reading order', () => {
    const f = (text: string, x: number, y: number) => ({ text, x, y, w: 100, h: 10 });
    const fragments = [f('The buyer agrees', 0, 0), f('The seller must', 200, 0),
      f('to pay within', 0, 12), f('deliver the goods', 200, 12),
      f('thirty days.', 0, 24), f('before Friday.', 200, 24)];
    expect(textParagraphs(fragments)).toEqual([
      'The buyer agrees to pay within thirty days.',
      'The seller must deliver the goods before Friday.',
    ]);
  });
  it('uses a neutral name after redaction', () => {
    expect(translationFilename({ pages: [], placements: [], sensitiveSources: ['a'] } as Doc, 'private.pdf', 'document', 'en', 'docx')).toBe('document (translated EN).docx');
    expect(translationFilename({ pages: [], placements: [] }, 'report.pdf', 'document', 'pt', 'txt')).toBe('report (translated PT).txt');
  });
});
