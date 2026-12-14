import { describe, expect, it } from 'vitest';
import { cooperate } from './cooperate';

describe('cooperative processing', () => {
  it('yields and rejects when cancelled before or during a boundary', async () => {
    const controller = new AbortController();
    const pending = cooperate(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(cooperate(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(cooperate()).resolves.toBeUndefined();
  });
});
