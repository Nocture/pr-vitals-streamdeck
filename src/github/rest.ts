import { authorizedHeaders, classifyFailure, HTTP_OK, REQUEST_TIMEOUT_MS, UNEXPECTED_RESPONSE } from "./client";
import { GitHubForbiddenError, GitHubRequestError } from "./errors";

export const GITHUB_API_URL = "https://api.github.com";
const EMAILS_PATH = "/user/emails?per_page=100";
const HTTP_NOT_FOUND = 404;

export async function fetchDefaultBranch(token: string, owner: string, repo: string): Promise<string> {
  const body = (await restGet(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`)) as { default_branch?: unknown } | null;
  if (typeof body?.default_branch !== "string") throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  return body.default_branch;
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

async function restGet(token: string, path: string): Promise<unknown> {
  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    headers: { ...authorizedHeaders(token), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await classifyFailure(response);
  return (await response.json()) as unknown;
}
