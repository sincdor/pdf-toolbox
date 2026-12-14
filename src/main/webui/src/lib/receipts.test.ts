import { describe, expect, it } from 'vitest';
import { extractReceiptFields, receiptCsv } from './receipts';

describe('receipt suggestions', () => {
  it('extracts labelled candidates and validates NIF without confirming ownership', () => {
    const fields = extractReceiptFields('Loja Exemplo\nFatura\nData 02/01/2024\nNIF: 123456789\nTotal a pagar: 12,50 €');
    expect(fields.merchant?.value).toBe('Loja Exemplo');
    expect(fields.date?.value).toBe('2024-01-02');
    expect(fields.total?.value).toBe('12,50');
    expect(fields.currency?.value).toBe('EUR');
    expect(fields.nif?.confidence).toBe('validated');
  });
  it('does not choose ambiguous totals or invalid NIFs', () => {
    const fields = extractReceiptFields('NIF: 123456780\nTotal: 10.00 EUR\nTotal: 20.00 EUR');
    expect(fields.nif).toBeUndefined();
    expect(fields.total).toBeUndefined();
  });
  it('quotes CSV, includes BOM and neutralizes formulas', () => {
    expect(new TextDecoder().decode(receiptCsv([['=1+1', 'a;"b']], ';'))).toBe('"\'=1+1";"a;""b"\r\n');
    expect([...receiptCsv([], ',').slice(0, 3)]).toEqual([239, 187, 191]);
  });
});

describe('receipt amount regressions', () => {
  it.each([
    ['Total -12.50 EUR', '-12.50', 'EUR'],
    ['Total $12.50', '12.50', 'USD'],
    ['Total: $12.50', '12.50', 'USD'],
    ['Total: £ -12.50', '-12.50', 'GBP'],
    ['Total: 12,50 €', '12,50', 'EUR'],
  ])('extracts %s', (text, amount, currency) => {
    const result = extractReceiptFields(text);
    expect(result.total?.value).toBe(amount);
    expect(result.currency?.value).toBe(currency);
  });
});

it('sorts reviewed dates and merges whole PDFs in order, preserving all pages', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const { mergeReceiptPdfs, sortReceipts } = await import('./receipts');
  const make = async (width: number, count: number) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < count; i++) pdf.addPage([width, 100]);
    return pdf.save();
  };
  const rows = [
    { fields: extractReceiptFields('Date 2024-03-01'), bytes: await make(300, 2) },
    { fields: extractReceiptFields('Date 2023-01-02'), bytes: await make(200, 1) },
    { fields: {}, bytes: await make(400, 1) },
  ];
  expect(sortReceipts(rows).map(r => r.bytes)).toEqual([rows[1].bytes, rows[0].bytes, rows[2].bytes]);
  const merged = await PDFDocument.load((await mergeReceiptPdfs(rows))!);
  expect(merged.getPages().map(p => p.getWidth())).toEqual([200, 300, 300, 400]);
  expect(await mergeReceiptPdfs(rows, () => true)).toBeNull();
});

it('allows cancellation scheduled after the first receipt before processing the next', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const { mergeReceiptPdfs } = await import('./receipts');
  const pdf = await PDFDocument.create();
  pdf.addPage([100, 100]);
  const bytes = await pdf.save();
  const rows = Array.from({ length: 3 }, () => ({ fields: {}, bytes }));
  let cancelled = false;
  const visited: number[] = [];
  const result = await mergeReceiptPdfs(rows, () => cancelled, n => {
    visited.push(n);
    if (n === 1) setTimeout(() => { cancelled = true; }, 0);
  });
  expect(result).toBeNull();
  expect(visited).toEqual([1]);
});

it('exports a corrected first page together with the other imported receipt pages', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const { replaceReceiptFirstPage, mergeReceiptPdfs } = await import('./receipts');
  const original = await PDFDocument.create(); original.addPage([200, 300]); original.addPage([400, 500]);
  const corrected = await PDFDocument.create(); corrected.addPage([111, 222]);
  const bytes = await replaceReceiptFirstPage(await original.save(), await corrected.save());
  const exported = await mergeReceiptPdfs([{ bytes, fields: {} }]);
  const result = await PDFDocument.load(exported!);
  expect(result.getPageCount()).toBe(2);
  expect(result.getPages().map(page => page.getSize())).toEqual([{ width: 111, height: 222 }, { width: 400, height: 500 }]);
});

import { findAtQrInText, formatAmount, parseAmount, parseAtQr, qrReceiptFields } from './receipts';
import { detectQrPayloads, qrDecodingAvailable } from './qrDetect';

describe('Portuguese amounts', () => {
  it.each([['1.234,56', 1234.56], ['1 234,56', 1234.56], ['12,50', 12.5], ['12.50', 12.5], ['1,234.56', 1234.56], ['1.234', 1234], ['1234', 1234], ['-12,5', -12.5], ['1.234.567,89', 1234567.89]])('parses %s', (text, n) => expect(parseAmount(text)).toBe(n));
  it.each(['', '1,2,3', '12,345,67', '1.23.456', 'abc', '0,500', '1.2345'])('rejects %s', text => expect(parseAmount(text)).toBeNull());
  it('formats with the source decimal separator', () => { expect(formatAmount(2.3, true)).toBe('2,30'); expect(formatAmount(2.3, false)).toBe('2.30'); });
});

describe('PT receipt extraction', () => {
  const text = ['Papelaria Central, Lda.', 'Fatura FT 2024/123', 'Contribuinte nº 123456789', 'ATCUD: ABCD1234-123', 'Data de emissão: 5 de março de 2024', 'Base 23%: 10,00 €', 'IVA 23%: 2,30 €', 'Total IVA: 2,30 €', 'Total: 12,30 €', 'Total a pagar: 12,30 €'].join('\n');
  const f = extractReceiptFields(text);
  it('reads vendor, date, NIF, ATCUD, VAT and a total repeated under two labels', () => {
    expect(f.merchant?.value).toBe('Papelaria Central, Lda.');
    expect(f.date?.value).toBe('2024-03-05');
    expect(f.nif).toEqual({ value: '123456789', confidence: 'validated' });
    expect(f.atcud?.value).toBe('ABCD1234-123');
    expect(f.vat?.value).toBe('2,30');
    expect(f.total?.value).toBe('12,30');
    expect(f.currency?.value).toBe('EUR');
  });
  it('sums per-rate VAT lines when there is no total line, and refuses conflicting totals', () => {
    expect(extractReceiptFields('IVA 6%: 0,60 €\nIVA 23%: 2,30 €').vat?.value).toBe('2,90');
    expect(extractReceiptFields('Total: 10,00\nTotal: 20,00').total).toBeUndefined();
    expect(extractReceiptFields('Total: 10,00\nTotal a pagar: 20,00').total?.value).toBe('20,00');
  });
});

describe('AT QR payload', () => {
  const payload = 'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20240305*G:FT 2024/123*H:ABCD1234-123*I1:PT*I7:10.00*I8:2.30*N:2.30*O:12.30*Q:AbCd*R:1234';
  it('parses and validates a payload', () => {
    const qr = parseAtQr(payload)!;
    expect(qr).toMatchObject({ nif: '123456789', date: '2024-03-05', docId: 'FT 2024/123', atcud: 'ABCD1234-123', totalVat: '2.30', total: '12.30', valid: true });
    expect(qrReceiptFields(qr)).toMatchObject({ total: { value: '12.30', confidence: 'qr' }, vat: { value: '2.30' }, nif: { value: '123456789' }, atcud: { value: 'ABCD1234-123' }, date: { value: '2024-03-05' } });
  });
  it('flags invalid emitter NIF or date and rejects malformed payloads', () => {
    expect(parseAtQr(payload.replace('A:123456789', 'A:123456780'))?.valid).toBe(false);
    expect(parseAtQr(payload.replace('F:20240305', 'F:20240231'))?.valid).toBe(false);
    expect(parseAtQr('hello')).toBeNull();
    expect(parseAtQr(payload.replace('*O:12.30', ''))).toBeNull();
    expect(parseAtQr(payload.replace('*O:12.30', '*O:abc'))).toBeNull();
    expect(parseAtQr('A:1*A:2*G:x*O:1')).toBeNull();
  });
  it('overrides text guesses with the QR values when the payload is in the text', () => {
    expect(findAtQrInText(`x ${payload} y`)?.docId).toBe('FT 2024/123');
    const f = extractReceiptFields(`Loja\nTotal: 1,00\n${payload.replace(/ /g, '')}`);
    expect(f.total).toEqual({ value: '12.30', confidence: 'qr' });
  });
  it('uses the native BarcodeDetector only when it exists', async () => {
    expect(qrDecodingAvailable({})).toBe(false);
    expect(await detectQrPayloads({} as CanvasImageSource, {})).toEqual([]);
    class Fake { detect() { return Promise.resolve([{ rawValue: payload }]); } }
    expect(qrDecodingAvailable({ BarcodeDetector: Fake })).toBe(true);
    expect(await detectQrPayloads({} as CanvasImageSource, { BarcodeDetector: Fake })).toEqual([payload]);
  });
});
