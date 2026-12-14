/** Tracks the latest asynchronous selection independently for each slot. */
export class SlotLoads {
  private versions: number[];
  private pending: boolean[];

  constructor(count: number) {
    this.versions = Array(count).fill(0);
    this.pending = Array(count).fill(false);
  }

  start(index: number): number {
    this.pending[index] = true;
    return ++this.versions[index];
  }

  isCurrent(index: number, version: number): boolean {
    return this.versions[index] === version;
  }

  finish(index: number, version: number): boolean {
    if (!this.isCurrent(index, version)) return false;
    this.pending[index] = false;
    return true;
  }

  hasPending(): boolean { return this.pending.some(Boolean); }
}
