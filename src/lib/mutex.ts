/** A tiny FIFO async mutex: `run` callbacks never overlap. */
export class AsyncMutex {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    // Keep the chain alive regardless of the task outcome.
    this.tail = result.catch(() => undefined);
    return result;
  }
}
