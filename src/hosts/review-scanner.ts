import streamDeck from "@elgato/streamdeck";
import { BitbucketRateLimitError } from "../bitbucket/errors";
import { fetchReviewRequests } from "../bitbucket/pull-requests";
import { messageOf, REDRAW_LABEL } from "../log";
import { sortMyPrs } from "../prs/derive";
import { POLL_INTERVAL_MS } from "./bitbucket-poller";
import { CallBucket } from "./call-bucket";
import { type ReviewSnapshot, withOfflineIssue } from "./host-source";

export const REVIEW_CALL_CAPACITY = 40;
export const REVIEW_CALLS_PER_HOUR = 200;
export const MIN_SCAN_INTERVAL_MS = 300_000;
const OUTDATED_INTERVALS = 2;
const MS_PER_HOUR = 3_600_000;

// The viewer and the shown workspaces come from the Poller, once it knows them.
export type ReviewContext = { viewerUuid: string; workspaces: string[] };

class ScanDroppedError extends Error {}

/**
 * Scans the repositories for the pull requests that wait for the user's review, while a Review key is visible.
 * A scan starts at most every 5 minutes, and its calls come from a CallBucket, so a big workspace scans slowly.
 * The snapshot changes only when a scan is complete, so a failed call never shows a partial count.
 */
export class ReviewScanner {
  private current: ReviewSnapshot = { kind: "waiting", issue: null };
  private token: string | null = null;
  private isVisible = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly bucket = new CallBucket(REVIEW_CALL_CAPACITY, REVIEW_CALLS_PER_HOUR);
  // A new scan drops the running one: the running scan stops at its next call.
  private generation = 0;
  private isScanning = false;
  private startedMs: number | null = null;
  private scannedContext: string | null = null;
  private pausedUntilMs: number | null = null;
  private callsPerScan = 0;
  private failedScansInRow = 0;

  constructor(
    private readonly contextOf: () => ReviewContext | null,
    private readonly onChange: () => void,
  ) {}

  get snapshot(): ReviewSnapshot {
    const { current } = this;
    if (current.kind !== "ready" || current.issue !== null) return current;
    return Date.now() - current.updatedMs > this.outdatedAfterMs() ? { ...current, issue: { kind: "outdated" } } : current;
  }

  setToken(token: string | null): void {
    if (token === this.token) return;
    this.token = token;
    this.generation += 1;
    this.isScanning = false;
    this.startedMs = null;
    this.scannedContext = null;
    this.pausedUntilMs = null;
    this.failedScansInRow = 0;
    this.current = { kind: "waiting", issue: null };
    this.notify();
  }

  setVisible(isVisible: boolean): void {
    if (isVisible === this.isVisible) return;
    this.isVisible = isVisible;
    if (isVisible) {
      this.timer = setInterval(() => this.poke(), POLL_INTERVAL_MS);
      this.poke();
    } else if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Starts a scan when one is due: 5 minutes after the last start, or at once for new workspaces. */
  poke(): void {
    const { token } = this;
    const context = this.contextOf();
    if (token === null || context === null || !this.isVisible || this.isPaused()) return;
    const isNewContext = contextKeyOf(context) !== this.scannedContext;
    if (!isNewContext && (this.isScanning || !this.isDue())) return;
    void this.scan(token, context);
  }

  /** Drops a running scan and starts a new one, for example after the computer wakes up. */
  restart(): void {
    this.scannedContext = null;
    this.poke();
  }

  // A scan of many repositories takes longer than 5 minutes, because of the bucket.
  private outdatedAfterMs(): number {
    return OUTDATED_INTERVALS * Math.max(MIN_SCAN_INTERVAL_MS, (this.callsPerScan * MS_PER_HOUR) / REVIEW_CALLS_PER_HOUR);
  }

  private isDue(): boolean {
    return this.startedMs === null || Date.now() - this.startedMs >= MIN_SCAN_INTERVAL_MS;
  }

  private isPaused(): boolean {
    return this.pausedUntilMs !== null && Date.now() < this.pausedUntilMs;
  }

  private async scan(token: string, context: ReviewContext): Promise<void> {
    this.generation += 1;
    const generation = this.generation;
    this.isScanning = true;
    this.startedMs = Date.now();
    this.scannedContext = contextKeyOf(context);
    const isCurrent = () => generation === this.generation;
    let calls = 0;
    try {
      const prs = await fetchReviewRequests({
        token,
        ...context,
        beforeCall: async () => {
          if (isCurrent()) await this.bucket.take();
          if (!isCurrent()) throw new ScanDroppedError();
          calls += 1;
        },
        warn: (message) => streamDeck.logger.warn(message),
      });
      if (!isCurrent()) return;
      this.callsPerScan = calls;
      this.failedScansInRow = 0;
      this.current = { kind: "ready", prs: sortMyPrs(prs), updatedMs: Date.now(), issue: null };
    } catch (error) {
      if (!isCurrent()) return;
      streamDeck.logger.warn(`Bitbucket review scan failed: ${messageOf(error)}`);
      this.current = this.snapshotAfterFailure(error);
    } finally {
      if (isCurrent()) this.isScanning = false;
    }
    this.notify();
  }

  private snapshotAfterFailure(error: unknown): ReviewSnapshot {
    const { current } = this;
    if (error instanceof BitbucketRateLimitError && error.resetMs > Date.now()) {
      this.pausedUntilMs = error.resetMs;
      return { ...current, issue: { kind: "rateLimited", untilMs: error.resetMs } };
    }
    this.failedScansInRow += 1;
    // A key without a count would say "Loading" until the next scan, so it gets the notice at once.
    if (current.kind === "waiting") return { ...current, issue: { kind: "offline" } };
    return withOfflineIssue(current, this.failedScansInRow, this.outdatedAfterMs());
  }

  private notify(): void {
    try {
      this.onChange();
    } catch (error) {
      streamDeck.logger.warn(`${REDRAW_LABEL} failed: ${messageOf(error)}`);
    }
  }
}

// A slug has no space, so the joined text is unique.
function contextKeyOf({ viewerUuid, workspaces }: ReviewContext): string {
  return [viewerUuid, ...workspaces].join(" ");
}
