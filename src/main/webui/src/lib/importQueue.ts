/** Serialize complete interactive import flows, even after an earlier flow fails. */
export function importQueue(onIdle: () => void) {
  let tail: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return {
    get busy() { return pending > 0; },
    run<T>(task: () => Promise<T>): Promise<T> {
      pending++;
      const result = tail.then(task);
      tail = result.catch(() => {}).finally(() => { if (--pending === 0) onIdle(); });
      return result;
    },
  };
}
