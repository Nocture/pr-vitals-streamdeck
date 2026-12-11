const MS_PER_HOUR = 3_600_000;

/** Spaces the calls of a slow job: at most `capacity` calls at once, then `callsPerHour` calls per hour. */
export class CallBucket {
  private calls: number;
  private refilledMs = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly callsPerHour: number,
  ) {
    this.calls = capacity;
  }

  /** Resolves when a call may go out, and counts it. */
  async take(): Promise<void> {
    this.refill();
    while (this.calls < 1) {
      await new Promise((resolve) => setTimeout(resolve, ((1 - this.calls) * MS_PER_HOUR) / this.callsPerHour));
      this.refill();
    }
    this.calls -= 1;
  }

  private refill(): void {
    const nowMs = Date.now();
    this.calls = Math.min(this.capacity, this.calls + ((nowMs - this.refilledMs) * this.callsPerHour) / MS_PER_HOUR);
    this.refilledMs = nowMs;
  }
}
