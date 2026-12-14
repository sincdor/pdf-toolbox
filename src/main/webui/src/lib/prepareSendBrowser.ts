import { boundedScale } from './render';
import { PDFDocument } from 'pdf-lib';
import { compressPdf } from './compress';
import { runSendSteps, sendSteps, type SendStep } from './prepareSend';
import { canvasBytes, mkCanvas } from './util';

/** Work only from the finished PDF: redacted source content is never reintroduced. */
export async function prepareSend(input: Uint8Array, target: number, allowRaster: boolean, progress: (step: SendStep, done: number, total: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  let best = input;
  let weights: number[] = [];
  if (allowRaster && best.length > target) {
    const source = await PDFDocument.load(input, { updateMetadata: false });
    for (let i = 0; i < source.getPageCount(); i++) {
      if (signal) await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      const one = await PDFDocument.create();
      const [page] = await one.copyPages(source, [i]);
      one.addPage(page);
      weights.push((await one.save()).length);
    }
  }
  const steps = sendSteps(weights, allowRaster);
  let rasterBase: Uint8Array | undefined;
  let task: Awaited<ReturnType<typeof import('./pdfjs').pdfjs.getDocument>> | undefined;
  try {
    best = await runSendSteps<Uint8Array>(input, target, steps, async (step, best, replacements, done) => {
      signal?.throwIfAborted();
      progress(step, done, steps.length);
      let candidate: Uint8Array;
      if (step.kind === 'compress') {
        candidate = (await compressPdf(best, step.level, undefined, undefined, signal)).bytes;
      } else {
        if (!rasterBase) {
          rasterBase = best;
          const { pdfjs, sharedWorker } = await import('./pdfjs');
          task = pdfjs.getDocument({ data: rasterBase.slice(), worker: sharedWorker, verbosity: 0 });
        }
        const pdf = await task!.promise;
        const page = await pdf.getPage(step.page + 1);
        const baseViewport = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: boundedScale(baseViewport.width, baseViewport.height, step.dpi / 72) });
        const canvas = mkCanvas(viewport.width, viewport.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        const render = page.render({ canvas, viewport });
        const cancel = () => render.cancel();
        signal?.addEventListener('abort', cancel, { once: true });
        try { signal?.throwIfAborted(); await render.promise; } finally { signal?.removeEventListener('abort', cancel); }
        signal?.throwIfAborted();
        if (step.gray) {
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < pixels.data.length; i += 4) {
            const v = Math.round(0.299 * pixels.data[i] + 0.587 * pixels.data[i + 1] + 0.114 * pixels.data[i + 2]);
            pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
          }
          ctx.putImageData(pixels, 0, 0);
        }
        const image = await canvasBytes(canvas, 'image/jpeg', 0.75);
        const proposed = new Map(replacements).set(step.page, image);
        candidate = await assembleRasterPages(rasterBase, proposed, async (out, index, jpg) => {
          const pdfPage = await pdf.getPage(index + 1);
          const size = pdfPage.getViewport({ scale: 1 });
          const img = await out.embedJpg(jpg);
          out.addPage([size.width, size.height]).drawImage(img, { x: 0, y: 0, width: size.width, height: size.height });
        }, signal);
        return { bytes: candidate, replacement: image };
      }
      return { bytes: candidate };
    });
  } finally { if (task) await task.destroy(); }
  signal?.throwIfAborted();
  return best;
}

/** Reuse one copier for all untouched pages so their shared resources stay shared. */
export async function assembleRasterPages<T>(base: Uint8Array, replacements: Map<number, T>, addReplacement: (out: PDFDocument, index: number, value: T) => Promise<void>, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const source = await PDFDocument.load(base, { updateMetadata: false });
  const out = await PDFDocument.create();
  const info = source.context.trailerInfo.Info;
  if (info) {
    const { PDFObjectCopier } = await import('pdf-lib');
    out.context.trailerInfo.Info = PDFObjectCopier.for(source.context, out.context).copy(info) as typeof info;
  }
  const untouched = Array.from({ length: source.getPageCount() }, (_, i) => i).filter((i) => !replacements.has(i));
  const copied = await out.copyPages(source, untouched);
  let next = 0;
  for (let i = 0; i < source.getPageCount(); i++) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (replacements.has(i)) await addReplacement(out, i, replacements.get(i)!);
    else out.addPage(copied[next++]);
  }
  signal?.throwIfAborted();
  return out.save();
}
