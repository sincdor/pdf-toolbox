import { describe, expect, it } from 'vitest';
import { nextSendStep, sendSteps } from './prepareSend';

describe('prepare to send strategy', () => {
  it('stops immediately when already under the target', () => {
    expect(nextSendStep(100, [99], sendSteps([500], true))).toBeNull();
  });

  it('tries compression in order, then heavier pages first, stopping when a step fits', () => {
    const steps = sendSteps([20, 100], true);
    const observed = [300];
    const attempts = [];
    for (const size of [280, 230, 210, 90]) {
      const step = nextSendStep(100, observed, steps);
      attempts.push(step);
      observed.push(size);
    }
    expect(attempts).toEqual([
      { kind: 'compress', level: 'light' }, { kind: 'compress', level: 'balanced' },
      { kind: 'compress', level: 'strong' }, { kind: 'raster', page: 1, dpi: 150, gray: false },
    ]);
    expect(nextSendStep(100, observed, steps)).toBeNull();
    expect(steps.at(-1)).toEqual({ kind: 'raster', page: 0, dpi: 96, gray: true });
  });

  it('exhausts attempts for an impossible target and respects raster opt-in', () => {
    const steps = sendSteps([50], false);
    const sizes = [500, 400, 400, 350];
    expect(steps).toHaveLength(3);
    expect(nextSendStep(1, sizes, steps)).toBeNull();
  });
});

it('keeps growing raster trials until shared resources can be removed', async () => {
  const { runSendSteps } = await import('./prepareSend');
  const steps = sendSteps([100, 100], true);
  const seen: number[][] = [];
  const result = await runSendSteps<number>(new Uint8Array(500), 100, steps, async (step, best, replacements) => {
    if (step.kind === 'compress') return { bytes: best };
    seen.push([...replacements.keys()]);
    return { bytes: new Uint8Array(replacements.size ? 40 : 550), replacement: step.page };
  });
  expect(seen).toEqual([[], [0]]);
  expect(result.length).toBe(40);
});

it('returns the smallest output if cumulative trials cannot reach the target', async () => {
  const { runSendSteps } = await import('./prepareSend');
  const result = await runSendSteps<number>(new Uint8Array(500), 1, sendSteps([1], true), async (step, best) =>
    step.kind === 'compress' ? { bytes: new Uint8Array(400) } : { bytes: new Uint8Array(600), replacement: step.page });
  expect(result.length).toBe(400);
});
