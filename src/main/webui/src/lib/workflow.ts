export type WorkflowState = 'idle' | 'preparing' | 'processing' | 'completed' | 'failed' | 'cancelled';
export type WorkflowEvent = 'start' | 'process' | 'complete' | 'fail' | 'cancel' | 'reset';

/** Ignore late events from a cancelled or finished operation. */
export function workflowTransition(state: WorkflowState, event: WorkflowEvent): WorkflowState {
  if (event === 'reset') return 'idle';
  if (event === 'start' && (state === 'idle' || state === 'failed' || state === 'cancelled' || state === 'completed')) return 'preparing';
  if (state !== 'preparing' && state !== 'processing') return state;
  if (event === 'process') return 'processing';
  if (event === 'complete') return 'completed';
  if (event === 'fail') return 'failed';
  if (event === 'cancel') return 'cancelled';
  return state;
}

/** Text displayed by the persistent workflow status region. */
export function workflowStatus(state: WorkflowState, labels: { processing: string; completed: string; failed: string; cancelled: string }): string {
  if (state === 'preparing' || state === 'processing') return labels.processing;
  if (state === 'completed' || state === 'failed' || state === 'cancelled') return labels[state];
  return '';
}

/** Active step while selecting inputs, configuring, processing, or downloading. */
export function workflowStep(state: WorkflowState, selected: boolean): number {
  if (state === 'completed') return 3;
  if (state === 'preparing' || state === 'processing') return 2;
  return selected ? 1 : 0;
}

/** Cancellation immediately unlocks configuration; late work must be guarded by its signal. */
export function cancelledWorkflow(): { busy: boolean; cancelled: boolean } {
  const state = workflowTransition('processing', 'cancel');
  return { busy: state === 'preparing' || state === 'processing', cancelled: state === 'cancelled' };
}
