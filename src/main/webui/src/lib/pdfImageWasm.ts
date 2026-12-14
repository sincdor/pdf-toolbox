import { Jbig2Image, JpxImage } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs';
import jbig2Wasm from 'pdfjs-dist/wasm/jbig2.wasm?url&inline';
import openjpegWasm from 'pdfjs-dist/wasm/openjpeg.wasm?url&inline';

// Inline the existing pdf.js decoder assets so decoding never fetches at runtime.
const assets: Record<string, string> = { 'jbig2.wasm': jbig2Wasm, 'openjpeg.wasm': openjpegWasm };
Jbig2Image.setOptions({ useWasm: true, useWorkerFetch: false, getHandler: () => ({
  sendWithPromise: async (_: string, request: { filename: string }) => {
    const data = assets[request.filename];
    if (!data) throw new Error('Unknown decoder');
    return Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), c => c.charCodeAt(0));
  },
}) });
export { Jbig2Image, JpxImage };
