import streamDeck from "@elgato/streamdeck";
import { GitHubForbiddenError, GitHubRateLimitError, GitHubRequestError, GitHubServerError, GitHubSsoError } from "../github/client";
import { openBuilds } from "../github/open-builds";
import { fetchStatusHistory } from "../github/rest";
import type { MyPullRequests } from "../github/types";
import { messageOf } from "../log";
import { prIdentity } from "../prs/derive";
import type { PullRequest } from "../prs/pull-request";

export const MAX_BUILD_AGE_MS = 6 * 3_600_000;
const REFUSAL_RETRY_MS = 3_600_000;
const MAX_CALLS_AT_ONCE = 10;

type KnownBuilds = { etag: string | null; openSinceMs: number[]; askAgainMs: number };

/**
 * Finds the builds that a green pull request hides: see "Hidden builds" in docs/how-it-works.md.
 * One instance serves one search with one token.
 */
export class HiddenBuilds {
  private known = new Map<string, KnownBuilds>();
  private pausedUntilMs = 0;

  /** Never fails. When GitHub does not answer, the last known builds count. */
  async reveal(token: string, { prs, greenWithStatuses }: MyPullRequests): Promise<PullRequest[]> {
    this.keepOnly(greenWithStatuses);
    if (Date.now() >= this.pausedUntilMs) await this.refresh(token, greenWithStatuses);
    return prs.map((pr) => {
      const openCount = this.openCountOf(pr);
      return openCount === 0 ? pr : { ...pr, rollupState: "PENDING", totalChecks: pr.totalChecks + openCount };
    });
  }

  private keepOnly(green: PullRequest[]): void {
    const identities = new Set(green.map(prIdentity));
    this.known = new Map([...this.known].filter(([identity]) => identities.has(identity)));
  }

  private openCountOf(pr: PullRequest): number {
    const oldestMs = Date.now() - MAX_BUILD_AGE_MS;
    return (this.known.get(prIdentity(pr))?.openSinceMs ?? []).filter((writtenMs) => writtenMs > oldestMs).length;
  }

  private async refresh(token: string, green: PullRequest[]): Promise<void> {
    try {
      for (let start = 0; start < green.length; start += MAX_CALLS_AT_ONCE) {
        await Promise.all(green.slice(start, start + MAX_CALLS_AT_ONCE).map((pr) => this.readHistory(token, pr)));
      }
    } catch (error) {
      streamDeck.logger.warn(`Status history lookup failed: ${messageOf(error)}`);
      if (error instanceof GitHubRateLimitError) this.pausedUntilMs = error.resetMs;
    }
  }

  private async readHistory(token: string, pr: PullRequest): Promise<void> {
    const identity = prIdentity(pr);
    const known = this.known.get(identity);
    if (known !== undefined && Date.now() < known.askAgainMs) return;
    try {
      const history = await fetchStatusHistory(token, pr.owner, pr.repository, pr.number, known?.etag ?? null);
      if (history === null) return;
      const openSinceMs = openBuilds(history.statuses);
      this.known.set(identity, { etag: history.etag, openSinceMs, askAgainMs: 0 });
      if (openSinceMs.length > 0) streamDeck.logger.info(`${identity} is not finished: open builds in its status history: ${openSinceMs.length}`);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      streamDeck.logger.warn(`GitHub refused the status history of ${identity}: ${messageOf(error)}`);
      this.known.set(identity, { etag: null, openSinceMs: [], askAgainMs: Date.now() + REFUSAL_RETRY_MS });
    }
  }
}

// An answer that the next poll will not change. It must not stop the reads of the other pull requests.
function isRefusal(error: unknown): boolean {
  const isRefusedRequest = error instanceof GitHubRequestError && !(error instanceof GitHubServerError);
  return isRefusedRequest || error instanceof GitHubForbiddenError || error instanceof GitHubSsoError;
}
