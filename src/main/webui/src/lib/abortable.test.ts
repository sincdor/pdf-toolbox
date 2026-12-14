import { describe, expect, it } from 'vitest';
import { abortable } from './abortable';

describe('abortable recognition', () => {
  it('settles when cancelled during a recognition that never settles', async () => {
    const controller = new AbortController();
    const recognition = abortable(new Promise<string>(() => {}), controller.signal);
    controller.abort();
    await expect(recognition).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('returns recognition results normally', async () => {
    await expect(abortable(Promise.resolve('text'), new AbortController().signal)).resolves.toBe('text');
  });
});
