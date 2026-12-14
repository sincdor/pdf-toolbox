import { describe, expect, it } from 'vitest';
import { executeBatch, type BatchProcessor } from './batchExecutor';
import type { Recipe } from './recipes';

const recipe: Recipe = { version: 1, name: 'test', operations: [{ id: 'removeBlank', params: { threshold: 0.01 } }, { id: 'export', params: { mode: 'vector' } }] };

describe('batch executor', () => {
  it('runs operations in order, isolates failures and releases each opened file', async () => {
    const events: string[] = [];
    const processor: BatchProcessor<string, string, string, string> = {
      async open(input) { events.push(`open:${input}`); return input; },
      async apply(state, op) { events.push(`${state}:${op.id}`); if (state === 'bad') throw new Error('failed'); return state; },
      async finish(state) { return { output: state, warnings: ['warning'] }; },
      release(state) { events.push(`release:${state}`); },
    };
    const result = await executeBatch(['bad', 'good'], recipe, processor, new AbortController().signal);
    expect(result.results.map(r => r.status)).toEqual(['failed', 'ok']);
    expect(events).toEqual(['open:bad', 'bad:removeBlank', 'release:bad', 'open:good', 'good:removeBlank', 'good:export', 'release:good']);
    expect(result.results[1]).toMatchObject({ output: 'good', warnings: ['warning'] });
  });
  it('does not publish an interrupted file or start another', async () => {
    const abort = new AbortController(); const events: string[] = [];
    const processor: BatchProcessor<string, string, string, never> = {
      async open(input) { events.push(input); return input; },
      async apply(state) { abort.abort(); return state; },
      async finish(state) { return { output: state, warnings: [] }; },
      release(state) { events.push(`release:${state}`); },
    };
    const result = await executeBatch(['one', 'two'], recipe, processor, abort.signal);
    expect(result).toEqual({ results: [], cancelled: true });
    expect(events).toEqual(['one', 'release:one']);
  });
  it('stops after a completed file when cancellation occurs during the next', async () => {
    const abort = new AbortController(); const opened: string[] = [];
    const processor: BatchProcessor<string, string, string, never> = {
      async open(input) { opened.push(input); return input; },
      async apply(state) { if (state === 'two') abort.abort(); return state; },
      async finish(state) { return { output: state, warnings: [] }; },
      release() {},
    };
    const result = await executeBatch(['one', 'two', 'three'], recipe, processor, abort.signal);
    expect(result.cancelled).toBe(true);
    expect(result.results.map(r => r.input)).toEqual(['one']);
    expect(opened).toEqual(['one', 'two']);
  });
});
