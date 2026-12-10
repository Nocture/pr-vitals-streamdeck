import { afterEach, expect, test, vi } from "vitest";
import { githubFetch, json, VIEWER_EMAIL } from "../test-support";
import { GitHubForbiddenError, GitHubSsoError, GitHubUnauthorizedError } from "./errors";
import { githubIdentity } from "./identity";

afterEach(() => vi.unstubAllGlobals());

test("the organisations and then the login are the Jira site names, and the emails come from GitHub", async () => {
  vi.stubGlobal("fetch", githubFetch(async () => json(404, {})));
  expect(await githubIdentity.check("token")).toEqual({ name: "Nocture", siteNames: ["acme", "Nocture"], emails: [VIEWER_EMAIL] });
});

test.each([
  ["a 401", new GitHubUnauthorizedError("Bad credentials"), { kind: "refused", message: "GitHub refused the token." }],
  ["SSO", new GitHubSsoError(), { kind: "refused", message: "Authorise the token for SSO: press Configure SSO next to it on the token list." }],
  ["a missing scope", new GitHubForbiddenError("Your token has not been granted the required scopes"), { kind: "refused", message: "Your token has not been granted the required scopes" }],
  ["a network failure", new TypeError("fetch failed"), { kind: "unreachable" }],
])("names the problem of %s", (_name, error, problem) => {
  expect(githubIdentity.problemOf(error)).toEqual(problem);
});
