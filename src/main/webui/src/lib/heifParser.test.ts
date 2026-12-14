import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHeif } from './heifParser';
import { inspectHeif } from './heif';

const box = (type: string, ...contents: number[]) => { const bytes = new Uint8Array(8 + contents.length); new DataView(bytes.buffer).setUint32(0, bytes.length); bytes.set([...type].map(c => c.charCodeAt(0)), 4); bytes.set(contents, 8); return [...bytes]; };
const ftyp = box('ftyp', ...[...'heic'].map(c => c.charCodeAt(0)), 0, 0, 0, 0);
describe('HEIF metadata parser', () => {
  it('detects brands and sequence tracks', () => expect(parseHeif(new Uint8Array([...ftyp, ...box('moov')]))).toMatchObject({ brands: ['heic'], sequence: true }));
  it('associates item properties and excludes auxiliary images', () => {
    const infe = (id: number) => box('infe', 2, 0, 0, 0, 0, id, 0, 0, ...[...'hvc1'].map(c => c.charCodeAt(0)), 0);
    const iinf = box('iinf', 0, 0, 0, 0, 0, 2, ...infe(1), ...infe(2));
    const ispe = box('ispe', 0, 0, 0, 0, 0, 0, 1, 44, 0, 0, 0, 200);
    const ipco = box('ipco', ...ispe, ...box('irot', 1), ...box('imir', 1));
    const ipma = box('ipma', 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 3, 1, 2, 3);
    const meta = box('meta', 0, 0, 0, 0, ...box('pitm', 0, 0, 0, 0, 0, 1), ...iinf, ...box('iref', 0, 0, 0, 0, ...box('auxl', 0, 2, 0, 1, 0, 1)), ...box('iprp', ...ipco, ...ipma));
    expect(parseHeif(new Uint8Array([...ftyp, ...meta]))).toMatchObject({ primary: 1, items: [{ id: 1, width: 300, height: 200, rotation: 1, mirror: 1 }] });
  });
  it('excludes hidden items and dimg dependencies, including wide references', () => {
    const infe = (id: number, type: string, hidden = false) => box('infe', 2, 0, 0, hidden ? 1 : 0, 0, id, 0, 0, ...[...type].map(c => c.charCodeAt(0)), 0);
    const iinf = box('iinf', 0, 0, 0, 0, 0, 4, ...infe(1, 'grid'), ...infe(2, 'hvc1'), ...infe(3, 'hvc1', true), ...infe(4, 'hvc1'));
    const dimg = box('dimg', 0, 0, 0, 1, 0, 1, 0, 0, 0, 2);
    const info = parseHeif(new Uint8Array([...ftyp, ...box('meta', 0, 0, 0, 0, ...iinf, ...box('iref', 1, 0, 0, 0, ...dimg))]));
    expect(info.items.map(i => i.id)).toEqual([1, 4]);
    expect(info.inspectedItems.map(i => i.id)).toEqual([1, 2, 3, 4]);
  });
  it.each(['hidden', 'dependency', 'auxiliary'])('rejects oversized %s image metadata before decoding', kind => {
    const infe = (id: number, hidden: boolean) => box('infe', 2, 0, 0, hidden ? 1 : 0, 0, id, 0, 0, ...[...'hvc1'].map(c => c.charCodeAt(0)), 0);
    const iinf = box('iinf', 0, 0, 0, 0, 0, 2, ...infe(1, false), ...infe(2, kind === 'hidden'));
    const ispe = (width: number) => box('ispe', 0, 0, 0, 0, 0, 0, width >> 8, width & 255, 0, 0, 0, 100);
    const ipco = box('ipco', ...ispe(100), ...ispe(9000));
    const ipma = box('ipma', 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 1, 1, 0, 2, 1, 2);
    const ref = kind === 'dependency' ? box('dimg', 0, 1, 0, 1, 0, 2) : box('auxl', 0, 2, 0, 1, 0, 1);
    const meta = box('meta', 0, 0, 0, 0, ...iinf, ...box('iref', 0, 0, 0, 0, ...ref), ...box('iprp', ...ipco, ...ipma));
    expect(() => inspectHeif(new Uint8Array([...ftyp, ...meta]))).toThrow();
  });
  it('rejects truncated and overflowing boxes', () => { expect(() => parseHeif(new Uint8Array([0, 0, 0, 99, 102, 116, 121, 112]))).toThrow(); expect(() => parseHeif(new Uint8Array([0]))).toThrow(); });
  it.each(['h2a-1.heic', 'h2a-2.heic', 'h2a-ignore_1.heic', 'h2a-ignore_2.heic', 'libheif-example.heic'])('reads fixture %s', name => { const info = parseHeif(readFileSync(`e2e/fixtures/heic/${name}`)); expect(info.brands.length).toBeGreaterThan(0); if (name === 'h2a-ignore_1.heic') expect(info.sequence).toBe(true); });
});
