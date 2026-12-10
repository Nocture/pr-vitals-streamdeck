import streamDeck from "@elgato/streamdeck";
import { fetchCloudId, fetchProjectKeys, JiraUnauthorizedError, testJiraCredentials } from "./jira/client";
import type { JiraAccess, JiraCredentials } from "./jira/types";
import { messageOf } from "./log";

// The product part is the IdentityChecker.

/** What the token of the product tells about the user. siteNames: the names to try for <name>.atlassian.net. */
export type Identity = { name: string; siteNames: string[]; emails: string[] };

export type TokenProblem = { kind: "refused"; message: string } | { kind: "unreachable" };

export interface IdentityChecker {
  check(token: string): Promise<Identity>;
  problemOf(error: unknown): TokenProblem;
}

export type TokenState =
  | { kind: "noToken" }
  | { kind: "checking" }
  | { kind: "connected"; name: string; email: string | null }
  | TokenProblem;

// isTyped: the user typed the site. Otherwise the plugin found it from a site name of the identity.
export type JiraState =
  | { kind: "waiting"; isTyped: boolean }
  | { kind: "noSite"; isTyped: boolean }
  | { kind: "site"; host: string; isTyped: boolean }
  | { kind: "connected"; host: string; isTyped: boolean }
  // expired: Jira refused the token on a later call, after the check had accepted it.
  | { kind: "refused"; host: string; isTyped: boolean; reason: "token" | "noEmail" | "expired" }
  | { kind: "unreachable"; host: string | null; isTyped: boolean };

// typedHost and typedEmail: what the user typed because the plugin could not find it.
export type AccountInput = { token: string | null; jiraToken: string | null; typedHost: string | null; typedEmail: string | null };

const SITE_SUFFIX = ".atlassian.net";
const SITE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_GUESSED_SITES = 10;
export const PROJECTS_REFRESH_MS = 3_600_000;
export const PROJECTS_RETRY_MS = 300_000;
// The settings page saves while the user types, so a typed site or email is checked after the typing stops.
export const TYPING_SETTLE_MS = 1_000;
const RETRY_FIRST_WAIT_MS = 60_000;
const RETRY_MAX_WAIT_MS = 1_800_000;

/** The sites to try for a Jira site that nobody typed: <name>.atlassian.net for each site name. */
function guessedHosts(siteNames: string[]): string[] {
  const names = siteNames.map((name) => name.toLowerCase()).filter((name) => SITE_NAME_PATTERN.test(name));
  return [...new Set(names)].slice(0, MAX_GUESSED_SITES).map((name) => name + SITE_SUFFIX);
}

/**
 * Checks the tokens and finds what the user would otherwise type: the name, the email, the Jira site and the Jira projects.
 * The token of the product gives the name, the site names and the emails. The Jira site is the typed one, or else the
 * first guessed site where the Jira token works. Without a Jira token, it is the first guessed site that exists.
 * Nothing is checked before activate, so that the plugin calls nobody while none of its keys needs data.
 * A check that could not reach the product or Jira runs again on retryIfUnreachable, less often after each failure.
 */
export class Account {
  private input: AccountInput = { token: null, jiraToken: null, typedHost: null, typedEmail: null };
  private isConfigured = false;
  private isActive = false;
  private generation = 0;
  private identity: { token: string; identity: Identity } | null = null;
  private tokenState: TokenState = { kind: "checking" };
  private jiraState: JiraState = { kind: "waiting", isTyped: false };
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
    private readonly checker: IdentityChecker,
    private readonly onChange: () => void,
  ) {}

  get token(): TokenState {
    return this.tokenState;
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
    const hasSameTokens = current.token === input.token && current.jiraToken === input.jiraToken;
    const isSame = hasSameTokens && current.typedHost === input.typedHost && current.typedEmail === input.typedEmail;
    if (this.isConfigured && isSame) return;
    const isTyping = this.isConfigured && hasSameTokens;
    this.isConfigured = true;
    this.input = input;
    this.resetRetryWait();
    if (!this.isActive) return;
    if (isTyping) this.checkAfterTyping();
    else void this.check();
  }

  activate(): void {
    if (this.isActive) return;
    this.isActive = true;
    if (this.isConfigured) void this.check();
  }

  // The wait before the next retry doubles after each retry, up to RETRY_MAX_WAIT_MS.
  retryIfUnreachable(nowMs: number): void {
    const isUnreachable = this.tokenState.kind === "unreachable" || this.jiraState.kind === "unreachable";
    if (!isUnreachable || (this.retryAtMs !== null && nowMs < this.retryAtMs)) return;
    this.retryAtMs = nowMs + this.retryWaitMs;
    this.retryWaitMs = Math.min(2 * this.retryWaitMs, RETRY_MAX_WAIT_MS);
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

  private async check(): Promise<void> {
    this.stopTypingWait();
    const generation = ++this.generation;
    const input = this.input;
    this.setJira({ kind: "waiting", isTyped: input.typedHost !== null }, null);
    const identity = await this.checkToken(input.token);
    if (generation !== this.generation || identity === null) return;
    const { state, access } = await findJira(input, identity, (host) => this.cloudIdOf(host));
    if (generation !== this.generation) return;
    this.setJira(state, access);
    if (state.kind !== "unreachable") this.resetRetryWait();
    if (access !== null) await this.loadProjects(access, Date.now());
  }

  private checkAfterTyping(): void {
    this.stopTypingWait();
    this.typingTimer = setTimeout(() => void this.check(), TYPING_SETTLE_MS);
  }

  private stopTypingWait(): void {
    if (this.typingTimer !== null) clearTimeout(this.typingTimer);
    this.typingTimer = null;
  }

  private resetRetryWait(): void {
    this.retryWaitMs = RETRY_FIRST_WAIT_MS;
    this.retryAtMs = null;
  }

  // Returns the identity, or null when the token is missing or does not work. A known token is not asked again.
  private async checkToken(token: string | null): Promise<Identity | null> {
    if (token === null) {
      this.setToken({ kind: "noToken" });
      return null;
    }
    if (this.identity?.token !== token) {
      this.setToken({ kind: "checking" });
      try {
        this.identity = { token, identity: await this.checker.check(token) };
      } catch (error) {
        if (token === this.input.token) this.setToken(this.problemOf(error));
        return null;
      }
    }
    const { identity } = this.identity;
    if (token === this.input.token) this.setToken({ kind: "connected", name: identity.name, email: identity.emails[0] ?? null });
    return identity;
  }

  private problemOf(error: unknown): TokenProblem {
    const problem = this.checker.problemOf(error);
    if (problem.kind === "unreachable") streamDeck.logger.warn(`Token check failed: ${messageOf(error)}`);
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

  private setToken(state: TokenState): void {
    this.tokenState = state;
    this.notify();
  }

  private setJira(state: JiraState, access: JiraAccess | null): void {
    this.jiraState = state;
    if (access !== this.currentAccess) {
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

async function findJira(
  input: AccountInput,
  identity: Identity,
  cloudIdOf: (host: string) => Promise<string | null>,
): Promise<{ state: JiraState; access: JiraAccess | null }> {
  const isTyped = input.typedHost !== null;
  const hosts = input.typedHost !== null ? [input.typedHost] : guessedHosts(identity.siteNames);
  const emails = input.typedEmail !== null ? [input.typedEmail] : identity.emails;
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

// Jira takes the email of the Atlassian account with the token. The identity names its most likely email first.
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
