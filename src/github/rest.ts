import { authorizedHeaders, classifyFailure, HTTP_OK, REQUEST_TIMEOUT_MS, UNEXPECTED_RESPONSE } from "./client";
import { GitHubForbiddenError, GitHubRequestError } from "./errors";
import { parseCommitStatuses } from "./parse";
import type { StatusHistory } from "./types";

export const GITHUB_API_URL = "https://api.github.com";
const EMAILS_PATH = "/user/emails?per_page=100";
const HTTP_NOT_MODIFIED = 304;
const HTTP_NOT_FOUND = 404;

export async function fetchDefaultBranch(token: string, owner: string, repo: string): Promise<string> {
  const body = (await restGet(token, repoPath(owner, repo))) as { default_branch?: unknown } | null;
  if (typeof body?.default_branch !== "string") throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  return body.default_branch;
}

/**
 * The newest 100 statuses of the last commit of a pull request, the newest first. null: nothing changed since `etag`.
 * Such an answer does not count in the rate limit. The path needs no commit id, which some tokens cannot read.
 */
export async function fetchStatusHistory(token: string, owner: string, repo: string, number: number, etag: string | null): Promise<StatusHistory | null> {
  const path = `${repoPath(owner, repo)}/commits/pull/${number}/head/statuses?per_page=100`;
  const response = await restResponse(token, path, etag === null ? {} : { "If-None-Match": etag });
  if (response.status === HTTP_NOT_MODIFIED) return null;
  if (!response.ok) throw await classifyFailure(response);
  return { etag: response.headers.get("etag"), statuses: parseCommitStatuses(await response.json()) };
}

/** The verified emails of the user, the primary one first. A token without the scope user:email gets none. */
export async function fetchEmails(token: string): Promise<string[]> {
  let body: unknown;
  try {
    body = await restGet(token, EMAILS_PATH);
  } catch (error) {
    const isMissingScope = error instanceof GitHubForbiddenError || (error instanceof GitHubRequestError && error.status === HTTP_NOT_FOUND);
    if (isMissingScope) return [];
    throw error;
  }
  if (!Array.isArray(body)) throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  const verified = (body as { email?: unknown; primary?: unknown; verified?: unknown }[]).filter(
    (entry) => typeof entry?.email === "string" && entry.verified === true,
  );
  const primaryFirst = [...verified.filter((entry) => entry.primary === true), ...verified.filter((entry) => entry.primary !== true)];
  return primaryFirst.map((entry) => entry.email as string);
}

function repoPath(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

async function restGet(token: string, path: string): Promise<unknown> {
  const response = await restResponse(token, path);
  if (!response.ok) throw await classifyFailure(response);
  return (await response.json()) as unknown;
}

function restResponse(token: string, path: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${GITHUB_API_URL}${path}`, {
    headers: { ...authorizedHeaders(token), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}
