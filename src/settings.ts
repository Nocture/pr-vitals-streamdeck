import streamDeck from "@elgato/streamdeck";
import { LIST_KINDS, type ListKind } from "./profiles";
import type { AccountChoice } from "./prs/list-state";
import { HOSTS } from "./prs/pull-request";

// The account of a key is its only setting. Everything else is global; see GlobalSettings.
export type KeySettings = { account?: string };
export type KeyAccount = AccountChoice | "follow";
export type OpenedAccounts = Record<string, Partial<Record<ListKind, AccountChoice>>>; // by device id

// The user types jiraSite and jiraEmail only when the plugin cannot find them. See Account.
export type GlobalSettings = {
  githubToken?: string;
  bitbucketToken?: string;
  jiraSite?: string;
  jiraEmail?: string;
  jiraToken?: string;
  repoColors?: Record<string, string>;
  ownerChoices?: Record<string, boolean>;
  workspaceChoices?: Record<string, boolean>;
  openedAccounts?: OpenedAccounts;
  mineStyle?: string;
  deployStyle?: string;
  reviewStyle?: string;
};

export const REPO_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

const DEFAULT_SCHEME = "https://";
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
const WEB_PROTOCOLS = ["http:", "https:"];
// A GitHub, Bitbucket or Jira token holds none of these. Node's fetch puts a header value with a control character,
// so the whole token, in its error message.
const WHITESPACE_AND_CONTROL_CHARACTERS = /[\s\p{Cc}]/gu;

export function loadGlobalSettings(): Promise<GlobalSettings> {
  return streamDeck.settings.getGlobalSettings<GlobalSettings>();
}

export function saveGlobalSettings(settings: GlobalSettings): Promise<void> {
  return streamDeck.settings.setGlobalSettings<GlobalSettings>(settings);
}

export function validRepoColors(value: unknown): Record<string, string> {
  // Without a prototype, a repo named "constructor" or "__proto__" is an ordinary key.
  const colors: Record<string, string> = Object.create(null);
  if (typeof value !== "object" || value === null) return colors;
  for (const [repo, color] of Object.entries(value)) {
    if (typeof color === "string" && REPO_COLOR_PATTERN.test(color)) colors[repo] = color.toLowerCase();
  }
  return colors;
}

const ACCOUNT_CHOICES: readonly string[] = ["all", ...HOSTS];
const FOLLOW_ACCOUNT = "follow";

function isAccountChoice(value: unknown): value is AccountChoice {
  return typeof value === "string" && ACCOUNT_CHOICES.includes(value);
}

// A missing or unknown account means all accounts.
export function keyAccountOf(settings: KeySettings | undefined): KeyAccount {
  const account = settings?.account;
  return account === FOLLOW_ACCOUNT || isAccountChoice(account) ? account : "all";
}

export function validOpenedAccounts(value: unknown): OpenedAccounts {
  const opened: OpenedAccounts = Object.create(null);
  if (typeof value !== "object" || value === null) return opened;
  for (const [deviceId, lists] of Object.entries(value)) {
    if (typeof lists !== "object" || lists === null) continue;
    const choices: Partial<Record<ListKind, AccountChoice>> = Object.create(null);
    for (const list of LIST_KINDS) {
      const choice = (lists as Record<string, unknown>)[list];
      if (isAccountChoice(choice)) choices[list] = choice;
    }
    opened[deviceId] = choices;
  }
  return opened;
}

const GITHUB_LOGIN_PATTERN = /^[A-Za-z0-9-]+$/;

export function validOwnerChoices(value: unknown): Record<string, boolean> {
  const choices: Record<string, boolean> = Object.create(null);
  if (typeof value !== "object" || value === null) return choices;
  for (const [login, isShown] of Object.entries(value)) {
    if (typeof isShown === "boolean" && GITHUB_LOGIN_PATTERN.test(login)) choices[login] = isShown;
  }
  return choices;
}

const WORKSPACE_SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function validWorkspaceChoices(value: unknown): Record<string, boolean> {
  const choices: Record<string, boolean> = Object.create(null);
  if (typeof value !== "object" || value === null) return choices;
  for (const [slug, isShown] of Object.entries(value)) {
    if (typeof isShown === "boolean" && WORKSPACE_SLUG_PATTERN.test(slug)) choices[slug] = isShown;
  }
  return choices;
}

function withoutWhitespaceAndControlCharacters(value: string | undefined): string | null {
  return value?.replace(WHITESPACE_AND_CONTROL_CHARACTERS, "") || null;
}

export function githubTokenOf(settings: GlobalSettings): string | null {
  return withoutWhitespaceAndControlCharacters(settings.githubToken);
}

export function bitbucketTokenOf(settings: GlobalSettings): string | null {
  return withoutWhitespaceAndControlCharacters(settings.bitbucketToken);
}

export function jiraTokenOf(settings: GlobalSettings): string | null {
  return withoutWhitespaceAndControlCharacters(settings.jiraToken);
}

export function jiraEmailOf(settings: GlobalSettings): string | null {
  return settings.jiraEmail?.trim() || null;
}

export function jiraSiteHost(site: string | undefined): string | null {
  const trimmed = site?.trim();
  if (!trimmed) return null;
  const address = SCHEME_PATTERN.test(trimmed) ? trimmed : DEFAULT_SCHEME + trimmed;
  if (!URL.canParse(address)) return null;
  const { protocol, host } = new URL(address);
  return WEB_PROTOCOLS.includes(protocol) && host !== "" ? host : null;
}
