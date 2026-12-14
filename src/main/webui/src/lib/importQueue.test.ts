import { expect, it } from 'vitest';
import { importQueue } from './importQueue';

it('waits for the whole interactive flow and continues after failure', async () => {
  const events: string[] = [];
  let resolve!: () => void;
  const q = importQueue(() => events.push('idle'));
  const first = q.run(async () => { events.push('password'); await new Promise<void>(r => { resolve = r; }); events.push('photo'); throw new Error('cancel'); });
  const second = q.run(async () => { events.push('choice'); });
  await Promise.resolve();
  expect(events).toEqual(['password']);
  expect(q.busy).toBe(true);
  resolve();
  await expect(first).rejects.toThrow('cancel');
  await second;
  await Promise.resolve();
  expect(events).toEqual(['password', 'photo', 'choice', 'idle']);
  expect(q.busy).toBe(false);
});
