/**
 * QR decoding uses the browser's built-in BarcodeDetector when it exists (local, no network). No JavaScript QR decoder is
 * bundled, so on browsers without it the payload can be pasted manually.
 */
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export function qrDecodingAvailable(host: { BarcodeDetector?: BarcodeDetectorCtor } = globalThis as never): boolean {
  return typeof host.BarcodeDetector === 'function';
}

export async function detectQrPayloads(canvas: CanvasImageSource, host: { BarcodeDetector?: BarcodeDetectorCtor } = globalThis as never): Promise<string[]> {
  if (!qrDecodingAvailable(host)) return [];
  try {
    const detector = new host.BarcodeDetector!({ formats: ['qr_code'] });
    return (await detector.detect(canvas)).map(code => code.rawValue).filter(Boolean);
  } catch { return []; }
}
