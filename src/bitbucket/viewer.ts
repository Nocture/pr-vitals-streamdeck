import { BitbucketForbiddenError } from "./errors";
import { bitbucketGet, bitbucketRequest, missingScopesMessage, unexpectedResponseError } from "./http";
import { type Node, valuesOf } from "./parse";

export type Viewer = { uuid: string; name: string; workspaces: string[] }; // workspaces: slugs, sorted

// emails: the confirmed emails of the account, the primary one first.
export type BitbucketAccount = { name: string; workspaces: string[]; emails: string[] };

const REQUIRED_SCOPES = ["read:user:bitbucket", "read:workspace:bitbucket", "read:repository:bitbucket", "read:pullrequest:bitbucket"];

const USER_PATH = "/user";
const USER_QUERY = { fields: "uuid,display_name" };
const WORKSPACES_PATH = "/user/workspaces";
const WORKSPACES_QUERY = { pagelen: "100", fields: "values.workspace.slug" };
const EMAILS_PATH = "/user/emails";
const EMAILS_QUERY = { pagelen: "100" };
const SCOPES_HEADER = "x-oauth-scopes";
const SCOPE_SEPARATOR = ",";

export function fetchViewer(token: string): Promise<Viewer> {
  return readViewer(token, false);
}

/** Like fetchViewer, plus the emails. It rejects with a BitbucketForbiddenError when the token lacks a scope. */
export async function fetchBitbucketAccount(token: string): Promise<BitbucketAccount> {
  const { name, workspaces } = await readViewer(token, true);
  const emails = emailsOf(await bitbucketGet(token, EMAILS_PATH, EMAILS_QUERY));
  return { name, workspaces, emails };
}

async function readViewer(token: string, shouldCheckScopes: boolean): Promise<Viewer> {
  const response = await bitbucketRequest(token, USER_PATH, USER_QUERY);
  if (shouldCheckScopes) throwOnMissingScopes(response.headers);
  const user = (await response.json().catch(() => null)) as Node | null;
  if (typeof user?.uuid !== "string" || typeof user.display_name !== "string") {
    throw unexpectedResponseError();
  }
  const memberships = await bitbucketGet(token, WORKSPACES_PATH, WORKSPACES_QUERY);
  return { uuid: user.uuid, name: user.display_name, workspaces: slugsOf(memberships) };
}

// The header lists the scopes of the token. Without the header the token test cannot tell, so it passes.
function throwOnMissingScopes(headers: Headers): void {
  const header = headers.get(SCOPES_HEADER);
  if (header === null) return;
  const granted = header.split(SCOPE_SEPARATOR).map((scope) => scope.trim());
  const missing = REQUIRED_SCOPES.filter((scope) => !granted.includes(scope));
  if (missing.length > 0) throw new BitbucketForbiddenError(missingScopesMessage(missing));
}

function slugsOf(body: unknown): string[] {
  return valuesOf(body)
    .map((value) => value?.workspace?.slug)
    .filter((slug): slug is string => typeof slug === "string")
    .sort((first, second) => first.localeCompare(second));
}

function emailsOf(body: unknown): string[] {
  const confirmed = valuesOf(body).filter((value) => typeof value?.email === "string" && value.is_confirmed === true);
  const primaryFirst = [...confirmed.filter((value) => value.is_primary === true), ...confirmed.filter((value) => value.is_primary !== true)];
  return primaryFirst.map((value) => value.email);
}
