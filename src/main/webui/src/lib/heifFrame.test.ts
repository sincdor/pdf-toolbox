import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { heifFirstFrame } from './heifFrame';
import { inspectHeif } from './heif';

it('repackages the real first frame into a bounded primary still', () => {
  const data = readFileSync('e2e/fixtures/heic/h2a-ignore_1.heic');
  const frame = heifFirstFrame(data);
  expect(inspectHeif(frame)).toMatchObject({ primary: 1, sequence: false, items: [{ id: 1, width: 256, height: 144 }] });
});
it('rejects oversized track dimensions and non-independent first samples', () => {
  const data = readFileSync('e2e/fixtures/heic/h2a-ignore_1.heic');
  const oversized = Buffer.from(data), entry = oversized.indexOf(Buffer.from('hvc1'), oversized.indexOf(Buffer.from('moov')));
  oversized.writeUInt16BE(9000, entry + 28);
  expect(() => heifFirstFrame(oversized)).toThrow();
  const dependent = Buffer.from(data), stss = dependent.indexOf(Buffer.from('stss'));
  dependent.writeUInt32BE(2, stss + 12);
  expect(() => heifFirstFrame(dependent)).toThrow();
});
