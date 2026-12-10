import streamDeck from "@elgato/streamdeck";
import {
  fetchMyPullRequests,
  fetchViewer,
  GitHubForbiddenError,
  GitHubRateLimitError,
  GitHubServerError,
  GitHubSsoError,
  GitHubUnauthorizedError,
} from "./github/client";
import { ownerSearch, reviewSearch } from "./github/owners";
import type { PullRequest } from "./prs/pull-request";
import type { Viewer } from "./github/types";
import { messageOf, REDRAW_LABEL } from "./log";
import { sortMyPrs } from "./prs/derive";

export const POLL_INTERVAL_MS = 60_000;
const SERVER_FAILURE_ATTEMPTS = 2;
const MS_PER_SECOND = 1000;
const OFFLINE_AFTER_FAILURES = 2;
const OFFLINE_AFTER_MS = 2 * POLL_INTERVAL_MS;
const POLL_LABEL = "GitHub poll";
const REVIEW_SEARCH_LABEL = "GitHub review search";

export type PollIssue = { kind: "offline" } | { kind: "rateLimited"; untilMs: number };
type TokenProblem = "expired" | "sso" | "noAccess";

export type PrSnapshot =
  | { kind: "noToken" }
  | { kind: "tokenProblem"; problem: TokenProblem; error: Error }
  | { kind: "waiting"; issue: PollIssue | null }
  | { kind: "ready"; prs: PullRequest[]; totalCount: number; updatedMs: number; issue: PollIssue | null };

// The pull requests that wait for the user's review. The token states are in the PrSnapshot.
export type ReviewSnapshot =
  | { kind: "waiting"; issue: PollIssue | null }
  | { kind: "ready"; prs: PullRequest[]; updatedMs: number; issue: PollIssue | null };

function withIssue(snapshot: PrSnapshot, issue: PollIssue): PrSnapshot {
  return snapshot.kind === "waiting" || snapshot.kind === "ready" ? { ...snapshot, issue } : snapshot;
}

// Why a single failed poll adds no notice: see "When it updates" in docs/how-it-works.md.
function withOfflineIssue<T extends { issue: PollIssue | null; updatedMs?: number }>(snapshot: T, failuresInRow: number): T {
  const isOld = snapshot.updatedMs !== undefined && Date.now() - snapshot.updatedMs >= OFFLINE_AFTER_MS;
  const isNoticeDue = failuresInRow >= OFFLINE_AFTER_FAILURES || isOld || snapshot.issue !== null;
  return isNoticeDue ? { ...snapshot, issue: { kind: "offline" } } : snapshot;
}

// Why a failure on GitHub's side is tried again: see "When it updates" in docs/how-it-works.md.
async function callGitHub<T>(label: string, call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const startMs = Date.now();
    try {
      return await call();
    } catch (error) {
      const isRetried = error instanceof GitHubServerError && attempt < SERVER_FAILURE_ATTEMPTS;
      const seconds = ((Date.now() - startMs) / MS_PER_SECOND).toFixed(1);
      streamDeck.logger.warn(`${label} failed after ${seconds} s${isRetried ? ", trying again" : ""}: ${messageOf(error)}`);
      if (!isRetried) throw error;
    }
  }
}

/**
 * Reads the open pull requests every 60 s, and only while a plugin key is visible.
 * A request while no key is visible sends nothing. The next visible key polls at once.
 * While a Review key is visible, each poll also searches the review requests.
 */
export class Poller {
  // Waiting until the first token arrives, so that no key asks for a token before the settings load.
  private current: PrSnapshot = { kind: "waiting", issue: null };
  private currentReview: ReviewSnapshot = { kind: "waiting", issue: null };
  private isReviewWanted = false;
  private token: string | null = null;
  private isTokenKnown = false;
  private isVisible = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pausedUntilMs: number | null = null;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private isRerunQueued = false;
  private failedPollsInRow = 0;
  private failedReviewSearchesInRow = 0;
  private currentViewer: Viewer | null = null;
  private ownersSeen = new Set<string>();
  private ownerChoices: Record<string, boolean> = {};

  constructor(private readonly onChange: () => void) {}

  get snapshot(): PrSnapshot {
    return this.current;
  }

  get reviewSnapshot(): ReviewSnapshot {
    return this.currentReview;
  }

  get viewer(): Viewer | null {
    return this.currentViewer;
  }

  get seenOwners(): string[] {
    return [...this.ownersSeen];
  }

  setOwnerChoices(choices: Record<string, boolean>): void {
    const previousSearch = this.currentSearch();
    this.ownerChoices = { ...choices };
    if (previousSearch !== null && previousSearch !== this.currentSearch()) void this.pollNow();
  }

  setToken(token: string | null): void {
    if (this.isTokenKnown && token === this.token) return;
    this.isTokenKnown = true;
    this.token = token;
    this.currentViewer = null;
    this.ownersSeen = new Set();
    this.current = token === null ? { kind: "noToken" } : { kind: "waiting", issue: null };
    this.currentReview = { kind: "waiting", issue: null };
    this.failedPollsInRow = 0;
    this.failedReviewSearchesInRow = 0;
    this.clearPause();
    this.notify();
    void this.pollNow();
  }

  setVisible(isVisible: boolean): void {
    if (isVisible === this.isVisible) return;
    this.isVisible = isVisible;
    if (isVisible) {
      this.timer = setInterval(() => void this.pollNow(), POLL_INTERVAL_MS);
      this.armPauseTimer();
      void this.pollNow();
    } else {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.clearPauseTimer();
    }
  }

  // A poll that runs already may leave out the review search. Then the next tick brings it.
  setReviewWanted(isWanted: boolean): void {
    if (isWanted === this.isReviewWanted) return;
    this.isReviewWanted = isWanted;
    if (isWanted && this.running === null) void this.pollNow();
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
    let next: PrSnapshot;
    let nextReview = this.currentReview;
    try {
      const viewer = this.currentViewer ?? (await callGitHub(POLL_LABEL, () => fetchViewer(polledToken)));
      if (polledToken !== this.token) return;
      this.currentViewer = viewer;
      const [{ prs, totalCount }, review] = await Promise.all([
        callGitHub(POLL_LABEL, () => fetchMyPullRequests(polledToken, ownerSearch(viewer.login, this.ownerChoices))),
        this.isReviewWanted ? this.searchReviewRequests(polledToken, viewer) : null,
      ]);
      if (polledToken === this.token) for (const pr of prs) this.ownersSeen.add(pr.owner);
      next = { kind: "ready", prs: sortMyPrs(prs), totalCount, updatedMs: Date.now(), issue: null };
      this.failedPollsInRow = 0;
      if (review !== null) nextReview = review;
    } catch (error) {
      if (polledToken !== this.token) return;
      next = this.snapshotAfterFailure(error);
      if (next.kind === "waiting" || next.kind === "ready") nextReview = { ...this.currentReview, issue: next.issue };
    }
    if (polledToken !== this.token) return;
    this.current = next;
    this.currentReview = nextReview;
    this.notify();
  }

  // A failed review search marks only the review snapshot, so that it never stops the other keys.
  private async searchReviewRequests(token: string, viewer: Viewer): Promise<ReviewSnapshot> {
    try {
      const search = () => fetchMyPullRequests(token, reviewSearch(viewer.login, this.ownerChoices));
      const { prs } = await callGitHub(REVIEW_SEARCH_LABEL, search);
      this.failedReviewSearchesInRow = 0;
      return { kind: "ready", prs: sortMyPrs(prs), updatedMs: Date.now(), issue: null };
    } catch (error) {
      if (error instanceof GitHubRateLimitError && error.resetMs > Date.now()) {
        return { ...this.currentReview, issue: { kind: "rateLimited", untilMs: error.resetMs } };
      }
      this.failedReviewSearchesInRow += 1;
      return withOfflineIssue(this.currentReview, this.failedReviewSearchesInRow);
    }
  }

  private currentSearch(): string | null {
    return this.currentViewer === null ? null : ownerSearch(this.currentViewer.login, this.ownerChoices);
  }

  private snapshotAfterFailure(error: unknown): PrSnapshot {
    if (error instanceof GitHubUnauthorizedError) return { kind: "tokenProblem", problem: "expired", error };
    if (error instanceof GitHubSsoError) return { kind: "tokenProblem", problem: "sso", error };
    if (error instanceof GitHubForbiddenError) return { kind: "tokenProblem", problem: "noAccess", error };
    if (error instanceof GitHubRateLimitError) {
      // A reset in the past sets no pause, so the next interval polls as usual.
      if (error.resetMs <= Date.now()) return this.current;
      this.pause(error.resetMs);
      return withIssue(this.current, { kind: "rateLimited", untilMs: error.resetMs });
    }
    this.failedPollsInRow += 1;
    const current = this.current;
    return current.kind === "waiting" || current.kind === "ready" ? withOfflineIssue(current, this.failedPollsInRow) : current;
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
