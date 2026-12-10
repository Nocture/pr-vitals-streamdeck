import { afterEach, expect, test, vi } from "vitest";
import { json } from "../test-support";
import { BitbucketForbiddenError, BitbucketRequestError } from "./errors";
import { fetchBitbucketAccount, fetchViewer } from "./viewer";

const ALL_SCOPES = "read:repository:bitbucket, read:user:bitbucket, read:workspace:bitbucket, read:pullrequest:bitbucket";

const EMAILS = [
  { email: "old@example.com", is_primary: false, is_confirmed: true },
  { email: "unconfirmed@example.com", is_primary: false, is_confirmed: false },
  { email: "jane@example.com", is_primary: true, is_confirmed: true },
];

// Answers the user, the workspaces and the emails. scopes is the x-oauth-scopes header of the user answer.
function stubBitbucket(scopes: string | null = ALL_SCOPES, user: object = { uuid: "{u-1}", display_name: "Jane Doe" }) {
  const fetchStub = vi.fn(async (url: string, _init: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname === "/2.0/user") return json(200, user, scopes === null ? {} : { "x-oauth-scopes": scopes });
    if (pathname === "/2.0/user/emails") return json(200, { values: EMAILS });
    return json(200, { values: [{ workspace: { slug: "zeta" } }, { workspace: { slug: "acme" } }] });
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

afterEach(() => vi.unstubAllGlobals());

test("reads the user and the sorted workspaces with two calls", async () => {
  const fetchStub = stubBitbucket();
  expect(await fetchViewer("token")).toEqual({ uuid: "{u-1}", name: "Jane Doe", workspaces: ["acme", "zeta"] });
  expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
    "https://api.bitbucket.org/2.0/user?fields=uuid%2Cdisplay_name",
    "https://api.bitbucket.org/2.0/user/workspaces?pagelen=100&fields=values.workspace.slug",
  ]);
});

test("a user answer without a uuid is a request error", async () => {
  stubBitbucket(ALL_SCOPES, { display_name: "Jane Doe" });
  await expect(fetchViewer("token")).rejects.toBeInstanceOf(BitbucketRequestError);
});

test("the account has the name, the workspaces and the confirmed emails, primary first", async () => {
  stubBitbucket();
  expect(await fetchBitbucketAccount("token")).toEqual({
    name: "Jane Doe",
    workspaces: ["acme", "zeta"],
    emails: ["jane@example.com", "old@example.com"],
  });
});

test.each([
  ["read:user:bitbucket, read:workspace:bitbucket, read:pullrequest:bitbucket", "The token lacks the scope read:repository:bitbucket"],
  ["read:user:bitbucket, read:workspace:bitbucket", "The token lacks the scopes read:repository:bitbucket, read:pullrequest:bitbucket"],
])("the account check names the scopes that the token lacks: %s", async (scopes, message) => {
  const fetchStub = stubBitbucket(scopes);
  const failure = fetchBitbucketAccount("token");
  await expect(failure).rejects.toBeInstanceOf(BitbucketForbiddenError);
  await expect(failure).rejects.toThrow(message);
  expect(fetchStub).toHaveBeenCalledOnce();
});

test("the account check passes an answer without a scopes header", async () => {
  stubBitbucket(null);
  expect((await fetchBitbucketAccount("token")).name).toBe("Jane Doe");
});
