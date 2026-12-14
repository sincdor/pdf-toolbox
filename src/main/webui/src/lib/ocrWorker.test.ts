import { describe, expect, it, vi } from 'vitest';
import { startOcrWorker } from './ocrWorker';

describe('OCR worker startup', () => {
  it('rejects and terminates when language loading reports an error while startup hangs', async () => {
    const terminate = vi.fn();
    const task = startOcrWorker((_worker, error) => {
      _worker({ terminate });
      queueMicrotask(() => error(new Error('model unavailable')));
      return new Promise<{ terminate(): Promise<void> }>(() => {});
    });
    await expect(task.startup).rejects.toThrow('model unavailable');
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('settles and terminates immediately when cancelled during loading', async () => {
    const terminate = vi.fn();
    const task = startOcrWorker(onWorker => {
      onWorker({ terminate });
      return new Promise<{ terminate(): Promise<void> }>(() => {});
    });
    task.cancel();
    await expect(task.startup).rejects.toThrow('OCR cancelled');
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('terminates a worker that arrives after cancellation', async () => {
    let onWorker!: (worker: { terminate(): void }) => void;
    const terminate = vi.fn();
    const task = startOcrWorker(callback => {
      onWorker = callback;
      return new Promise<{ terminate(): Promise<void> }>(() => {});
    });
    task.cancel();
    onWorker({ terminate });
    await expect(task.startup).rejects.toThrow('OCR cancelled');
    expect(terminate).toHaveBeenCalledOnce();
  });
});
