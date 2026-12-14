/** Serializes result application and lets a confirmed dismissal cancel the pending load. */
export class ResultApplication {
  private controller: AbortController | null = null;
  get pending(): boolean { return this.controller !== null; }
  cancel(): void { this.controller?.abort(); }
  async run(apply: (signal: AbortSignal) => Promise<void>): Promise<boolean> {
    if (this.controller) return false;
    const controller = new AbortController();
    this.controller = controller;
    try { await apply(controller.signal); return !controller.signal.aborted; }
    finally { this.controller = null; }
  }
}
