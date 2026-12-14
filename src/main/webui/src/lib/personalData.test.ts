import { describe, expect, it } from 'vitest';
import { detectPersonalData, luhn, validCcNumber, validDate, validIban, validNif, validNiss } from './personalData';

describe('personal data validation', () => {
  it('checks Portuguese NIF length, prefix and check digit', () => {
    expect(validNif('123456789')).toBe(true);
    expect(validNif('123456780')).toBe(false);
    expect(validNif('023456789')).toBe(false);
    expect(validNif('12345678')).toBe(false);
    expect(validNif('12345678x')).toBe(false);
  });
  it('checks IBAN country length, syntax and mod-97 without integer overflow', () => {
    expect(validIban('PT50 0002 0123 1234 5678 9015 4')).toBe(true);
    expect(validIban('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(validIban('PT50 0002 0123 1234 5678 9015 5')).toBe(false);
    expect(validIban('ZZ82 WEST 1234 5698 7654 32')).toBe(false);
    expect(validIban('PT5000020123')).toBe(false);
    expect(validIban('PT50\n000201231234567890154')).toBe(false);
  });
});

describe('personal data candidates', () => {
  it('returns offsets and validates numeric identifiers', () => {
    const text = 'NIF 123456789; NIF 123456780; a@example.org';
    const matches = detectPersonalData(text);
    expect(matches.filter(m => m.category === 'nif').map(m => text.slice(m.start, m.end))).toEqual(['123456789']);
    expect(matches.find(m => m.category === 'email')).toMatchObject({ confidence: 'uncertain' });
  });
  it('detects formatted IBANs and conservative phone and address candidates', () => {
    const text = 'PT50 0002 0123 1234 5678 9015 4\n+351 912 345 678\nRua das Flores nº 12, 1000-001';
    const matches = detectPersonalData(text);
    expect(matches.map(m => m.category)).toEqual(expect.arrayContaining(['iban', 'phone', 'address']));
    expect(matches.filter(m => m.category === 'iban')[0].confidence).toBe('confirmed');
  });
});

describe('more Portuguese validators', () => {
  it('checks the NISS check digit', () => {
    expect(validNiss('12345678902')).toBe(true);
    expect(validNiss('12345678901')).toBe(false);
    expect(validNiss('32345678902')).toBe(false);
    expect(validNiss('1234567890')).toBe(false);
  });
  it('checks the Citizen Card number check digit', () => {
    expect(validCcNumber('000000000ZZ4')).toBe(true);
    expect(validCcNumber('00000000 0 ZZ4')).toBe(true);
    expect(validCcNumber('000000000ZZ5')).toBe(false);
    expect(validCcNumber('000000000Z4')).toBe(false);
  });
  it('checks Luhn and calendar dates', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('5555555555554444')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
    expect(luhn('411111111111')).toBe(false);
    expect(validDate(29, 2, 2024)).toBe(true);
    expect(validDate(29, 2, 2023)).toBe(false);
    expect(validDate(1, 13, 2023)).toBe(false);
  });
});

describe('detection of all categories', () => {
  const text = [
    'NIF: 123 456 789', 'NISS 12345678902', 'CC 000000000ZZ4', 'IBAN PT50 0002 0123 1234 5678 9015 4',
    'Cartão 4111 1111 1111 1111', 'ana@example.pt', 'Tel 912 345 678', 'Código postal 1000-001', 'Nascimento 15/03/1980',
  ].join('\n');
  const found = detectPersonalData(text);
  const value = (category: string) => found.filter(m => m.category === category).map(m => text.slice(m.start, m.end));
  it('finds every category with offsets into the original text', () => {
    expect(value('nif')).toEqual(['123 456 789']);
    expect(value('niss')).toEqual(['12345678902']);
    expect(value('cc')).toEqual(['000000000ZZ4']);
    expect(value('iban')).toEqual(['PT50 0002 0123 1234 5678 9015 4']);
    expect(value('card')).toEqual(['4111 1111 1111 1111']);
    expect(value('email')).toEqual(['ana@example.pt']);
    expect(value('phone')).toEqual(['912 345 678']);
    expect(value('postal')).toEqual(['1000-001']);
    expect(value('date')).toEqual(['15/03/1980']);
  });
  it('never reports overlapping matches and ranks validated identifiers highest', () => {
    for (let i = 1; i < found.length; i++) expect(found[i].start).toBeGreaterThanOrEqual(found[i - 1].end);
    const score = (c: string) => found.find(m => m.category === c)!.score;
    expect(score('nif')).toBeGreaterThan(score('postal'));
    expect(score('iban')).toBeGreaterThanOrEqual(score('email'));
    expect(found.find(m => m.category === 'nif')!.confidence).toBe('confirmed');
    expect(found.find(m => m.category === 'date')!.confidence).toBe('uncertain');
  });
  it('rejects numbers that fail their checksum or are not real dates', () => {
    const bad = detectPersonalData('NISS 12345678901; cartão 4111 1111 1111 1112; 31/02/2023; NIF 123456780');
    expect(bad).toEqual([]);
  });
  it('raises the score when a keyword precedes the value', () => {
    const withKeyword = detectPersonalData('Tel: 912 345 678')[0], without = detectPersonalData('Ref 912 345 678')[0];
    expect(withKeyword.score).toBeGreaterThan(without.score);
  });
});
