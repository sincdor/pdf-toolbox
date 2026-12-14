import { describe, expect, it } from 'vitest';
import { SlotLoads } from './slotLoads';

describe('photo selection loads', () => {
  it('keeps creation pending until both current selections finish', () => {
    const loads = new SlotLoads(2);
    const front = loads.start(0), back = loads.start(1);
    expect(loads.hasPending()).toBe(true);
    expect(loads.finish(0, front)).toBe(true);
    expect(loads.hasPending()).toBe(true);
    expect(loads.finish(1, back)).toBe(true);
    expect(loads.hasPending()).toBe(false);
  });

  it('ignores superseded results and failures regardless of completion order', () => {
    const loads = new SlotLoads(2);
    const older = loads.start(0), newer = loads.start(0);
    expect(loads.isCurrent(0, older)).toBe(false);
    expect(loads.finish(0, older)).toBe(false);
    expect(loads.hasPending()).toBe(true);
    expect(loads.isCurrent(0, newer)).toBe(true);
    expect(loads.finish(0, newer)).toBe(true);
    expect(loads.finish(0, older)).toBe(false);
    expect(loads.hasPending()).toBe(false);
  });
});
