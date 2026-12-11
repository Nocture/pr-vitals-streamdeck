import type { IdentityChecker } from "../account";
import type { ListKind } from "../profiles";
import type { Host, PullRequest } from "../prs/pull-request";

const OFFLINE_AFTER_FAILURES = 2;

export type TokenFace = "missing" | "expired" | "sso" | "noAccess";
export type PollIssue = { kind: "offline" } | { kind: "rateLimited"; untilMs: number };
// outdated: the review list is older than its host allows, for example after a sleep.
export type ReviewIssue = PollIssue | { kind: "outdated" };

export type PrSnapshot =
  | { kind: "noToken" }
  | { kind: "tokenProblem"; problem: Exclude<TokenFace, "missing">; error: Error }
  | { kind: "waiting"; issue: PollIssue | null }
  | { kind: "ready"; prs: PullRequest[]; totalCount: number; updatedMs: number; issue: PollIssue | null };

// The pull requests that wait for the user's review. The token states are in the PrSnapshot.
export type ReviewSnapshot =
  | { kind: "waiting"; issue: PollIssue | null }
  | { kind: "ready"; prs: PullRequest[]; updatedMs: number; issue: ReviewIssue | null };

/** A place whose pull requests the keys can show, for "Show PRs from". */
export type PrSourceOption = { id: string; label: string; isShown: boolean };

/**
 * The snapshot after a failed update. It gets the offline notice after two failures in a row, or at once when its
 * data is oldAfterMs old or it has a notice already. The reason is in "When it updates" of docs/how-it-works.md.
 */
export function withOfflineIssue<T extends { issue: unknown; updatedMs?: number }>(snapshot: T, failuresInRow: number, oldAfterMs: number): T {
  const isOld = snapshot.updatedMs !== undefined && Date.now() - snapshot.updatedMs >= oldAfterMs;
  const isNoticeDue = failuresInRow >= OFFLINE_AFTER_FAILURES || isOld || snapshot.issue !== null;
  return isNoticeDue ? { ...snapshot, issue: { kind: "offline" } } : snapshot;
}

/** The snapshot with the issue. A snapshot with a token problem or without a token has no issue. */
export function withIssue(snapshot: PrSnapshot, issue: PollIssue): PrSnapshot {
  return snapshot.kind === "waiting" || snapshot.kind === "ready" ? { ...snapshot, issue } : snapshot;
}

/** One host of pull requests: its poller, its default branches and its pages. Polls only while a visible key shows it. */
export interface HostSource {
  readonly host: Host;
  readonly identity: IdentityChecker;
  readonly snapshot: PrSnapshot;
  readonly reviewSnapshot: ReviewSnapshot;
  readonly pollIntervalMs: number;
  setToken(token: string | null): void;
  setSourceChoices(choices: Record<string, boolean>): void;
  setVisible(isVisible: boolean): void;
  setReviewVisible(isVisible: boolean): void;
  wake(): void;
  sourceOptions(): PrSourceOption[];
  defaultBranchOf(pr: PullRequest): string | undefined;
  loadDefaultBranches(prs: PullRequest[], nowMs: number): Promise<boolean>;
  listUrl(list: ListKind): string;
  tokenPageOf(face: TokenFace): string;
}
