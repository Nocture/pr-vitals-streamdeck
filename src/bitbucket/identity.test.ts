import { afterEach, expect, test, vi } from "vitest";
import { json, VIEWER_EMAIL } from "../test-support";
import { bitbucketFetch } from "./test-support";
import { BitbucketForbiddenError, BitbucketUnauthorizedError } from "./errors";
import { bitbucketIdentity } from "./identity";

afterEach(() => vi.unstubAllGlobals());

test("the workspaces are the Jira site names, and the emails come from Bitbucket", async () => {
  vi.stubGlobal("fetch", bitbucketFetch(async () => json(404, {}), { workspaces: ["acme", "zeta"] }));
  expect(await bitbucketIdentity.check("token")).toEqual({ name: "Nocture", siteNames: ["acme", "zeta"], emails: [VIEWER_EMAIL] });
});

test.each([
  ["a 401", new BitbucketUnauthorizedError("Token is invalid"), { kind: "refused", message: "Bitbucket refused the token." }],
  ["a missing scope", new BitbucketForbiddenError("The token lacks the scope read:pullrequest:bitbucket"), { kind: "refused", message: "The token lacks the scope read:pullrequest:bitbucket" }],
  ["a network failure", new TypeError("fetch failed"), { kind: "unreachable" }],
])("names the problem of %s", (_name, error, problem) => {
  expect(bitbucketIdentity.problemOf(error)).toEqual(problem);
});
