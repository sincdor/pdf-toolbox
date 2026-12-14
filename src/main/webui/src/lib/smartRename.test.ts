import { describe, it, expect } from 'vitest';
import { detectRenameFields, needsRenameOcr, renameFiles, sanitizeName } from './smartRename';

describe('smart rename', () => {
  it('extracts explicit fields and validates dates', () => {
    expect(detectRenameFields('Fatura\nN.º: FT-123\nData 25/12/2024')).toMatchObject({ tipo: 'Fatura', numero: 'FT-123', data: '2024-12-25', titulo: 'Fatura' });
    expect(detectRenameFields('Invoice 31/02/2024').data).toBeUndefined();
    expect(detectRenameFields('nothing here').tipo).toBeUndefined();
  });
  it('requires complete number labels and omits absent numbers', () => {
    for (const text of ['Invoice\nNotes: Payment due within 30 days', 'November', 'Invoice numberless 123']) {
      expect(detectRenameFields(text).numero).toBeUndefined();
    }
    expect(detectRenameFields('Invoice #123').numero).toBe('123');
    expect(detectRenameFields('Invoice Number: INV-123').numero).toBe('INV-123');
    expect(renameFiles([detectRenameFields('Invoice\nNotes: Payment due within 30 days')], ['x.pdf'], '{tipo}_{numero}')).toEqual(['Invoice.pdf']);
  });
  it('runs OCR for sparse selectable text such as a page number or watermark', () => {
    expect(needsRenameOcr('1')).toBe(true);
    expect(needsRenameOcr('CONFIDENTIAL')).toBe(true);
    expect(needsRenameOcr('a'.repeat(80))).toBe(false);
  });
  it('sanitizes paths, reserved names and deduplicates case-insensitively', () => {
    expect(sanitizeName('../a\\b:?.pdf')).toBe('a b .pdf');
    expect(sanitizeName('CON')).toBe('_CON');
    expect(renameFiles([{ tipo: 'Invoice' }, { tipo: 'invoice' }, {}], ['a.pdf','b.pdf','fallback.pdf'], '{tipo}_{data}')).toEqual(['Invoice.pdf', 'invoice (2).pdf', 'fallback.pdf']);
  });
});

import { firstDate, planRenames, tokenValues } from './smartRename';

describe('smart rename templates', () => {
  it('understands numeric and written dates and skips impossible ones', () => {
    expect(firstDate('emitido em 5 de março de 2024')).toBe('2024-03-05');
    expect(firstDate('March 5, 2024')).toBe('2024-03-05');
    expect(firstDate('5 Jan 2024')).toBe('2024-01-05');
    expect(firstDate('31/02/2024 e depois 01/03/2024')).toBe('2024-03-01');
    expect(firstDate('31 de fevereiro de 2024')).toBeUndefined();
    expect(firstDate('versão 1.2.3456')).toBeUndefined();
  });
  it('expands every token', () => {
    expect(tokenValues({ data: '2024-03-05', tipo: 'Fatura' }, 'scan.pdf', 4)).toMatchObject({ ano: '2024', mes: '03', dia: '05', original: 'scan', seq: '005', tipo: 'Fatura' });
    expect(planRenames([{ data: '2024-03-05' }], ['scan.pdf'], '{ano}-{mes}-{dia} {original} {seq}')[0].name).toBe('2024-03-05 scan 001.pdf');
  });
  const same = [{ tipo: 'Fatura' }, { tipo: 'fatura' }, { tipo: 'Fatura' }], originals = ['a.pdf', 'b.pdf', 'c.pdf'];
  it('resolves conflicts by numbering, original name or skipping', () => {
    expect(planRenames(same, originals, '{tipo}', 'number').map(p => p.name)).toEqual(['Fatura.pdf', 'fatura (2).pdf', 'Fatura (3).pdf']);
    expect(planRenames(same, originals, '{tipo}', 'original').map(p => p.name)).toEqual(['Fatura.pdf', 'b.pdf', 'c.pdf']);
    expect(planRenames(same, originals, '{tipo}', 'skip').map(p => p.name)).toEqual(['Fatura.pdf', null, null]);
    expect(planRenames(same, originals, '{tipo}', 'number').map(p => p.conflict)).toEqual([false, true, true]);
  });
  it('keeps a numbered fallback when the original name is taken too, and honours edited names', () => {
    expect(planRenames([{ tipo: 'b' }, {}], ['x.pdf', 'b.pdf'], '{tipo}', 'original').map(p => p.name)).toEqual(['b.pdf', 'b (2).pdf']);
    const plan = planRenames([{ tipo: 'A' }, { tipo: 'A' }], ['1.pdf', '2.pdf'], '{tipo}', 'number', [undefined, 'Custom/name.pdf']);
    expect(plan.map(p => p.name)).toEqual(['A.pdf', 'Custom name.pdf']);
    expect(plan[0].fallback).toBe(false);
    expect(planRenames([{}], ['orig.pdf'], '{tipo}')[0]).toEqual({ name: 'orig.pdf', conflict: false, fallback: true });
  });
});
