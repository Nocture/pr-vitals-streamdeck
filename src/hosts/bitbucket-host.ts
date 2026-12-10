import { bitbucketIdentity } from "../bitbucket/identity";
import { fetchDefaultBranch } from "../bitbucket/repository";
import { TOKEN_PAGE_URL } from "../bitbucket/token-pages";
import { shownWorkspaces, workspaceOptions } from "../bitbucket/workspaces";
import type { ListKind } from "../profiles";
import type { PullRequest } from "../prs/pull-request";
import { Poller } from "./bitbucket-poller";
import { DefaultBranches } from "./default-branches";
import type { HostSource, PrSnapshot, PrSourceOption, ReviewSnapshot, TokenFace } from "./host-source";
import { type ReviewContext, ReviewScanner } from "./review-scanner";

const DASHBOARD_URL = "https://bitbucket.org/dashboard/pullrequests";

/** Bitbucket: one list call per workspace, and a scan of the repositories while a Review key is visible. */
export class BitbucketHost implements HostSource {
  readonly host = "bitbucket";
  readonly identity = bitbucketIdentity;
  private readonly poller: Poller;
  private readonly reviews: ReviewScanner;
  private readonly defaultBranches = new DefaultBranches(fetchDefaultBranch);
  private token: string | null = null;
  private sourceChoices: Record<string, boolean> = {};

  constructor(onChange: () => void) {
    this.poller = new Poller(() => {
      this.reviews.poke();
      onChange();
    });
    this.reviews = new ReviewScanner(() => this.reviewContext(), onChange);
  }

  get snapshot(): PrSnapshot {
    return this.poller.snapshot;
  }

  get reviewSnapshot(): ReviewSnapshot {
    return this.reviews.snapshot;
  }

  get pollIntervalMs(): number {
    return this.poller.intervalMs;
  }

  setToken(token: string | null): void {
    this.token = token;
    this.defaultBranches.useToken(token);
    this.poller.setToken(token);
    this.poller.setWorkspaceChoices(this.sourceChoices);
    this.reviews.setToken(token);
    this.reviews.poke();
  }

  setSourceChoices(choices: Record<string, boolean>): void {
    this.sourceChoices = { ...choices };
    this.poller.setWorkspaceChoices(choices);
  }

  setVisible(isVisible: boolean): void {
    this.poller.setVisible(isVisible);
  }

  setReviewVisible(isVisible: boolean): void {
    this.reviews.setVisible(isVisible);
  }

  wake(): void {
    void this.poller.pollNow();
    this.reviews.restart();
  }

  // A source is a workspace. Its slug is its id and its label.
  sourceOptions(): PrSourceOption[] {
    const { viewer } = this.poller;
    const options = viewer === null ? [] : workspaceOptions(viewer.workspaces, this.sourceChoices);
    return options.map(({ slug, isShown }) => ({ id: slug, label: slug, isShown }));
  }

  defaultBranchOf(pr: PullRequest): string | undefined {
    return this.defaultBranches.branchOf(pr.owner, pr.repository);
  }

  async loadDefaultBranches(prs: PullRequest[], nowMs: number): Promise<boolean> {
    if (this.token === null) return false;
    const repos = prs.map((pr) => ({ owner: pr.owner, repo: pr.repository }));
    return this.defaultBranches.load(this.token, repos, nowMs);
  }

  listUrl(_list: ListKind): string {
    return DASHBOARD_URL;
  }

  tokenPageOf(_face: TokenFace): string {
    return TOKEN_PAGE_URL;
  }

  // null until the Poller knows the viewer of the token.
  private reviewContext(): ReviewContext | null {
    const { viewer } = this.poller;
    return viewer === null ? null : { viewerUuid: viewer.uuid, workspaces: shownWorkspaces(viewer.workspaces, this.sourceChoices) };
  }
}
