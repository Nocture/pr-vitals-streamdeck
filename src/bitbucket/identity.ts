import type { IdentityChecker, TokenProblem } from "../account";
import { BitbucketForbiddenError, BitbucketUnauthorizedError } from "./errors";
import { fetchBitbucketAccount } from "./viewer";

const REFUSED_TOKEN_MESSAGE = "Bitbucket refused the token.";

// The workspace names are the Jira site names to try. Bitbucket and Jira share the Atlassian account, so the primary
// email of Bitbucket is the email that Jira takes.
export const bitbucketIdentity: IdentityChecker = {
  async check(token) {
    const { name, workspaces, emails } = await fetchBitbucketAccount(token);
    return { name, siteNames: workspaces, emails };
  },
  problemOf,
};

// A 403 names the missing scopes. The text of a 401 only repeats that the token does not work.
function problemOf(error: unknown): TokenProblem {
  if (error instanceof BitbucketUnauthorizedError) return { kind: "refused", message: REFUSED_TOKEN_MESSAGE };
  if (error instanceof BitbucketForbiddenError) return { kind: "refused", message: error.message };
  return { kind: "unreachable" };
}
