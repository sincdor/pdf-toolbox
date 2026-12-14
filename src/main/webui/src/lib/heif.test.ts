import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeHeif, inspectHeif, isHeifFile, sequenceHasPrimary } from './heif';
const fixture = (name: string) => readFileSync(`e2e/fixtures/heic/${name}`);
describe('HEIF import inspection', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it.each(['error', 'messageerror', 'timeout'])('terminates and reports worker %s', async kind => {
    vi.useFakeTimers();
    let instance: WorkerStub;
    class WorkerStub extends EventTarget { terminate = vi.fn(); postMessage = vi.fn(); constructor() { super(); instance = this; } }
    vi.stubGlobal('Worker', WorkerStub);
    const pending = decodeHeif(fixture('h2a-1.heic'), false);
    const check = expect(pending).rejects.toMatchObject({ name: 'AppError' });
    if (kind === 'error') instance!.dispatchEvent(new Event('error', { cancelable: true }));
    else if (kind === 'messageerror') instance!.dispatchEvent(new Event('messageerror'));
    else vi.advanceTimersByTime(60_000);
    await check; expect(instance!.terminate).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });
  it('terminates the worker when cancellation is requested', async () => {
    const terminate = vi.fn();
    class WorkerStub extends EventTarget { terminate = terminate; postMessage = vi.fn(); onmessage = null; }
    vi.stubGlobal('Worker', WorkerStub);
    const controller = new AbortController();
    const pending = decodeHeif(fixture('h2a-1.heic'), false, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminate).toHaveBeenCalledOnce();
  });
  it('passes the decoder asset URLs to the classic worker', async () => {
    const postMessage = vi.fn();
    class WorkerStub extends EventTarget { terminate = vi.fn(); postMessage = postMessage; onmessage = null; }
    vi.stubGlobal('Worker', WorkerStub);
    const controller = new AbortController();
    const pending = decodeHeif(fixture('h2a-1.heic'), false, controller.signal);
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ libraryUrl: expect.stringContaining('libheif'), wasmUrl: expect.stringContaining('libheif') }));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('recognizes extensions even without MIME and detects primary still metadata', () => {
    expect(isHeifFile({ name: 'photo.HEIF', type: '' })).toBe(true);
    expect(inspectHeif(fixture('h2a-1.heic'))).toMatchObject({ primary: 1002, sequence: false, items: [{ width: 1440, height: 960 }] });
    expect(inspectHeif(fixture('h2a-ignore_1.heic'))).toMatchObject({ sequence: true, primary: 1003, items: [{ width: 256, height: 144 }] });
    expect(inspectHeif(fixture('libheif-example.heic')).items).toHaveLength(2);
    // h2a-2 has a primary image and its thumbnail, not a collection.
    expect(inspectHeif(fixture('h2a-2.heic')).items).toHaveLength(1);
    expect(inspectHeif(fixture('h2a-2.heic')).inspectedItems).toHaveLength(2);
    const thumbnail = fixture('h2a-2.heic');
    const ref = thumbnail.indexOf(Buffer.from('thmb'));
    expect(ref).toBeGreaterThan(0);
    expect([thumbnail.readUInt16BE(ref + 4), thumbnail.readUInt16BE(ref + 6), thumbnail.readUInt16BE(ref + 8)]).toEqual([1005, 1, 1002]);
  });
  it('allows a sequence without still metadata to reach first-frame fallback', () => {
    const bytes = Buffer.from(fixture('h2a-ignore_1.heic'));
    const meta = bytes.indexOf(Buffer.from('meta')); expect(meta).toBeGreaterThan(0); bytes.write('free', meta);
    expect(inspectHeif(bytes)).toMatchObject({ sequence: true, items: [] });
  });
  it('inspects dependent and hidden images before starting the worker', () => {
    const data = Buffer.from(fixture('h2a-1.heic'));
    const ispe = data.indexOf(Buffer.from('ispe'));
    data.writeUInt32BE(9000, ispe + 8);
    const terminate = vi.fn();
    const WorkerStub = vi.fn().mockImplementation(() => ({ terminate }));
    vi.stubGlobal('Worker', WorkerStub);
    return expect(decodeHeif(data, false)).rejects.toThrow().then(() => expect(WorkerStub).not.toHaveBeenCalled());
  });
  it('rejects unsupported L-HEVC and corrupt data', () => {
    expect(() => inspectHeif(fixture('h2a-ignore_2.heic'))).toThrow();
    expect(() => inspectHeif(new Uint8Array([1, 2, 3]))).toThrow();
  });
  it('rejects oversized images before decoding', () => {
    const data = fixture('h2a-1.heic');
    const marker = data.indexOf(Buffer.from('ispe'));
    expect(marker).toBeGreaterThan(0);
    const copy = Buffer.from(data); copy.writeUInt32BE(9000, marker + 8);
    expect(() => inspectHeif(copy)).toThrow();
  });
});

it('requires the declared primary still for sequences', () => {
  const info = inspectHeif(fixture('h2a-ignore_1.heic'));
  expect(sequenceHasPrimary(info)).toBe(true);
  expect(sequenceHasPrimary({ ...info, primary: 42 })).toBe(false);
  expect(sequenceHasPrimary({ ...info, primary: undefined })).toBe(false);
});

it('checks coded SPS dimensions and rejects in-band parameter overrides before starting a worker', async () => {
  const { validateHevcConfigurations, validateHevcItemData, hevcSpsDimensions } = await import('./hevcPreflight');
  const data = fixture('h2a-1.heic');
  const info = inspectHeif(data);
  expect(() => validateHevcConfigurations(data)).not.toThrow();
  const { heifFirstFrame } = await import('./heifFrame');
  const frame = heifFirstFrame(fixture('h2a-ignore_1.heic')); const frameInfo = inspectHeif(frame); expect(() => validateHevcConfigurations(frame)).not.toThrow(); expect(() => validateHevcItemData(frame, frameInfo.inspectedItems.filter(x => ['hvc1', 'hev1', 'grid'].includes(x.type)))).not.toThrow();
  for (const name of ['libheif-example.heic', 'h2a-ignore_1.heic']) { const fixtureData = fixture(name); const fixtureInfo = inspectHeif(fixtureData); expect(() => validateHevcConfigurations(fixtureData)).not.toThrow(); expect(() => validateHevcItemData(fixtureData, fixtureInfo.inspectedItems.filter(x => ['hvc1', 'hev1', 'grid'].includes(x.type)))).not.toThrow(); }
  expect(() => validateHevcItemData(data, info.inspectedItems.filter(x => ['hvc1', 'hev1', 'grid'].includes(x.type)))).not.toThrow();
  const ue = (n: number) => { const value = (n + 1).toString(2); return '0'.repeat(value.length - 1) + value; };
  const makeSps = (width: number, height: number) => {
    let s = '0000' + '000' + '1' + '0'.repeat(96) + ue(0) + ue(1) + ue(width) + ue(height);
    s += '0'.repeat((8 - s.length % 8) % 8);
    const raw = Uint8Array.from([66, 1, ...s.match(/.{8}/g)!.map(x => parseInt(x, 2))]);
    const escaped: number[] = [raw[0], raw[1]];
    for (let i = 2; i < raw.length; i++) { if (escaped.length >= 2 && escaped.at(-1) === 0 && escaped.at(-2) === 0 && raw[i] <= 3) escaped.push(3); escaped.push(raw[i]); }
    return Uint8Array.from(escaped);
  };
  expect(hevcSpsDimensions(makeSps(9000, 2000))).toEqual([9000, 2000]);
  const sps = makeSps(9000, 2000);
  const config = Buffer.alloc(8 + 23 + 3 + 2 + sps.length); config.writeUInt32BE(config.length); config.write('hvcC', 4); config[8 + 21] = 3; config[8 + 22] = 1; config[31] = 33; config.writeUInt16BE(1, 32); config.writeUInt16BE(sps.length, 34); config.set(sps, 36);
  const box = (name: string, payload: Uint8Array) => { const b = Buffer.alloc(8 + payload.length); b.writeUInt32BE(b.length); b.write(name, 4); b.set(payload, 8); return b; };
  const wrapped = box('meta', Buffer.concat([Buffer.alloc(4), box('iprp', box('ipco', config))]));
  expect(() => validateHevcConfigurations(wrapped)).toThrow();
  const override = Buffer.from(data); const mdat = override.indexOf(Buffer.from('mdat')); expect(mdat).toBeGreaterThan(0);
  // First item starts after the eight-byte mdat header; preserve its NAL length.
  override[mdat + 8] = 33 << 1;
  expect(() => validateHevcItemData(override, info.inspectedItems.filter(x => ['hvc1', 'hev1', 'grid'].includes(x.type)))).toThrow();
});
