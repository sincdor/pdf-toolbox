import { zipSync } from 'fflate';

const listeners = new Set<(type: string) => void>();
export function onDownload(listener: (type: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function downloadBytes(bytes: Uint8Array, name: string, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  listeners.forEach(listener => listener(type));
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** ZIP sem compressão (os PDFs já vêm comprimidos). */
export function zipFiles(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const used = new Set<string>();
  return zipSync(Object.fromEntries(files.map((f) => {
    let name = f.name, n = 2;
    const match = /^(.*?)(\.[^.]*)?$/.exec(f.name)!;
    while (used.has(name)) name = `${match[1]}_${n++}${match[2] ?? ''}`;
    used.add(name);
    return [name, [f.bytes, { level: 0 }]];
  }))); 
}

/** Package each file separately, allowing cancellation and UI updates between files. */
export async function zipFilesCooperative(files: { name: string; bytes: Uint8Array }[], signal: AbortSignal, progress: (n: number, total: number) => void = () => {}): Promise<Uint8Array> {
  const { Zip, ZipPassThrough } = await import('fflate');
  const { forEachCooperative } = await import('./cooperative');
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => { if (error) throw error; chunks.push(chunk); });
  const used = new Set<string>();
  await forEachCooperative(files, signal, (file, i) => {
    let name = file.name, n = 2;
    const match = /^(.*?)(\.[^.]*)?$/.exec(name)!;
    while (used.has(name)) name = `${match[1]}_${n++}${match[2] ?? ''}`;
    used.add(name);
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(file.bytes, true);
    progress(i + 1, files.length);
  });
  signal.throwIfAborted();
  zip.end();
  const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
