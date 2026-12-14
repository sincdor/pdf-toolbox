import type { Recipe, RecipeOperation } from './recipes';

/** A processor owns its input and must release any resources in its own finally block. */
export interface BatchProcessor<Input, State, Output, Warning> {
  open(input: Input, signal: AbortSignal): Promise<State>;
  apply(state: State, operation: RecipeOperation, signal: AbortSignal): Promise<State>;
  finish(state: State, signal: AbortSignal): Promise<{ output: Output; warnings: Warning[] }>;
  release(state: State): Promise<void> | void;
}

export type BatchResult<Input, Output, Warning> =
  | { input: Input; status: 'ok'; output: Output; warnings: Warning[] }
  | { input: Input; status: 'failed'; error: unknown };

/** Execute operations in order, isolating failures and stopping between asynchronous stages.
 * The processor must implement every operation, including explicit review for removeBlank.
 * A cancelled or partially processed file is never published as a successful result.
 */
export async function executeBatch<Input, State, Output, Warning>(
  inputs: readonly Input[], recipe: Recipe, processor: BatchProcessor<Input, State, Output, Warning>,
  signal: AbortSignal, onProgress?: (index: number, total: number) => void,
): Promise<{ results: BatchResult<Input, Output, Warning>[]; cancelled: boolean }> {
  const results: BatchResult<Input, Output, Warning>[] = [];
  for (const [index, input] of inputs.entries()) {
    if (signal.aborted) break;
    onProgress?.(index, inputs.length);
    const resultIndex = results.length;
    let state: State | undefined;
    let opened = false;
    try {
      state = await processor.open(input, signal);
      opened = true;
      signal.throwIfAborted();
      for (const operation of recipe.operations) {
        state = await processor.apply(state, operation, signal);
        signal.throwIfAborted();
      }
      const result = await processor.finish(state, signal);
      signal.throwIfAborted();
      results.push({ input, status: 'ok', ...result });
    } catch (error) {
      if (!signal.aborted) results.push({ input, status: 'failed', error });
    } finally {
      if (opened) {
        try { await processor.release(state as State); } catch (error) {
          if (!signal.aborted) {
            results.splice(resultIndex);
            results.push({ input, status: 'failed', error });
          }
        }
      }
    }
  }
  return { results, cancelled: signal.aborted };
}
