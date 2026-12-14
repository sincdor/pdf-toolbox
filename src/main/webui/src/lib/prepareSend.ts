import type { CompressLevel } from './compress';

export type SendStep = { kind: 'compress'; level: CompressLevel } | { kind: 'raster'; page: number; dpi: number; gray: boolean };

/** Selects the next attempt from measured results; never performs an unnecessary step. */
export function nextSendStep(target: number, sizes: number[], steps: SendStep[]): SendStep | null {
  return sizes.length && Math.min(...sizes) > target ? steps[sizes.length - 1] ?? null : null;
}

export function sendSteps(pageWeights: number[], allowRaster: boolean): SendStep[] {
  const steps: SendStep[] = (['light', 'balanced', 'strong'] as const).map((level) => ({ kind: 'compress', level }));
  if (allowRaster) {
    const pages = pageWeights.map((weight, page) => ({ weight, page })).sort((a, b) => b.weight - a.weight || a.page - b.page);
    for (const [dpi, gray] of [[150, false], [120, false], [96, false], [96, true]] as const)
      for (const { page } of pages) steps.push({ kind: 'raster', page, dpi, gray });
  }
  return steps;
}

/** Run attempts against the best output while retaining cumulative raster trials. */
export async function runSendSteps<T>(input: Uint8Array, target: number, steps: SendStep[], attempt: (step: SendStep, best: Uint8Array, replacements: Map<number, T>, done: number) => Promise<{ bytes: Uint8Array; replacement?: T }>): Promise<Uint8Array> {
  let best = input;
  const sizes = [input.length];
  const replacements = new Map<number, T>();
  let step: SendStep | null;
  while ((step = nextSendStep(target, sizes, steps))) {
    const result = await attempt(step, best, replacements, sizes.length);
    if (step.kind === 'raster' && result.replacement !== undefined) replacements.set(step.page, result.replacement);
    if (result.bytes.length < best.length) best = result.bytes;
    sizes.push(best.length);
  }
  return best;
}
