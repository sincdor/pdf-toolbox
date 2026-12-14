import { describe, expect, it, vi } from 'vitest';
import { startChoice } from './storage';
import { startIdCopy } from './idCopyStart';

describe('starting an ID copy', () => {
  it.each(['add', 'new', 'cancel'] as const)('honors %s for an existing document', async choice => {
    const open = vi.fn();
    await startIdCopy(async () => startChoice(true, choice), open);
    if (choice === 'cancel') expect(open).not.toHaveBeenCalled();
    else expect(open).toHaveBeenCalledExactlyOnceWith(choice === 'new');
  });

  it('starts a new document when there are no pages', async () => {
    const open = vi.fn();
    await startIdCopy(async () => startChoice(false, 'new'), open);
    expect(open).toHaveBeenCalledExactlyOnceWith(true);
  });
});
