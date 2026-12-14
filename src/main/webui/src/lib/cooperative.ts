/** Yield to the browser between items so input and cancellation can be handled. */
export async function forEachCooperative<T>(items: Iterable<T>, signal: AbortSignal | undefined, fn: (item: T, index: number) => void | Promise<void>, yieldControl: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 0))): Promise<void> {
  let index = 0;
  signal?.throwIfAborted();
  for (const item of items) {
    await yieldControl();
    signal?.throwIfAborted();
    await fn(item, index++);
    signal?.throwIfAborted();
  }
}
