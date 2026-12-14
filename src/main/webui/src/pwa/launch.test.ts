import { describe, expect, it, vi } from 'vitest';
import { startChoice } from '../lib/storage';
import { runLaunch } from './launch';

describe('file launch', () => {
  it('releases a dismissed launch without importing, allowing the next launch', async () => {
    let resolveChoice!: (choice: 'cancel') => void;
    const choice = new Promise<'cancel'>(resolve => { resolveChoice = resolve; });
    const importFiles = vi.fn(async (_replace: boolean) => {});
    const finish = vi.fn();
    const first = runLaunch(() => choice, importFiles, finish);
    resolveChoice('cancel');
    await first;
    expect(importFiles).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledOnce();
    await runLaunch(async () => 'new', importFiles, finish);
    expect(importFiles).toHaveBeenCalledWith(true);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(startChoice(true, 'cancel')).toBe('cancel');
  });

  it('releases the queue if obtaining files fails', async () => {
    const finish = vi.fn();
    await expect(runLaunch(async () => { throw new Error('failed'); }, vi.fn(), finish)).rejects.toThrow('failed');
    expect(finish).toHaveBeenCalledOnce();
  });
});
