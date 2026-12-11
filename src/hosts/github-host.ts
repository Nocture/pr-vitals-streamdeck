import { githubIdentity } from "../github/identity";
import { ownerOptions } from "../github/owners";
import { APPROVED_PRS_URL, MORE_PRS_URL, REVIEW_REQUESTS_URL } from "../github/pages";
import { fetchDefaultBranch } from "../github/rest";
import { SSO_PAGE_URL, TOKEN_PAGE_URL } from "../github/token-pages";
import type { ListKind } from "../profiles";
import type { PullRequest } from "../prs/pull-request";
import { DefaultBranches } from "./default-branches";
import { POLL_INTERVAL_MS, Poller } from "./github-poller";
import type { HostSource, PrSnapshot, PrSourceOption, ReviewSnapshot, TokenFace } from "./host-source";

const LIST_URLS: Record<ListKind, string> = { mine: MORE_PRS_URL, deploy: APPROVED_PRS_URL, review: REVIEW_REQUESTS_URL };

/** GitHub: one GraphQL search per poll, and a second one while a visible Review key or Review slot shows GitHub. */
export class GitHubHost implements HostSource {
  readonly host = "github";
  readonly identity = githubIdentity;
  readonly pollIntervalMs = POLL_INTERVAL_MS;
  private readonly poller: Poller;
  private readonly defaultBranches = new DefaultBranches(fetchDefaultBranch);
  private token: string | null = null;
  private sourceChoices: Record<string, boolean> = {};

  constructor(onChange: () => void) {
    this.poller = new Poller(onChange);
  }

  get snapshot(): PrSnapshot {
    return this.poller.snapshot;
  }

  get reviewSnapshot(): ReviewSnapshot {
    return this.poller.reviewSnapshot;
  }

  setToken(token: string | null): void {
    this.token = token;
    this.defaultBranches.useToken(token);
    this.poller.setToken(token);
  }

  setSourceChoices(choices: Record<string, boolean>): void {
    this.sourceChoices = { ...choices };
    this.poller.setOwnerChoices(choices);
  }

  setVisible(isVisible: boolean): void {
    this.poller.setVisible(isVisible);
  }

  setReviewVisible(isVisible: boolean): void {
    this.poller.setReviewWanted(isVisible);
  }

  wake(): void {
    void this.poller.pollNow();
  }

  // A source is an owner: your own account or an organisation. Its login is its id.
  sourceOptions(): PrSourceOption[] {
    const { viewer } = this.poller;
    const options = viewer === null ? [] : ownerOptions(viewer, this.poller.seenOwners, this.sourceChoices);
    return options.map(({ login, isOwnAccount, isShown }) => ({ id: login, label: isOwnAccount ? `${login} (your own repos)` : login, isShown }));
  }

  defaultBranchOf(pr: PullRequest): string | undefined {
    return this.defaultBranches.branchOf(pr.owner, pr.repository);
  }

  async loadDefaultBranches(prs: PullRequest[], nowMs: number): Promise<boolean> {
    if (this.token === null) return false;
    const repos = prs.map((pr) => ({ owner: pr.owner, repo: pr.repository }));
    return this.defaultBranches.load(this.token, repos, nowMs);
  }

  listUrl(list: ListKind): string {
    return LIST_URLS[list];
  }

  tokenPageOf(face: TokenFace): string {
    return face === "sso" ? SSO_PAGE_URL : TOKEN_PAGE_URL;
  }
}
