import { describe, expect, it } from 'vitest';
import { cancelledWorkflow, workflowStatus, workflowTransition as next } from './workflow';

describe('workflow transitions', () => {
  it('tracks processing and completion', () => {
    expect(next(next(next('idle', 'start'), 'process'), 'complete')).toBe('completed');
    expect(next('completed', 'reset')).toBe('idle');
  });
  it('ignores late completion and failure after cancellation', () => {
    const state = next('processing', 'cancel');
    expect(state).toBe('cancelled');
    expect(next(state, 'complete')).toBe(state);
    expect(next(state, 'fail')).toBe(state);
    expect(next(state, 'start')).toBe('preparing');
  });
});

it('announces processing and each terminal state', () => {
  const labels = { processing: 'working', completed: 'ready', failed: 'failed', cancelled: 'cancelled' };
  expect(['idle', 'preparing', 'processing', 'completed', 'failed', 'cancelled'].map(state => workflowStatus(state as Parameters<typeof workflowStatus>[0], labels)))
    .toEqual(['', 'working', 'working', 'ready', 'failed', 'cancelled']);
});

it('shows selection, configuration, processing and download steps', async () => {
  const { workflowStep } = await import('./workflow');
  expect(workflowStep('idle', false)).toBe(0);
  expect(workflowStep('idle', true)).toBe(1);
  expect(workflowStep('preparing', true)).toBe(2);
  expect(workflowStep('processing', true)).toBe(2);
  expect(workflowStep('completed', true)).toBe(3);
  expect(workflowStep('cancelled', false)).toBe(0);
});

it('unlocks configuration as cancellation leaves processing', () => {
  expect(cancelledWorkflow()).toEqual({ busy: false, cancelled: true });
});
