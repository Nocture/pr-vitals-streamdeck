import streamDeck from "@elgato/streamdeck";
import { fetchCloudId, fetchProjectKeys, JiraUnauthorizedError, testJiraCredentials } from "./jira/client";
import { isSameAccess } from "./jira/statuses";
import type { JiraAccess, JiraCredentials } from "./jira/types";
import { messageOf } from "./log";
import { type Host, HOST_NAMES, HOSTS } from "./prs/pull-request";

/** What the token of a host tells about the user. siteNames: the names to try for <name>.atlassian.net. */
export type Identity = { name: string; siteNames: string[]; emails: string[] };

export type TokenProblem = { kind: "refused"; message: string } | { kind: "unreachable" };

// Each host has its own IdentityChecker.
export interface IdentityChecker {
  check(token: string): Promise<Identity>;
  problemOf(error: unknown): TokenProblem;
}

export type TokenState =
  | { kind: "noToken" }
  | { kind: "checking" }
  | { kind: "connected"; name: string; email: string | null }
  | TokenProblem;

// isTyped: the user typed the site. Otherwise the plugin found it from a site name of an identity.
export type JiraState =
  | { kind: "waiting"; isTyped: boolean }
  | { kind: "noSite"; isTyped: boolean }
  | { kind: "site"; host: string; isTyped: boolean }
  | { kind: "connected"; host: string; isTyped: boolean }
  // expired: Jira refused the token on a later call, after the check had accepted it.
  | { kind: "refused"; host: string; isTyped: boolean; reason: "token" | "noEmail" | "expired" }
  | { kind: "unreachable"; host: string | null; isTyped: boolean };

// What a host answered to a token check.
type TokenAnswer = { kind: "identity"; identity: Identity } | TokenProblem;

// typedHost and typedEmail: what the user typed because the plugin could not find it.
export type AccountInput = {
  tokens: Record<Host, string | null>;
  jiraToken: string | null;
  typedHost: string | null;
  typedEmail: string | null;
};

const SITE_SUFFIX = ".atlassian.net";
const SITE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_GUESSED_SITES = 10;
export const PROJECTS_REFRESH_MS = 3_600_000;
export const PROJECTS_RETRY_MS = 300_000;
// The settings page saves while the user types, so a typed site or email is checked after the typing stops.
export const TYPING_SETTLE_MS = 1_000;
const RETRY_FIRST_WAIT_MS = 60_000;
const RETRY_MAX_WAIT_MS = 1_800_000;
// Bitbucket and Jira share the Atlassian account, so the Jira search tries what Bitbucket gives first.
const JIRA_SEARCH_ORDER: readonly Host[] = ["bitbucket", "github"];

/** The sites to try for a Jira site that nobody typed: <name>.atlassian.net for each site name. */
function guessedHosts(identities: Identity[]): string[] {
  const siteNames = identities.flatMap((identity) => identity.siteNames);
  const names = siteNames.map((name) => name.toLowerCase()).filter((name) => SITE_NAME_PATTERN.test(name));
  return [...new Set(names)].slice(0, MAX_GUESSED_SITES).map((name) => name + SITE_SUFFIX);
}

function guessedEmails(identities: Identity[]): string[] {
  return [...new Set(identities.flatMap((identity) => identity.emails))];
}

/**
 * Checks the tokens and finds what the user would otherwise type: the name, the email, the Jira site and the Jira projects.
 * The token of each host gives a name, site names and emails. The Jira site is the typed one, or else the
 * first guessed site where the Jira token works. Without a Jira token, it is the first guessed site that exists.
 * Nothing is checked before activate, so that the plugin calls nobody while none of its keys needs data.
 * A check that could not reach a host or Jira runs again on retryIfUnreachable, less often after each failure.
 */
export class Account {
  private input: AccountInput = { tokens: { github: null, bitbucket: null }, jiraToken: null, typedHost: null, typedEmail: null };
  private isConfigured = false;
  private isActive = false;
  private generation = 0;
  private readonly answers = new Map<Host, { token: string; answer: Promise<TokenAnswer> }>();
  private readonly tokenStates: Record<Host, TokenState> = { github: { kind: "checking" }, bitbucket: { kind: "checking" } };
  private jiraState: JiraState = { kind: "waiting", isTyped: false };
  // The identities that the last Jira search used. A kept answer gives the same object, so a new object is a new answer.
  private searchedIdentities: Identity[] | null = null;
  private currentAccess: JiraAccess | null = null;
  private projects: string[] | null = null;
  private projectsCheckedMs: number | null = null;
  private isLoadingProjects = false;
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private retryWaitMs = RETRY_FIRST_WAIT_MS;
  private retryAtMs: number | null = null;
  // A found Jira site keeps its cloud id, so a new check asks tenant_info only about the other hosts.
  private readonly cloudIds = new Map<string, string>();

  // onChange runs after each change of a state, of the Jira access or of the projects.
  constructor(
    private readonly checkers: Record<Host, IdentityChecker>,
    private readonly onChange: () => void,
  ) {}

  tokenOf(host: Host): TokenState {
    return this.tokenStates[host];
  }

  get jira(): JiraState {
    return this.jiraState;
  }

  get jiraAccess(): JiraAccess | null {
    return this.currentAccess;
  }

  /** The keys of the Jira projects that the user can browse, or null until Jira gives them. */
  get jiraProjects(): string[] | null {
    return this.projects;
  }

  /** The site that a ticket opens on. A typed site counts even before or after a failed check, as a browser needs no cloud id. */
  get jiraHost(): string | null {
    if (this.input.typedHost !== null) return this.input.typedHost;
    const state = this.jiraState;
    return state.kind === "waiting" || state.kind === "noSite" ? null : state.host;
  }

  configure(input: AccountInput): void {
    const current = this.input;
    const hasSameHostTokens = HOSTS.every((host) => current.tokens[host] === input.tokens[host]);
    const hasSameTokens = hasSameHostTokens && current.jiraToken === input.jiraToken;
    const isSame = hasSameTokens && current.typedHost === input.typedHost && current.typedEmail === input.typedEmail;
    if (this.isConfigured && isSame) return;
    const isTyping = this.isConfigured && hasSameTokens;
    this.isConfigured = true;
    this.input = input;
    this.resetRetryWait();
    this.forgetMissingTokens();
    if (!this.isActive) return;
    if (isTyping) this.checkAfterTyping();
    else this.checkChangedInput();
  }

  activate(): void {
    if (this.isActive) return;
    this.isActive = true;
    if (this.isConfigured) this.checkChangedInput();
  }

  // The wait before the next retry doubles after each retry, up to RETRY_MAX_WAIT_MS.
  retryIfUnreachable(nowMs: number): void {
    if (!this.isUnreachable || (this.retryAtMs !== null && nowMs < this.retryAtMs)) return;
    this.retryAtMs = nowMs + this.retryWaitMs;
    this.retryWaitMs = Math.min(2 * this.retryWaitMs, RETRY_MAX_WAIT_MS);
    // The token state of a host is the answer for its current token.
    for (const host of HOSTS) if (this.tokenStates[host].kind === "unreachable") this.answers.delete(host);
    void this.check();
  }

  /** Jira refused the access on a later call, for example because the token expired. Jira gets no call until the next check. */
  jiraRefused(): void {
    const state = this.jiraState;
    if (state.kind !== "connected") return;
    this.setJira({ kind: "refused", host: state.host, isTyped: state.isTyped, reason: "expired" }, null);
  }

  // Loads the projects when they are old, or when the last load failed a while ago.
  refreshProjects(nowMs: number): void {
    const access = this.currentAccess;
    if (access === null || this.isLoadingProjects) return;
    const waitMs = this.projects === null ? PROJECTS_RETRY_MS : PROJECTS_REFRESH_MS;
    if (this.projectsCheckedMs !== null && nowMs - this.projectsCheckedMs < waitMs) return;
    void this.loadProjects(access, nowMs);
  }

  // The found Jira site and access belong to the old input, so they go before the check starts.
  private checkChangedInput(): void {
    this.stopTypingWait();
    this.searchedIdentities = null;
    this.setJira({ kind: "waiting", isTyped: this.input.typedHost !== null }, null);
    void this.check();
  }

  // Asks each token that has no answer. The Jira search runs again only when a host gave a new identity or Jira was
  // unreachable. A retry keeps the found Jira site, access and projects until the search has a new answer.
  private async check(): Promise<void> {
    const generation = ++this.generation;
    const input = this.input;
    const identities = await this.checkTokens(input.tokens);
    if (generation !== this.generation || identities.length === 0) return;
    if (this.jiraState.kind === "unreachable" || !isSameList(identities, this.searchedIdentities)) {
      const { state, access } = await findJira(input, identities, (host) => this.cloudIdOf(host));
      if (generation !== this.generation) return;
      this.searchedIdentities = identities;
      this.setJira(state, access);
    }
    if (!this.isUnreachable) this.resetRetryWait();
    const access = this.currentAccess;
    if (access !== null && this.projectsCheckedMs === null) await this.loadProjects(access, Date.now());
  }

  private checkAfterTyping(): void {
    this.stopTypingWait();
    this.typingTimer = setTimeout(() => this.checkChangedInput(), TYPING_SETTLE_MS);
  }

  private stopTypingWait(): void {
    if (this.typingTimer !== null) clearTimeout(this.typingTimer);
    this.typingTimer = null;
  }

  private resetRetryWait(): void {
    this.retryWaitMs = RETRY_FIRST_WAIT_MS;
    this.retryAtMs = null;
  }

  private get isUnreachable(): boolean {
    return HOSTS.some((host) => this.tokenStates[host].kind === "unreachable") || this.jiraState.kind === "unreachable";
  }

  // Checks the tokens of all hosts at once. Returns the identities of the hosts whose token works, in JIRA_SEARCH_ORDER.
  private async checkTokens(tokens: Record<Host, string | null>): Promise<Identity[]> {
    const identities = new Map<Host, Identity | null>();
    await Promise.all(HOSTS.map(async (host) => identities.set(host, await this.checkToken(host, tokens[host]))));
    return JIRA_SEARCH_ORDER.flatMap((host) => identities.get(host) ?? []);
  }

  // A missing token needs no check, so its state is known before any check notifies. A cleared token loses its answer,
  // so it is asked again when it comes back.
  private forgetMissingTokens(): void {
    for (const host of HOSTS) {
      if (this.input.tokens[host] !== null) continue;
      this.answers.delete(host);
      if (this.tokenStates[host].kind !== "noToken") this.setToken(host, { kind: "noToken" });
    }
  }

  // Returns the identity, or null when the token is missing or does not work. A host is asked once per token.
  // Only a retry asks again, about a token that could not be reached.
  private async checkToken(host: Host, token: string | null): Promise<Identity | null> {
    if (token === null) return null;
    let asked = this.answers.get(host);
    if (asked?.token !== token) {
      this.setToken(host, { kind: "checking" });
      asked = { token, answer: this.ask(host, token) };
      this.answers.set(host, asked);
    }
    const answer = await asked.answer;
    if (token === this.input.tokens[host]) this.setToken(host, tokenStateOf(answer));
    return answer.kind === "identity" ? answer.identity : null;
  }

  private async ask(host: Host, token: string): Promise<TokenAnswer> {
    try {
      return { kind: "identity", identity: await this.checkers[host].check(token) };
    } catch (error) {
      return this.problemOf(host, error);
    }
  }

  private problemOf(host: Host, error: unknown): TokenProblem {
    const problem = this.checkers[host].problemOf(error);
    if (problem.kind === "unreachable") streamDeck.logger.warn(`${HOST_NAMES[host]} token check failed: ${messageOf(error)}`);
    return problem;
  }

  private async cloudIdOf(host: string): Promise<string | null> {
    const knownCloudId = this.cloudIds.get(host);
    if (knownCloudId !== undefined) return knownCloudId;
    const cloudId = await fetchCloudId(host);
    if (cloudId !== null) this.cloudIds.set(host, cloudId);
    return cloudId;
  }

  private async loadProjects(access: JiraAccess, nowMs: number): Promise<void> {
    this.isLoadingProjects = true;
    this.projectsCheckedMs = nowMs;
    try {
      const projects = await fetchProjectKeys(access.credentials, access.cloudId);
      if (access !== this.currentAccess) return;
      this.projects = projects;
      this.notify();
    } catch (error) {
      if (access !== this.currentAccess) return;
      streamDeck.logger.warn(`Jira project list failed: ${messageOf(error)}`);
      if (error instanceof JiraUnauthorizedError) this.jiraRefused();
    } finally {
      this.isLoadingProjects = false;
    }
  }

  private setToken(host: Host, state: TokenState): void {
    this.tokenStates[host] = state;
    this.notify();
  }

  private setJira(state: JiraState, access: JiraAccess | null): void {
    this.jiraState = state;
    if (!isSameAccess(access, this.currentAccess)) {
      this.currentAccess = access;
      this.projects = null;
      this.projectsCheckedMs = null;
    }
    this.notify();
  }

  private notify(): void {
    try {
      this.onChange();
    } catch (error) {
      streamDeck.logger.warn(`Account change failed: ${messageOf(error)}`);
    }
  }
}

function isSameList<T>(first: T[], second: T[] | null): boolean {
  return second !== null && first.length === second.length && first.every((item, index) => item === second[index]);
}

function tokenStateOf(answer: TokenAnswer): TokenState {
  if (answer.kind !== "identity") return answer;
  const { name, emails } = answer.identity;
  return { kind: "connected", name, email: emails[0] ?? null };
}

// identities: in the order in which the Jira search tries their site names and emails.
async function findJira(
  input: AccountInput,
  identities: Identity[],
  cloudIdOf: (host: string) => Promise<string | null>,
): Promise<{ state: JiraState; access: JiraAccess | null }> {
  const isTyped = input.typedHost !== null;
  const hosts = input.typedHost !== null ? [input.typedHost] : guessedHosts(identities);
  const emails = input.typedEmail !== null ? [input.typedEmail] : guessedEmails(identities);
  let refusedHost: string | null = null;
  try {
    for (const host of hosts) {
      const cloudId = await cloudIdOf(host);
      if (cloudId === null) continue;
      if (input.jiraToken === null) return { state: { kind: "site", host, isTyped }, access: null };
      refusedHost ??= host;
      const credentials = await acceptedCredentials(cloudId, input.jiraToken, emails);
      if (credentials !== null) {
        return { state: { kind: "connected", host, isTyped }, access: { cloudId, credentials } };
      }
    }
  } catch (error) {
    streamDeck.logger.warn(`Jira site check failed: ${messageOf(error)}`);
    return { state: { kind: "unreachable", host: refusedHost ?? input.typedHost, isTyped }, access: null };
  }
  if (refusedHost === null) return { state: { kind: "noSite", isTyped }, access: null };
  return { state: { kind: "refused", host: refusedHost, isTyped, reason: emails.length === 0 ? "noEmail" : "token" }, access: null };
}

// Jira takes the email of the Atlassian account with the token. Each identity names its most likely email first.
async function acceptedCredentials(cloudId: string, token: string, emails: string[]): Promise<JiraCredentials | null> {
  for (const email of emails) {
    try {
      await testJiraCredentials({ email, token }, cloudId);
      return { email, token };
    } catch (error) {
      if (!(error instanceof JiraUnauthorizedError)) throw error;
    }
  }
  return null;
}
