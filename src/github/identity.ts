import type { IdentityChecker, TokenProblem } from "../account";
import { fetchViewer } from "./client";
import { GitHubForbiddenError, GitHubSsoError, GitHubUnauthorizedError } from "./errors";
import { fetchEmails } from "./rest";

const REFUSED_TOKEN_MESSAGE = "GitHub refused the token.";
const SSO_MESSAGE = "Authorise the token for SSO: press Configure SSO next to it on the token list.";

// The organisations, then the login, are the Jira site names to try. A GitHub email is often a personal one that Jira
// does not take. Then the user types the email of the Atlassian account.
export const githubIdentity: IdentityChecker = {
  async check(token) {
    const [{ login, organizations }, emails] = await Promise.all([fetchViewer(token), fetchEmails(token)]);
    return { name: login, siteNames: [...organizations, login], emails };
  },
  problemOf,
};

function problemOf(error: unknown): TokenProblem {
  if (error instanceof GitHubUnauthorizedError) return { kind: "refused", message: REFUSED_TOKEN_MESSAGE };
  if (error instanceof GitHubSsoError) return { kind: "refused", message: SSO_MESSAGE };
  if (error instanceof GitHubForbiddenError) return { kind: "refused", message: error.message };
  return { kind: "unreachable" };
}
