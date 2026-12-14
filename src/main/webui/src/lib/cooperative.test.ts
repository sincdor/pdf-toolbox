import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { forEachCooperative } from './cooperative';
import { zipFilesCooperative } from './download';
import { receiptCsv, receiptCsvCooperative } from './receipts';

describe('cooperative preparation', () => {
  it('stops before the next item when cancelled during an item', async () => {
    const controller = new AbortController(), seen: number[] = [];
    await expect(forEachCooperative([1, 2, 3], controller.signal, n => { seen.push(n); controller.abort(); }, async () => {})).rejects.toBeDefined();
    expect(seen).toEqual([1]);
  });
  it('creates an equivalent CSV and stops between rows', async () => {
    const rows = [['File', 'Total'], ['a.pdf', '=12'], ['b.pdf', '"Hi"']];
    expect(await receiptCsvCooperative(rows, ';', new AbortController().signal)).toEqual(receiptCsv(rows, ';'));
    const controller = new AbortController(), seen: number[] = [];
    await expect(receiptCsvCooperative(rows, ';', controller.signal, n => { seen.push(n); controller.abort(); })).rejects.toBeDefined();
    expect(seen).toEqual([1]);
  });
  it('creates a readable ZIP with unique names and stops between files', async () => {
    const files = [{ name: 'a.pdf', bytes: new Uint8Array([1]) }, { name: 'a.pdf', bytes: new Uint8Array([2]) }];
    const zip = unzipSync(await zipFilesCooperative(files, new AbortController().signal));
    expect(Object.keys(zip)).toEqual(['a.pdf', 'a_2.pdf']);
    expect(zip['a_2.pdf']).toEqual(new Uint8Array([2]));
    const controller = new AbortController(), seen: number[] = [];
    await expect(zipFilesCooperative(files, controller.signal, n => { seen.push(n); controller.abort(); })).rejects.toBeDefined();
    expect(seen).toEqual([1]);
  });
});
