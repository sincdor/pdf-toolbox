/** Manage startup separately because Tesseract 7 can leave its startup promise pending. */
export function startOcrWorker<T extends { terminate(): Promise<unknown> }>(
  create: (onWorker: (worker: { terminate(): void }) => void, onError: (error: unknown) => void) => Promise<T>,
) {
  let raw: { terminate(): void } | undefined;
  let settled = false;
  let rejectStartup!: (error: unknown) => void;
  const startup = new Promise<T>((resolve, reject) => {
    rejectStartup = reject;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      raw?.terminate();
      reject(error);
    };
    try {
      create(worker => {
        raw = worker;
        if (settled) worker.terminate();
      }, fail).then(worker => {
        if (settled) { void worker.terminate(); return; }
        settled = true;
        resolve(worker);
      }, fail);
    } catch (error) { fail(error); }
  });
  return {
    startup,
    cancel() {
      if (settled) { raw?.terminate(); return; }
      settled = true;
      raw?.terminate();
      rejectStartup(new Error('OCR cancelled'));
    },
  };
}
