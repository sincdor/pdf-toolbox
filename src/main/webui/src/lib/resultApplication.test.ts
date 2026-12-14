import { expect, it, vi } from 'vitest';
import { ResultApplication } from './resultApplication';

it('rejects concurrent applications and permits retry after completion', async () => {
  const gate = new ResultApplication();
  let finish!: () => void;
  const apply = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const first = gate.run(apply);
  expect(gate.pending).toBe(true);
  expect(await gate.run(apply)).toBe(false);
  expect(apply).toHaveBeenCalledTimes(1);
  finish();
  expect(await first).toBe(true);
  expect(gate.pending).toBe(false);
  expect(await gate.run(async () => {})).toBe(true);
});

it('signals cancellation before a pending load can commit', async () => {
  const gate = new ResultApplication();
  let finish!: () => void;
  const commit = vi.fn();
  const operation = gate.run(async signal => {
    await new Promise<void>(resolve => { finish = resolve; });
    if (!signal.aborted) commit();
  });
  gate.cancel(); finish();
  expect(await operation).toBe(false);
  expect(commit).not.toHaveBeenCalled();
  expect(gate.pending).toBe(false);
});

it('releases the guard when application fails', async () => {
  const gate = new ResultApplication();
  await expect(gate.run(async () => { throw new Error('failed'); })).rejects.toThrow('failed');
  expect(gate.pending).toBe(false);
});
