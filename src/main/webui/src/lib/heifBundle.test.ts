import { it, expect } from 'vitest';
import { heifFirstFrame } from './heifFrame';
import { inspectHeif } from './heif';
import { build, createServer } from 'vite';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext, Script } from 'node:vm';

it('serves a classic worker without module imports in Vite development', async () => {
  const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
  try {
    const worker = await server.transformRequest('/src/lib/heif-decoder.worker.js?worker_file&type=classic');
    expect(worker).toBeTruthy();
    expect(() => new Script(worker!.code)).not.toThrow();
    expect(worker!.code).toContain('importScripts(data.libraryUrl)');
    const main = await server.transformRequest('/src/lib/heif.ts');
    expect(main?.code).toContain('libraryUrl');
    expect(main?.code).toContain('wasmUrl');
  } finally { await server.close(); }
});

it('bundles a local decoder worker and decodes fixture stills without remote imports', async () => {
  const out = mkdtempSync(join(tmpdir(), 'pdf-heif-'));
  try {
    await build({ configFile: false, logLevel: 'silent', build: { outDir: out, emptyOutDir: true, rollupOptions: { input: 'src/lib/heif.ts' } } });
    const name = readdirSync(join(out, 'assets')).find(x => x.startsWith('heif-decoder.worker-'));
    expect(name).toBeTruthy();
    const assets = readdirSync(join(out, 'assets'));
    for (const [ext, source] of [['.js', 'libheif.js'], ['.wasm', 'libheif.wasm']]) {
      const asset = assets.find(x => x.startsWith('libheif-') && x.endsWith(ext));
      expect(asset).toBeTruthy();
      expect(readFileSync(join(out, 'assets', asset!))).toEqual(readFileSync(`node_modules/libheif-js/libheif-wasm/${source}`));
    }
    const script = readFileSync(join(out, 'assets', name!), 'utf8');
    expect(script).not.toMatch(/(?:fetch|importScripts|import)\s*\(\s*['"`]https?:\/\//i);
    expect(script).not.toMatch(/\bfrom\s*['"]https?:\/\//i);
    expect(script).not.toContain('new Function(');
    const decode = async (bytes: Buffer, all = false) => {
      const result = await new Promise<{ images?: { width: number; height: number; data: Uint8ClampedArray }[]; error?: string }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('HEIF worker timed out')), 15000);
        class ImageDataShim { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } }
        const sandbox: Record<string, unknown> = { console, setTimeout, clearTimeout, WebAssembly, Response, URL, location: { href: 'http://localhost/assets/worker.js' }, fetch: async () => new Response(readFileSync(join(out, 'assets', readdirSync(join(out, 'assets')).find(x => x.endsWith('.wasm'))!)), { headers: { 'Content-Type': 'application/wasm' } }), ImageData: ImageDataShim, ArrayBuffer, Uint8Array, Uint8ClampedArray, Int8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, DataView, postMessage: (value: unknown) => { clearTimeout(timer); resolve(value as { images?: { width: number; height: number; data: Uint8ClampedArray }[]; error?: string }); } };
        sandbox.self = sandbox; sandbox.globalThis = sandbox; sandbox.XMLHttpRequest = class { responseType = ''; response: ArrayBuffer | undefined; open() {} send() { const b = readFileSync(join(out, 'assets', readdirSync(join(out, 'assets')).find(x => x.endsWith('.wasm'))!)); this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }; sandbox.TextDecoder = TextDecoder; sandbox.TextEncoder = TextEncoder;
        const context = createContext(sandbox, { codeGeneration: { strings: false, wasm: true } }); sandbox.importScripts = () => runInContext(readFileSync(join(out, 'assets', readdirSync(join(out, 'assets')).find(x => x.startsWith('libheif-') && x.endsWith('.js'))!), 'utf8'), context); runInContext(script, context);
        const info = inspectHeif(bytes);
        (sandbox.onmessage as (event: unknown) => void)({ data: { buffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), all, primary: info.primary, expectedIds: info.items.map(item => item.id), libraryUrl: '/assets/libheif.js', wasmUrl: '/assets/libheif.wasm' } });
      });
      expect(result.error).toBeUndefined(); expect(result.images).toHaveLength(all ? 2 : 1); return result.images![0];
    };
    const frame = heifFirstFrame(readFileSync('e2e/fixtures/heic/h2a-ignore_1.heic'));
    expect(await decode(Buffer.from(frame))).toMatchObject({ width: 256, height: 144 });
    expect(await decode(readFileSync('e2e/fixtures/heic/libheif-example.heic'), true)).toBeTruthy();
    const original = readFileSync('e2e/fixtures/heic/h2a-1.heic');
    const plain = await decode(original); expect(plain).toMatchObject({ width: 1440, height: 960 });
    expect(await decode(readFileSync('e2e/fixtures/heic/h2a-ignore_1.heic'))).toMatchObject({ width: 256, height: 144 });
    // Add an item property to this fixture, updating box lengths and absolute mdat offsets.
    const transformed = (property: string, value: number) => {
      const b = Buffer.from(original);
      for (const [offset, extra] of [[24, 10], [237, 10], [245, 9]]) b.writeUInt32BE(b.readUInt32BE(offset) + extra, offset);
      for (const offset of [103, 121]) b.writeUInt32BE(b.readUInt32BE(offset) + 10, offset);
      const prop = Buffer.alloc(9); prop.writeUInt32BE(9); prop.write(property, 4); prop[8] = value;
      const result = Buffer.concat([b.subarray(0, 508), prop, b.subarray(508, 529), Buffer.from([5]), b.subarray(529)]);
      result.writeUInt32BE(27, 517); result[535] = 3;
      return result;
    };
    const rotated = await decode(transformed('irot', 1));
    expect(rotated).toMatchObject({ width: 960, height: 1440 });
    const mirrored = await decode(transformed('imir', 0));
    expect(mirrored).toMatchObject({ width: 1440, height: 960 });
    const pixel = (image: typeof plain, x: number, y: number) => Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));
    // libheif applies imir before returning pixels (vertical reversal for axis 0).
    expect(pixel(mirrored, 100, 200)).toEqual(pixel(plain, 100, 759));
  } finally { rmSync(out, { recursive: true, force: true }); }
}, 30000);

