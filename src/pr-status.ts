import streamDeck from "@elgato/streamdeck";
import { Account } from "./account";
import type { PrKeyView } from "./face/pr-face";
import { FrameTimer } from "./frame-timer";
import { BitbucketHost } from "./hosts/bitbucket-host";
import { GitHubHost } from "./hosts/github-host";
import type { HostSource, TokenFace } from "./hosts/host-source";
import { HOST_NAMES, HOSTS, type Host, type PullRequest } from "./prs/pull-request";
import { browseUrlOf } from "./jira/client";
import { JiraStatuses } from "./jira/statuses";
import { REDRAW_LABEL, warnOnFailure } from "./log";
import { TOKENS_DOC_URL } from "./product";
import type { ListKind } from "./profiles";
import { branchProjects, finishedShareOf, leadOf, pipelineOf, problemOf, reviewOf, sortMyPrs } from "./prs/derive";
import { DEPLOYABLE_REVIEWS, deployList, orderDeploy } from "./prs/deploy";
import { FailureClock } from "./prs/failure-clock";
import { type AccountChoice, hostListOf, type ListState, mergeLists } from "./prs/list-state";
import { noticeOf } from "./prs/notices";
import { type AccountView, hasSourceChoice, type HostAccountView, type PropertyInspectorHost, sendAccount } from "./property-inspector";
import { bitbucketTokenOf, githubTokenOf, type GlobalSettings, jiraEmailOf, jiraSiteHost, jiraTokenOf, type KeyAccount } from "./settings";
import { SettingsStore } from "./settings-store";

/** A set of keys that shows the pull requests, for example the keys of one action. */
export interface StatusView {
  // The resolved choices of its visible keys that need data. Empty: no such key, so the view needs no host.
  shownChoices(): AccountChoice[];
  isAnimating(): boolean;
  redraw(): Promise<void>;
}

export const APPEAR_SETTLE_MS = 50;
const JIRA_REFRESH_LABEL = "Refreshing the Jira statuses";
const SEND_ACCOUNT_LABEL = "Sending the account to the settings page";

/**
 * The state that all keys share: the settings, the account, the pull requests of both hosts, the Jira statuses,
 * the repo colours and the animation frame. listState gives a key the list of its account choice.
 */
export class PrStatus implements PropertyInspectorHost {
  private readonly views: StatusView[] = [];
  private readonly reviewViews: StatusView[] = [];
  // A clock moves only while its host is ready, so a host with a token problem keeps its failures.
  private readonly failureClocks: Record<Host, FailureClock> = { github: new FailureClock(), bitbucket: new FailureClock() };
  // The last ready My PRs of each host. A host keeps them while it has a token problem. See keepMyPrs.
  private readonly lastMyPrs = new Map<Host, PullRequest[]>();
  private readonly frames = new FrameTimer(() => void warnOnFailure(this.redrawAll(), REDRAW_LABEL));
  private readonly jiraStatuses = new JiraStatuses();
  private readonly sources: Record<Host, HostSource> = {
    github: new GitHubHost(() => this.snapshotChanged()),
    bitbucket: new BitbucketHost(() => this.snapshotChanged()),
  };
  private readonly hosts: HostSource[] = HOSTS.map((host) => this.sources[host]);
  private readonly account = new Account(
    { github: this.sources.github.identity, bitbucket: this.sources.bitbucket.identity },
    () => this.accountChanged(),
  );
  private readonly store = new SettingsStore(() => this.settingsChanged());
  // The set-up hosts that a visible key shows. See updateHostVisibility.
  private shownHosts: Host[] = [];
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

  get frame(): number {
    return this.frames.frame;
  }

  /** The hosts that a key of the choice counts. "all" counts each set-up host. */
  hostsOf(choice: AccountChoice): Host[] {
    return choice === "all" ? this.setUpHosts() : [choice];
  }

  /** The choice of a key. A follow key takes the choice of the summary key that last opened its list on the deck. */
  accountFor(account: KeyAccount, deviceId: string, list: ListKind): AccountChoice {
    return account === "follow" ? this.store.openedAccount(deviceId, list) : account;
  }

  /** Saves the choice of a pressed summary key for the follow keys of its list on the deck. */
  rememberOpened(deviceId: string, list: ListKind, choice: AccountChoice): void {
    this.store.setOpenedAccount(deviceId, list, choice);
    // The follow keys now show another choice, so they count as changed keys.
    this.keysChanged();
  }

  /** The list of a key: one entry per host of its choice, merged. */
  listState(list: ListKind, choice: AccountChoice): ListState {
    const entries = this.hostsOf(choice).map((host) => {
      const source = this.sources[host];
      const deployOf = (prs: PullRequest[]) => deployList(prs, (pr) => source.defaultBranchOf(pr));
      return { host, list: hostListOf(source.snapshot, source.reviewSnapshot, list, deployOf) };
    });
    return mergeLists(entries, list === "deploy" ? orderDeploy : sortMyPrs);
  }

  /**
   * The hosts with a token, in HOSTS order. A host counts until its snapshot says that it has no token, so that before
   * the settings load a key waits and does not ask for a token.
   */
  setUpHosts(): Host[] {
    return this.hosts.filter(({ snapshot }) => snapshot.kind !== "noToken").map(({ host }) => host);
  }

  /** Both accounts are set up. See setUpHosts. */
  hasBothAccounts(): boolean {
    return this.setUpHosts().length === HOSTS.length;
  }

  // A mixed key shows the pull requests of both hosts.
  private isMixed(choice: AccountChoice): boolean {
    return choice === "all" && this.hasBothAccounts();
  }

  /**
   * The name that the face of a key gives a host: on a mixed key (all accounts, both set up), or for a host that is
   * not set up. A key of one set-up host looks as in the plugin of that host, so it names no host.
   */
  hostNameOf(host: Host | null, choice: AccountChoice): string | null {
    if (host === null) return null;
    return this.isMixed(choice) || !this.setUpHosts().includes(host) ? HOST_NAMES[host] : null;
  }

  /** The one host that the choice counts, or null when it counts two hosts or none. */
  capFor(choice: AccountChoice): Host | null {
    if (choice !== "all") return choice;
    const hosts = this.setUpHosts();
    return hosts.length === 1 ? hosts[0] : null;
  }

  /** The page of the list on each set-up host of the choice, for the last slot key and for an empty list. */
  listUrls(list: ListKind, choice: AccountChoice): string[] {
    return this.setUpHostsOf([choice]).map((host) => this.sources[host].listUrl(list));
  }

  // The set-up hosts that at least one of the choices counts.
  private setUpHostsOf(choices: AccountChoice[]): Host[] {
    return this.setUpHosts().filter((host) => choices.some((choice) => choice === "all" || choice === host));
  }

  /** The page that a token face opens. A face of no host opens the token steps of both hosts. */
  tokenPageOf(host: Host | null, face: TokenFace): string {
    return host === null ? TOKENS_DOC_URL : this.sources[host].tokenPageOf(face);
  }

  isPulsing(pr: PullRequest): boolean {
    return this.failureClocks[pr.host].isPulsing(pr, Date.now());
  }

  activateAccount(): void {
    this.account.activate();
  }

  accountView(): AccountView {
    const hosts = this.hosts.map((source) => this.hostAccountView(source));
    return {
      hosts,
      hasSourceChoice: hasSourceChoice(hosts),
      jira: this.account.jira,
      jiraProjectCount: this.account.jiraProjects?.length ?? null,
      jiraUpdatedMs: this.jiraStatuses.updatedMs,
    };
  }

  private hostAccountView(source: HostSource): HostAccountView {
    const { host, snapshot } = source;
    return {
      host,
      name: HOST_NAMES[host],
      // The PR search can find a refused token after its check passed, for example when it expires or lacks SSO.
      token: snapshot.kind === "tokenProblem" ? source.identity.problemOf(snapshot.error) : this.account.tokenOf(host),
      sources: source.sourceOptions(),
      updatedMs: snapshot.kind === "ready" ? snapshot.updatedMs : null,
      pollIntervalMs: source.pollIntervalMs,
    };
  }

  async setRepoColor(repo: string, color: string): Promise<void> {
    if (this.store.setRepoColor(repo, color)) await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
  }

  async setSourceShown(host: Host, id: string, isShown: boolean): Promise<void> {
    const source = this.sources[host];
    const isKnownSource = source.sourceOptions().some((option) => option.id === id);
    if (!isKnownSource) return;
    const isSaved = host === "github" ? this.store.setOwnerShown(id, isShown) : this.store.setWorkspaceShown(id, isShown);
    if (isSaved) source.setSourceChoices(this.sourceChoicesOf(host));
  }

  // GitHub calls a source an owner, and Bitbucket calls it a workspace.
  private sourceChoicesOf(host: Host): Record<string, boolean> {
    return host === "github" ? this.store.ownerChoices : this.store.workspaceChoices;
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

  /** The face of a pull request on a key of the choice. Only a mixed key has the chip of the host. */
  viewOf(pr: PullRequest, choice: AccountChoice): PrKeyView {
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
      problem: this.noticeOfSnapshot(pr.host) ?? problemOf(pr),
      hostChip: this.isMixed(choice) ? pr.host : null,
    };
  }

  private isResolved(ticket: string | null): boolean {
    return ticket !== null && this.jiraStatuses.statusOf(ticket)?.isResolved === true;
  }

  // The old-data notice of the host, without the host name.
  private noticeOfSnapshot(host: Host): string | null {
    const { snapshot } = this.sources[host];
    return snapshot.kind === "ready" ? noticeOf(snapshot.issue, snapshot.updatedMs, Date.now()) : null;
  }

  async start(): Promise<void> {
    streamDeck.system.onSystemDidWakeUp(() => {
      for (const source of this.hosts) source.wake();
    });
    await this.store.start();
  }

  // Keys that appear within APPEAR_SETTLE_MS share one redraw.
  keysChanged(): void {
    this.updateHostVisibility();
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

  // A host polls while a visible key shows it, and searches its review requests while a Review key or slot shows it.
  // The token check is the exception: the first key that shows data checks the token of each set-up account.
  private updateHostVisibility(): void {
    const shownChoices = this.views.flatMap((view) => view.shownChoices());
    this.shownHosts = this.setUpHostsOf(shownChoices);
    const reviewHosts = this.setUpHostsOf(this.reviewViews.flatMap((view) => view.shownChoices()));
    for (const source of this.hosts) {
      source.setVisible(this.shownHosts.includes(source.host));
      source.setReviewVisible(reviewHosts.includes(source.host));
    }
    if (shownChoices.length > 0) this.account.activate();
  }

  // The project list of Jira, when it has one. Until then, the projects of the branch names.
  private get ticketProjects(): string[] {
    return this.account.jiraProjects ?? branchProjects(this.myPrs());
  }

  private readyHosts(): HostSource[] {
    return this.hosts.filter(({ snapshot }) => snapshot.kind === "ready");
  }

  // A snapshot waits only for the first answer to a new token. Without a token or with a new one, a host has no list.
  private keepMyPrs(): void {
    for (const { host, snapshot } of this.hosts) {
      if (snapshot.kind === "ready") this.lastMyPrs.set(host, snapshot.prs);
      else if (snapshot.kind !== "tokenProblem") this.lastMyPrs.delete(host);
    }
  }

  private myPrs(): PullRequest[] {
    return HOSTS.flatMap((host) => this.lastMyPrs.get(host) ?? []);
  }

  // With the review requests: every pull request that a key can show. A host resets its review list with its token.
  private shownPrs(): PullRequest[] {
    return this.hosts.flatMap(({ host, reviewSnapshot }) => {
      const reviewPrs = reviewSnapshot.kind === "ready" ? reviewSnapshot.prs : [];
      return [...(this.lastMyPrs.get(host) ?? []), ...reviewPrs];
    });
  }

  private settingsChanged(): void {
    const { settings } = this.store;
    const tokens: Record<Host, string | null> = { github: githubTokenOf(settings), bitbucket: bitbucketTokenOf(settings) };
    for (const source of this.hosts) {
      source.setToken(tokens[source.host]);
      source.setSourceChoices(this.sourceChoicesOf(source.host));
    }
    this.account.configure({
      tokens,
      jiraToken: jiraTokenOf(settings),
      typedHost: jiraSiteHost(settings.jiraSite),
      typedEmail: jiraEmailOf(settings),
    });
    // A token that is added or removed changes the set-up hosts.
    this.updateHostVisibility();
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
    this.keepMyPrs();
    const readyHosts = this.readyHosts();
    if (readyHosts.length > 0) {
      const nowMs = Date.now();
      for (const { host, snapshot } of this.hosts) {
        if (snapshot.kind === "ready") this.failureClocks[host].update(snapshot.prs, nowMs);
      }
      this.store.colorNewRepos(this.shownPrs().map((pr) => pr.repository));
      this.account.retryIfUnreachable(nowMs);
      this.account.refreshProjects(nowMs);
      // A host that no visible key shows keeps its old ready snapshot, and gets no call.
      const shownReadyHosts = readyHosts.filter(({ host }) => this.shownHosts.includes(host));
      for (const source of shownReadyHosts) void warnOnFailure(this.loadDefaultBranches(source), "Loading the default branches");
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

  // The My PRs lists hold every Deploy PR too. With the review requests, their tickets are all the tickets on the keys.
  private async refreshJiraStatuses(): Promise<void> {
    if (this.readyHosts().length === 0) return;
    const tickets = [...new Set(this.shownPrs().map((pr) => this.ticketOf(pr)).filter((ticket) => ticket !== null))];
    if (await this.jiraStatuses.refresh(tickets, Date.now())) await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    if (this.jiraStatuses.isRefused) this.account.jiraRefused();
    this.sendAccount();
  }

  private async loadDefaultBranches(source: HostSource): Promise<void> {
    const { snapshot } = source;
    if (snapshot.kind !== "ready") return;
    const candidates = snapshot.prs.filter((pr) => DEPLOYABLE_REVIEWS.includes(reviewOf(pr)));
    if (await source.loadDefaultBranches(candidates, Date.now())) {
      await warnOnFailure(this.redrawAll(), REDRAW_LABEL);
    }
  }
}
