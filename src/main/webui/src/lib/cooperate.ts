/** Yield to the UI and observe cancellation at work boundaries. */
export async function cooperate(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  signal?.throwIfAborted();
}
