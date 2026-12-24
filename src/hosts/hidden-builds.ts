import streamDeck from "@elgato/streamdeck";
import {
  fetchStatusIds,
  GitHubForbiddenError,
  GitHubRateLimitError,
  GitHubRequestError,
  GitHubServerError,
  GitHubSsoError,
} from "../github/client";
import { openBuilds } from "../github/open-builds";
import { fetchCommitStatuses } from "../github/rest";
import type { CommitStatusIds, GreenPullRequest, MyPullRequests } from "../github/types";
import { messageOf } from "../log";
import type { PullRequest } from "../prs/pull-request";

export const MAX_BUILD_AGE_MS = 6 * 3_600_000;
const REFUSAL_RETRY_MS = 3_600_000;
const MAX_CALLS_AT_ONCE = 10;

type KnownBuilds = { statusKey: string; openSinceMs: number[] };

/**
 * Finds the builds that a green pull request hides: see "Hidden builds" in docs/how-it-works.md.
 * One instance serves one search with one token. It reads a status history only when a status changed.
 */
export class HiddenBuilds {
  private known = new Map<string, KnownBuilds>();
  private pausedUntilMs = 0;

  /** Never fails. When GitHub does not answer, the last known builds count. */
  async reveal(token: string, { prs, greenWithStatuses }: MyPullRequests): Promise<PullRequest[]> {
    this.keepOnly(greenWithStatuses);
    if (greenWithStatuses.length > 0 && Date.now() >= this.pausedUntilMs) await this.refresh(token, greenWithStatuses);
    const openCounts = new Map(greenWithStatuses.map(({ nodeId, pr }) => [pr, this.openCountOf(nodeId)]));
    return prs.map((pr) => {
      const openCount = openCounts.get(pr) ?? 0;
      return openCount === 0 ? pr : { ...pr, rollupState: "PENDING", totalChecks: pr.totalChecks + openCount };
    });
  }

  private keepOnly(green: GreenPullRequest[]): void {
    const nodeIds = new Set(green.map(({ nodeId }) => nodeId));
    this.known = new Map([...this.known].filter(([nodeId]) => nodeIds.has(nodeId)));
  }

  private openCountOf(nodeId: string): number {
    const oldestMs = Date.now() - MAX_BUILD_AGE_MS;
    return (this.known.get(nodeId)?.openSinceMs ?? []).filter((writtenMs) => writtenMs > oldestMs).length;
  }

  private async refresh(token: string, green: GreenPullRequest[]): Promise<void> {
    try {
      const prs = new Map(green.map(({ nodeId, pr }) => [nodeId, pr]));
      const statusIds = await fetchStatusIds(token, [...prs.keys()]);
      const changed = statusIds.filter((ids) => this.known.get(ids.nodeId)?.statusKey !== statusKeyOf(ids));
      for (let start = 0; start < changed.length; start += MAX_CALLS_AT_ONCE) {
        const batch = changed.slice(start, start + MAX_CALLS_AT_ONCE);
        await Promise.all(batch.map((ids) => this.readHistory(token, prs.get(ids.nodeId), ids)));
      }
    } catch (error) {
      streamDeck.logger.warn(`GitHub hidden builds lookup failed: ${messageOf(error)}`);
      if (error instanceof GitHubRateLimitError) this.pausedUntilMs = error.resetMs;
      if (isRefusal(error)) this.pausedUntilMs = Date.now() + REFUSAL_RETRY_MS;
    }
  }

  // An answer that will not change counts as "no open build", so that one repo never stops the others.
  private async readHistory(token: string, pr: PullRequest | undefined, ids: CommitStatusIds): Promise<void> {
    if (pr === undefined) return;
    let openSinceMs: number[] = [];
    try {
      openSinceMs = openBuilds(await fetchCommitStatuses(token, pr.owner, pr.repository, ids.commit));
    } catch (error) {
      const isFinalAnswer = isRefusal(error) || (error instanceof GitHubRequestError && !(error instanceof GitHubServerError));
      if (!isFinalAnswer) throw error;
      streamDeck.logger.warn(`Status history lookup failed for ${pr.owner}/${pr.repository}: ${messageOf(error)}`);
    }
    this.known.set(ids.nodeId, { statusKey: statusKeyOf(ids), openSinceMs });
  }
}

function isRefusal(error: unknown): boolean {
  return error instanceof GitHubForbiddenError || error instanceof GitHubSsoError;
}

function statusKeyOf({ commit, statusIds }: CommitStatusIds): string {
  return [commit, ...statusIds].join();
}
