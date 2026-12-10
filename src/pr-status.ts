import streamDeck from "@elgato/streamdeck";
import { Account } from "./account";
import { bitbucketIdentity } from "./bitbucket/identity";
import type { PrKeyView } from "./face/pr-face";
import { FrameTimer } from "./frame-timer";
import { GitHubHost } from "./hosts/github-host";
import type { HostSource, PrSnapshot, ReviewSnapshot, TokenFace } from "./hosts/host-source";
import type { PullRequest } from "./prs/pull-request";
import { browseUrlOf } from "./jira/client";
import { JiraStatuses } from "./jira/statuses";
import { REDRAW_LABEL, warnOnFailure } from "./log";
import type { ListKind } from "./profiles";
import { branchProjects, finishedShareOf, leadOf, pipelineOf, problemOf, reviewOf } from "./prs/derive";
import { DEPLOYABLE_REVIEWS, deployList } from "./prs/deploy";
import { FailureClock } from "./prs/failure-clock";
import { noticeOf } from "./prs/notices";
import { type AccountView, type PropertyInspectorHost, sendAccount } from "./property-inspector";
import { githubTokenOf, type GlobalSettings, jiraEmailOf, jiraSiteHost, jiraTokenOf } from "./settings";
import { SettingsStore } from "./settings-store";

/** A set of keys that shows the pull requests, for example the keys of one action. */
export interface StatusView {
  hasVisibleKeys(): boolean;
  isAnimating(): boolean;
  redraw(): Promise<void>;
}

export const APPEAR_SETTLE_MS = 50;
const JIRA_REFRESH_LABEL = "Refreshing the Jira statuses";
const SEND_ACCOUNT_LABEL = "Sending the account to the settings page";

/**
 * The state that all keys share: the settings, the account, the pull requests, the Jira statuses, the repo colours
 * and the animation frame.
 */
export class PrStatus implements PropertyInspectorHost {
  private readonly views: StatusView[] = [];
  private readonly reviewViews: StatusView[] = [];
  private readonly failureClock = new FailureClock();
  private readonly frames = new FrameTimer(() => void warnOnFailure(this.redrawAll(), REDRAW_LABEL));
  private readonly jiraStatuses = new JiraStatuses();
  private readonly hosts: HostSource[] = [new GitHubHost(() => this.snapshotChanged())];
  private readonly account = new Account(
    { github: this.github.identity, bitbucket: bitbucketIdentity },
    () => this.accountChanged(),
  );
  private readonly store = new SettingsStore(() => this.settingsChanged());
  private appearTimer: ReturnType<typeof setTimeout> | null = null;
  // A settings page asks for the account when it opens, so a change sends only a view that differs from this one.
  private sentAccountJson: string | null = null;

  addView(view: StatusView): void {
    this.views.push(view);
  }

  /** A view that shows the review requests, so that the hosts search them while its keys are visible. */
  addReviewView(view: StatusView): void {
    this.reviewViews.push(view);
  }

  get settings(): GlobalSettings {
    return this.store.settings;
  }

  get snapshot(): PrSnapshot {
    return this.github.snapshot;
  }

  get reviewSnapshot(): ReviewSnapshot {
    return this.github.reviewSnapshot;
  }

  get frame(): number {
    return this.frames.frame;
  }

  isPulsing(pr: PullRequest): boolean {
    return this.failureClock.isPulsing(pr, Date.now());
  }

  activateAccount(): void {
    this.account.activate();
  }

  accountView(): AccountView {
    const { snapshot } = this;
    return {
      // The PR search can find a refused token after its check passed, for example when it expires or lacks SSO.
      token: snapshot.kind === "tokenProblem" ? this.github.identity.problemOf(snapshot.error) : this.account.tokenOf("github"),
      jira: this.account.jira,
      jiraProjectCount: this.account.jiraProjects?.length ?? null,
      sources: this.github.sourceOptions(),
      updatedMs: snapshot.kind === "ready" ? snapshot.updatedMs : null,
      pollIntervalMs: this.github.pollIntervalMs,
      jiraUpdatedMs: this.jiraStatuses.updatedMs,
    };
  }

  async setRepoColor(repo: string, color: string): Promise<void> {
    if (this.store.setRepoColor(repo, color)) await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
  }

  async setSourceShown(id: string, isShown: boolean): Promise<void> {
    const isKnownSource = this.github.sourceOptions().some((option) => option.id === id);
    if (isKnownSource && this.store.setOwnerShown(id, isShown)) this.github.setSourceChoices(this.store.ownerChoices);
  }

  deployPrs(): PullRequest[] {
    const { snapshot } = this;
    if (snapshot.kind !== "ready") return [];
    return deployList(snapshot.prs, (pr) => this.github.defaultBranchOf(pr));
  }

  /** The page of the list on GitHub, for the last slot key and for an empty list. */
  listUrl(list: ListKind): string {
    return this.github.listUrl(list);
  }

  tokenPageOf(face: TokenFace): string {
    return this.github.tokenPageOf(face);
  }

  ticketOf(pr: PullRequest): string | null {
    return leadOf(pr, this.ticketProjects).ticket;
  }

  /** The address of the Jira ticket of the pull request, or null without a ticket or a Jira site. */
  jiraUrlOf(pr: PullRequest): string | null {
    const ticket = this.ticketOf(pr);
    const host = this.account.jiraHost;
    return ticket === null || host === null ? null : browseUrlOf(host, ticket);
  }

  viewOf(pr: PullRequest): PrKeyView {
    const { ticket, title } = leadOf(pr, this.ticketProjects);
    return {
      label: ticket ?? `#${pr.number}`,
      isTicketResolved: this.isResolved(ticket),
      pipeline: pipelineOf(pr),
      finishedShare: finishedShareOf(pr),
      isPulsing: this.isPulsing(pr),
      review: reviewOf(pr),
      title,
      repo: pr.repository,
      repoColor: this.store.repoColor(pr.repository),
      problem: this.noticeOfSnapshot() ?? problemOf(pr),
    };
  }

  private isResolved(ticket: string | null): boolean {
    return ticket !== null && this.jiraStatuses.statusOf(ticket)?.isResolved === true;
  }

  private noticeOfSnapshot(): string | null {
    const { snapshot } = this;
    return snapshot.kind === "ready" ? noticeOf(snapshot.issue, snapshot.updatedMs, Date.now()) : null;
  }

  async start(): Promise<void> {
    streamDeck.system.onSystemDidWakeUp(() => {
      for (const host of this.hosts) host.wake();
    });
    await this.store.start();
  }

  // Keys that appear within APPEAR_SETTLE_MS share one redraw.
  keysChanged(): void {
    const isVisible = this.views.some((view) => view.hasVisibleKeys());
    const isReviewVisible = this.reviewViews.some((view) => view.hasVisibleKeys());
    for (const host of this.hosts) {
      host.setVisible(isVisible);
      host.setReviewVisible(isReviewVisible);
    }
    if (isVisible) this.account.activate();
    if (this.appearTimer !== null) return;
    this.appearTimer = setTimeout(() => {
      this.appearTimer = null;
      void warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    }, APPEAR_SETTLE_MS);
  }

  async redrawAll(): Promise<void> {
    for (const view of this.views) await warnOnFailure(view.redraw(), REDRAW_LABEL);
    this.frames.setActive(this.views.some((view) => view.isAnimating()));
  }

  // The project list of Jira, when it has one. Until then, the projects of the branch names.
  private get ticketProjects(): string[] {
    const { snapshot } = this;
    return this.account.jiraProjects ?? (snapshot.kind === "ready" ? branchProjects(snapshot.prs) : []);
  }

  // GitHub is the only host for now, so it gets the one token and the owner choices.
  private get github(): HostSource {
    return this.hosts[0];
  }

  private settingsChanged(): void {
    const { settings } = this.store;
    const token = githubTokenOf(settings);
    this.github.setToken(token);
    this.github.setSourceChoices(this.store.ownerChoices);
    this.account.configure({
      tokens: { github: token, bitbucket: null },
      jiraToken: jiraTokenOf(settings),
      typedHost: jiraSiteHost(settings.jiraSite),
      typedEmail: jiraEmailOf(settings),
    });
    void warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    this.sendAccount();
  }

  private accountChanged(): void {
    this.jiraStatuses.configure(this.account.jiraAccess);
    void warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    void warnOnFailure(this.refreshJiraStatuses(), JIRA_REFRESH_LABEL);
    this.sendAccount();
  }

  private snapshotChanged(): void {
    const { snapshot } = this;
    if (snapshot.kind === "ready") {
      const nowMs = Date.now();
      this.failureClock.update(snapshot.prs, nowMs);
      const review = this.reviewSnapshot;
      const reviewPrs = review.kind === "ready" ? review.prs : [];
      this.store.colorNewRepos([...snapshot.prs, ...reviewPrs].map((pr) => pr.repository));
      this.account.retryIfUnreachable(nowMs);
      this.account.refreshProjects(nowMs);
      void warnOnFailure(this.loadDefaultBranches(snapshot.prs), "Loading the default branches");
      void warnOnFailure(this.refreshJiraStatuses(), JIRA_REFRESH_LABEL);
    }
    void warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    this.sendAccount();
  }

  private sendAccount(): void {
    const view = this.accountView();
    const viewJson = JSON.stringify(view);
    if (viewJson === this.sentAccountJson) return;
    this.sentAccountJson = viewJson;
    void warnOnFailure(sendAccount(view), SEND_ACCOUNT_LABEL);
  }

  // The My PRs list holds every Deploy PR too. With the review requests, its tickets are all the tickets on the keys.
  private async refreshJiraStatuses(): Promise<void> {
    const { snapshot } = this;
    if (snapshot.kind !== "ready") return;
    const review = this.reviewSnapshot;
    const prs = review.kind === "ready" ? [...snapshot.prs, ...review.prs] : snapshot.prs;
    const tickets = [...new Set(prs.map((pr) => this.ticketOf(pr)).filter((ticket) => ticket !== null))];
    if (await this.jiraStatuses.refresh(tickets, Date.now())) await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    if (this.jiraStatuses.isRefused) this.account.jiraRefused();
    this.sendAccount();
  }

  private async loadDefaultBranches(prs: PullRequest[]): Promise<void> {
    const candidates = prs.filter((pr) => DEPLOYABLE_REVIEWS.includes(reviewOf(pr)));
    if (await this.github.loadDefaultBranches(candidates, Date.now())) {
      await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    }
  }
}
