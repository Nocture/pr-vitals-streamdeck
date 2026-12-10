import streamDeck from "@elgato/streamdeck";
import { BitbucketForbiddenError, BitbucketRateLimitError, BitbucketRequestError, BitbucketUnauthorizedError } from "../bitbucket/errors";
import { callBitbucket } from "../bitbucket/http";
import { MergeabilityCache } from "../bitbucket/mergeability-cache";
import { fetchMyPullRequests } from "../bitbucket/pull-requests";
import { fetchViewer, type Viewer } from "../bitbucket/viewer";
import { shownWorkspaces } from "../bitbucket/workspaces";
import { messageOf, REDRAW_LABEL } from "../log";
import { sortMyPrs } from "../prs/derive";
import { type PollIssue, type PrSnapshot, withOfflineIssue } from "./host-source";

export const POLL_INTERVAL_MS = 60_000;
const CALL_BUDGET_PER_HOUR = 600;
const HTTP_NOT_FOUND = 404;
const TICKS_PER_HOUR = 3_600_000 / POLL_INTERVAL_MS;
const OLD_AFTER_INTERVALS = 2;

/** How many 60 s ticks one poll takes, so that the polls of an hour stay inside CALL_BUDGET_PER_HOUR. */
export function ticksPerPoll(callsPerPoll: number): number {
  return Math.max(1, Math.ceil((callsPerPoll * TICKS_PER_HOUR) / CALL_BUDGET_PER_HOUR));
}

function withIssue(snapshot: PrSnapshot, issue: PollIssue): PrSnapshot {
  return snapshot.kind === "waiting" || snapshot.kind === "ready" ? { ...snapshot, issue } : snapshot;
}

/**
 * Reads the open pull requests every 60 s, or less often when one poll costs many calls, and only while a plugin key is visible.
 * A request while no key is visible sends nothing. The next visible key polls at once.
 */
export class Poller {
  // Waiting until the first token arrives, so that no key asks for a token before the settings load.
  private current: PrSnapshot = { kind: "waiting", issue: null };
  private token: string | null = null;
  private isTokenKnown = false;
  private isVisible = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pausedUntilMs: number | null = null;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private isRerunQueued = false;
  private failedPollsInRow = 0;
  private currentViewer: Viewer | null = null;
  private workspaceChoices: Record<string, boolean> = {};
  private mergeability = new MergeabilityCache();
  private callsPerPoll = 0;
  private ticksSincePoll = 0;

  constructor(private readonly onChange: () => void) {}

  get snapshot(): PrSnapshot {
    return this.current;
  }

  get viewer(): Viewer | null {
    return this.currentViewer;
  }

  get intervalMs(): number {
    return ticksPerPoll(this.callsPerPoll) * POLL_INTERVAL_MS;
  }

  setWorkspaceChoices(choices: Record<string, boolean>): void {
    const previousWorkspaces = this.shownWorkspacesText();
    this.workspaceChoices = { ...choices };
    if (previousWorkspaces !== null && previousWorkspaces !== this.shownWorkspacesText()) void this.pollNow();
  }

  setToken(token: string | null): void {
    if (this.isTokenKnown && token === this.token) return;
    this.isTokenKnown = true;
    this.token = token;
    this.currentViewer = null;
    this.mergeability = new MergeabilityCache();
    this.callsPerPoll = 0;
    this.failedPollsInRow = 0;
    this.current = token === null ? { kind: "noToken" } : { kind: "waiting", issue: null };
    this.clearPause();
    this.notify();
    void this.pollNow();
  }

  setVisible(isVisible: boolean): void {
    if (isVisible === this.isVisible) return;
    this.isVisible = isVisible;
    if (isVisible) {
      this.timer = setInterval(() => this.tick(), POLL_INTERVAL_MS);
      this.armPauseTimer();
      void this.pollNow();
    } else {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.clearPauseTimer();
    }
  }

  // A forced poll, for example after a new token, does not wait for its tick.
  private tick(): void {
    this.ticksSincePoll += 1;
    if (this.ticksSincePoll >= ticksPerPoll(this.callsPerPoll)) void this.pollNow();
  }

  pollNow(): Promise<void> {
    if (this.running) {
      this.isRerunQueued = true;
      return this.running;
    }
    this.running = this.pollUntilIdle();
    return this.running;
  }

  private async pollUntilIdle(): Promise<void> {
    await Promise.resolve(); // lets requests from the same tick share one poll
    do {
      this.isRerunQueued = false;
      await this.pollOnce();
    } while (this.isRerunQueued);
    this.running = null;
  }

  private async pollOnce(): Promise<void> {
    const polledToken = this.token;
    if (polledToken === null || !this.isVisible || this.isPaused()) return;
    this.ticksSincePoll = 0;
    // An answer for an old token must not fill the cache of the new one.
    const cache = this.mergeability;
    const warn = (message: string) => streamDeck.logger.warn(message);
    let next: PrSnapshot;
    try {
      const viewer = this.currentViewer ?? (await callBitbucket({ warn }, () => fetchViewer(polledToken)));
      if (polledToken !== this.token) return;
      this.currentViewer = viewer;
      const workspaces = shownWorkspaces(viewer.workspaces, this.workspaceChoices);
      const { prs, totalCount, callCount } = await fetchMyPullRequests({
        token: polledToken,
        viewerUuid: viewer.uuid,
        workspaces,
        cache,
        nowMs: Date.now(),
        warn,
      });
      if (polledToken !== this.token) return;
      this.callsPerPoll = callCount;
      this.failedPollsInRow = 0;
      next = { kind: "ready", prs: sortMyPrs(prs), totalCount, updatedMs: Date.now(), issue: null };
    } catch (error) {
      if (polledToken !== this.token) return;
      streamDeck.logger.warn(`Bitbucket poll failed: ${messageOf(error)}`);
      // A workspace that the user left or renamed answers 404, so the next poll reads the workspaces again.
      if (error instanceof BitbucketRequestError && error.status === HTTP_NOT_FOUND) this.currentViewer = null;
      next = this.snapshotAfterFailure(error);
    }
    if (polledToken !== this.token) return;
    this.current = next;
    this.notify();
  }

  // null until the first answer names the workspaces. A slug has no space, so the joined text is unique.
  private shownWorkspacesText(): string | null {
    return this.currentViewer === null ? null : shownWorkspaces(this.currentViewer.workspaces, this.workspaceChoices).join(" ");
  }

  private snapshotAfterFailure(error: unknown): PrSnapshot {
    if (error instanceof BitbucketUnauthorizedError) return { kind: "tokenProblem", problem: "expired", error };
    if (error instanceof BitbucketForbiddenError) return { kind: "tokenProblem", problem: "noAccess", error };
    if (error instanceof BitbucketRateLimitError) {
      // A reset in the past sets no pause, so the next interval polls as usual.
      if (error.resetMs <= Date.now()) return this.current;
      this.pause(error.resetMs);
      return withIssue(this.current, { kind: "rateLimited", untilMs: error.resetMs });
    }
    this.failedPollsInRow += 1;
    const { current } = this;
    if (current.kind !== "waiting" && current.kind !== "ready") return current;
    return withOfflineIssue(current, this.failedPollsInRow, OLD_AFTER_INTERVALS * this.intervalMs);
  }

  private isPaused(): boolean {
    return this.pausedUntilMs !== null && Date.now() < this.pausedUntilMs;
  }

  private pause(untilMs: number): void {
    this.pausedUntilMs = untilMs;
    this.armPauseTimer();
  }

  private armPauseTimer(): void {
    this.clearPauseTimer();
    if (this.pausedUntilMs === null || !this.isVisible) return;
    const delayMs = this.pausedUntilMs - Date.now();
    if (delayMs <= 0) {
      this.pausedUntilMs = null;
      return;
    }
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      this.pausedUntilMs = null;
      void this.pollNow();
    }, delayMs);
  }

  private clearPauseTimer(): void {
    if (this.pauseTimer !== null) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
  }

  private clearPause(): void {
    this.pausedUntilMs = null;
    this.clearPauseTimer();
  }

  private notify(): void {
    try {
      this.onChange();
    } catch (error) {
      streamDeck.logger.warn(`${REDRAW_LABEL} failed: ${messageOf(error)}`);
    }
  }
}
