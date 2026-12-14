import { extractEmbeddedImages } from './embeddedImages';
import type { Doc, Source } from './types';

self.onmessage = async (event: MessageEvent<{ doc: Doc; sources: { id: string; bytes: Uint8Array }[] }>) => {
  try {
    const sources = new Map(event.data.sources.map(s => [s.id, { ...s, encrypted: false } as Source]));
    const png = async (rgba: Uint8ClampedArray, width: number, height: number) => {
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      const image = context.createImageData(width, height);
      image.data.set(rgba); context.putImageData(image, 0, 0);
      return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    };
    const compressed = async (bytes: Uint8Array, mime: string, width: number, height: number) => {
      const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
      try {
        if (bitmap.width !== width || bitmap.height !== height) throw new Error('Invalid image dimensions');
        const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      } finally { bitmap.close(); }
    };
    const result = await extractEmbeddedImages(event.data.doc, sources, new AbortController().signal, png, (done, total) => self.postMessage({ type: 'progress', done, total }), compressed);
    self.postMessage({ type: 'done', result });
  } catch { self.postMessage({ type: 'error' }); }
};
