import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import {
  Account,
  type AccountInput,
  type Identity,
  type IdentityChecker,
  PROJECTS_REFRESH_MS,
  PROJECTS_RETRY_MS,
  TYPING_SETTLE_MS,
} from "./account";
import type { Host } from "./prs/pull-request";
import { json, tenantInfoAnswer } from "./test-support";

vi.mock("@elgato/streamdeck", async () => (await import("./test-support")).streamDeckMock);

const GITHUB_TOKEN = "github-token";
const BITBUCKET_TOKEN = "bitbucket-token";
const GITHUB_ONLY: Record<Host, string | null> = { github: GITHUB_TOKEN, bitbucket: null };
const BOTH_TOKENS: Record<Host, string | null> = { github: GITHUB_TOKEN, bitbucket: BITBUCKET_TOKEN };
const JIRA_TOKEN = "jira-token";
const SITES: Record<string, string> = {
  "acme.atlassian.net": "cloud-acme",
  "other.atlassian.net": "cloud-other",
  "billing.atlassian.net": "cloud-billing",
};
const STATUS_CATEGORY_PATH = "/rest/api/3/statuscategory";
const PROJECT_SEARCH_PATH = "/rest/api/3/project/search";
const GITHUB_IDENTITY: Identity = { name: "Jane Doe", siteNames: ["team_1", "nosite", "acme", "other"], emails: ["jane@example.com"] };
const BITBUCKET_IDENTITY: Identity = { name: "J. Doe", siteNames: ["billing"], emails: ["work@example.com"] };

type FakeChecker = { check: Mock<IdentityChecker["check"]>; problemOf: Mock<IdentityChecker["problemOf"]> };

let checkers: Record<Host, FakeChecker>;
let jiraFetch: Mock<(url: string, init: RequestInit) => Promise<Response>>;
let fetchSpy: Mock<(url: string, init: RequestInit) => Promise<Response>>;
let account: Account;

function basicEmailOf(init: RequestInit): string {
  const authorization = (init.headers as Record<string, string>).Authorization;
  return Buffer.from(authorization.replace("Basic ", ""), "base64").toString().split(":")[0];
}

function jiraPaths(): string[] {
  return jiraFetch.mock.calls.map(([url]) => new URL(url).pathname.replace(/^\/ex\/jira\/[^/]+/, ""));
}

function start(input: Partial<AccountInput>): void {
  account.configure({ tokens: GITHUB_ONLY, jiraToken: null, typedHost: null, typedEmail: null, ...input });
  account.activate();
}

function fakeChecker(identity: Identity): FakeChecker {
  return { check: vi.fn(async () => identity), problemOf: vi.fn(() => ({ kind: "unreachable" as const })) };
}

beforeEach(() => {
  vi.useFakeTimers();
  checkers = { github: fakeChecker(GITHUB_IDENTITY), bitbucket: fakeChecker(BITBUCKET_IDENTITY) };
  jiraFetch = vi.fn(async (url) =>
    new URL(url).pathname.endsWith(PROJECT_SEARCH_PATH) ? json(200, { values: [{ key: "ABC" }], isLast: true }) : json(200, []),
  );
  // tenant_info answers without a login. Every other call goes to the Jira gateway.
  fetchSpy = vi.fn(async (url, init) => tenantInfoAnswer(url, SITES) ?? jiraFetch(url, init));
  vi.stubGlobal("fetch", fetchSpy);
  account = new Account(checkers, () => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("without a Jira token, the site is the first site name that is a Jira site, and Jira gets no call", async () => {
  start({});
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "site", host: "acme.atlassian.net", isTyped: false }));
  expect(account.tokenOf("github")).toEqual({ kind: "connected", name: "Jane Doe", email: "jane@example.com" });
  expect(account.jiraHost).toBe("acme.atlassian.net");
  expect(jiraFetch).not.toHaveBeenCalled();
});

test("with a Jira token, the site is the first one that accepts it, with the first email that it accepts, and the projects load", async () => {
  checkers.github.check.mockResolvedValue({ ...GITHUB_IDENTITY, emails: ["personal@example.com", "work@example.com"] });
  jiraFetch.mockImplementation(async (url, init) => {
    const { pathname } = new URL(url);
    const isAccepted = pathname.startsWith("/ex/jira/cloud-other/") && basicEmailOf(init) === "work@example.com";
    if (!isAccepted) return json(401, {});
    return pathname.endsWith(PROJECT_SEARCH_PATH) ? json(200, { values: [{ key: "ABC" }, { key: "XYZ" }], isLast: true }) : json(200, []);
  });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jiraProjects).toEqual(["ABC", "XYZ"]));
  expect(account.jira).toEqual({ kind: "connected", host: "other.atlassian.net", isTyped: false });
  expect(account.jiraAccess).toEqual({ cloudId: "cloud-other", credentials: { email: "work@example.com", token: JIRA_TOKEN } });
});

test("a typed email replaces the emails of the identity", async () => {
  start({ jiraToken: JIRA_TOKEN, typedEmail: "typed@example.com" });
  await vi.waitFor(() => expect(account.jira.kind).toBe("connected"));
  expect(jiraFetch.mock.calls.map(([, init]) => basicEmailOf(init))).toEqual(["typed@example.com", "typed@example.com"]);
});

test("a Jira token that no site accepts is refused, and its tickets still open on the first site", async () => {
  jiraFetch.mockResolvedValue(json(401, {}));
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "refused", host: "acme.atlassian.net", isTyped: false, reason: "token" }));
  expect(account.jiraAccess).toBeNull();
  expect(account.jiraHost).toBe("acme.atlassian.net");
});

test("without any email, a Jira token is refused for that reason", async () => {
  checkers.github.check.mockResolvedValue({ ...GITHUB_IDENTITY, emails: [] });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toMatchObject({ kind: "refused", reason: "noEmail" }));
  expect(account.tokenOf("github")).toEqual({ kind: "connected", name: "Jane Doe", email: null });
});

test("a typed host replaces the guess, and opens tickets even when it is no Jira site", async () => {
  start({ typedHost: "typo.atlassian.net" });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "noSite", isTyped: true }));
  expect(account.jiraHost).toBe("typo.atlassian.net");
});

// The settings page keeps the site field open while the user types, as each save starts a new check.
test("a check of a typed host says that the host is typed while it waits", () => {
  start({ typedHost: "acme.atlassian.net" });
  expect(account.jira).toEqual({ kind: "waiting", isTyped: true });
});

test("a typed host is checked one second after the last change, not at each save", async () => {
  start({});
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "site", host: "acme.atlassian.net", isTyped: false }));
  account.configure({ tokens: GITHUB_ONLY, jiraToken: null, typedHost: "o", typedEmail: null });
  await vi.advanceTimersByTimeAsync(TYPING_SETTLE_MS / 2);
  account.configure({ tokens: GITHUB_ONLY, jiraToken: null, typedHost: "other.atlassian.net", typedEmail: null });
  await vi.advanceTimersByTimeAsync(TYPING_SETTLE_MS - 1);
  expect(account.jira).toEqual({ kind: "site", host: "acme.atlassian.net", isTyped: false });
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "site", host: "other.atlassian.net", isTyped: true }));
  const tenantInfoHosts = fetchSpy.mock.calls.map(([url]) => new URL(url).host);
  expect(tenantInfoHosts).toEqual(["nosite.atlassian.net", "acme.atlassian.net", "other.atlassian.net"]);
});

test("a new check asks tenant_info again only about the hosts that were no Jira site", async () => {
  start({});
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  account.configure({ tokens: GITHUB_ONLY, jiraToken: null, typedHost: null, typedEmail: "typed@example.com" });
  await vi.advanceTimersByTimeAsync(TYPING_SETTLE_MS);
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  const tenantInfoHosts = fetchSpy.mock.calls.map(([url]) => new URL(url).host);
  expect(tenantInfoHosts).toEqual(["nosite.atlassian.net", "acme.atlassian.net", "nosite.atlassian.net"]);
});

test("a refused token shows the problem of the checker, and the Jira site is not looked for", async () => {
  checkers.github.check.mockRejectedValue(new Error("401"));
  checkers.github.problemOf.mockReturnValue({ kind: "refused", message: "The token is refused." });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.tokenOf("github")).toEqual({ kind: "refused", message: "The token is refused." }));
  expect(account.jira).toEqual({ kind: "waiting", isTyped: false });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("two tokens are checked at once, and each host gets the connected state of its own identity", async () => {
  start({ tokens: BOTH_TOKENS });
  expect(checkers.github.check.mock.calls).toEqual([[GITHUB_TOKEN]]);
  expect(checkers.bitbucket.check.mock.calls).toEqual([[BITBUCKET_TOKEN]]);
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect(account.tokenOf("github")).toEqual({ kind: "connected", name: "Jane Doe", email: "jane@example.com" });
  expect(account.tokenOf("bitbucket")).toEqual({ kind: "connected", name: "J. Doe", email: "work@example.com" });
});

test("with only a GitHub token, no Bitbucket check runs and Bitbucket has no token", async () => {
  start({});
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect(checkers.bitbucket.check).not.toHaveBeenCalled();
  expect(account.tokenOf("bitbucket")).toEqual({ kind: "noToken" });
});

// Each change sends the account view to an open settings page. It shows a footer line for each host that is not noToken.
test("a host without a token is noToken in every change, also in the first one after activate", async () => {
  const bitbucketStates: string[] = [];
  account = new Account(checkers, () => bitbucketStates.push(account.tokenOf("bitbucket").kind));
  start({});
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect([...new Set(bitbucketStates)]).toEqual(["noToken"]);
});

test("a Jira site that only a Bitbucket workspace names is found, before the sites of GitHub", async () => {
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "site", host: "billing.atlassian.net", isTyped: false }));
  const tenantInfoHosts = fetchSpy.mock.calls.map(([url]) => new URL(url).host);
  expect(tenantInfoHosts).toEqual(["billing.atlassian.net"]);
});

test("Jira is tried with each email once, the emails of Bitbucket first", async () => {
  checkers.github.check.mockResolvedValue({ ...GITHUB_IDENTITY, emails: ["personal@example.com", "work@example.com"] });
  jiraFetch.mockResolvedValue(json(401, {}));
  start({ tokens: BOTH_TOKENS, jiraToken: JIRA_TOKEN, typedHost: "acme.atlassian.net" });
  await vi.waitFor(() => expect(account.jira.kind).toBe("refused"));
  expect(jiraFetch.mock.calls.map(([, init]) => basicEmailOf(init))).toEqual(["work@example.com", "personal@example.com"]);
});

test("a refused GitHub token beside a working Bitbucket token still gives a connected Jira", async () => {
  checkers.github.check.mockRejectedValue(new Error("401"));
  checkers.github.problemOf.mockReturnValue({ kind: "refused", message: "The token is refused." });
  start({ tokens: BOTH_TOKENS, jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "connected", host: "billing.atlassian.net", isTyped: false }));
  expect(account.tokenOf("github")).toEqual({ kind: "refused", message: "The token is refused." });
  expect(account.jiraAccess).toEqual({ cloudId: "cloud-billing", credentials: { email: "work@example.com", token: JIRA_TOKEN } });
});

test("a new GitHub token is checked without a new check of the Bitbucket token", async () => {
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  account.configure({ tokens: { ...BOTH_TOKENS, github: "new-github-token" }, jiraToken: null, typedHost: null, typedEmail: null });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect(checkers.github.check.mock.calls).toEqual([[GITHUB_TOKEN], ["new-github-token"]]);
  expect(checkers.bitbucket.check.mock.calls).toEqual([[BITBUCKET_TOKEN]]);
  expect(account.tokenOf("bitbucket")).toEqual({ kind: "connected", name: "J. Doe", email: "work@example.com" });
});

test.each([
  ["a refused", { kind: "refused", message: "The token is refused." }],
  ["an unreachable", { kind: "unreachable" }],
] as const)("a new GitHub token does not ask %s Bitbucket token again", async (_, problem) => {
  checkers.bitbucket.check.mockRejectedValue(new Error("failed"));
  checkers.bitbucket.problemOf.mockReturnValue(problem);
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  account.configure({ tokens: { ...BOTH_TOKENS, github: "new-github-token" }, jiraToken: null, typedHost: null, typedEmail: null });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect(checkers.bitbucket.check).toHaveBeenCalledTimes(1);
  expect(account.tokenOf("bitbucket")).toEqual(problem);
});

test("a refused token that is cleared and pasted back is checked again", async () => {
  checkers.bitbucket.check.mockRejectedValueOnce(new Error("401"));
  checkers.bitbucket.problemOf.mockReturnValue({ kind: "refused", message: "The token is refused." });
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  expect(account.tokenOf("bitbucket").kind).toBe("refused");
  account.configure({ tokens: GITHUB_ONLY, jiraToken: null, typedHost: null, typedEmail: null });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  account.configure({ tokens: BOTH_TOKENS, jiraToken: null, typedHost: null, typedEmail: null });
  await vi.waitFor(() => expect(account.tokenOf("bitbucket")).toEqual({ kind: "connected", name: "J. Doe", email: "work@example.com" }));
});

test("an unreachable Bitbucket beside a working GitHub is retried less often after each failure", async () => {
  checkers.bitbucket.check.mockRejectedValue(new TypeError("fetch failed"));
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  const retryMinutes: number[] = [];
  for (let minute = 0; minute <= 7; minute++) {
    const callsBefore = checkers.bitbucket.check.mock.calls.length;
    account.retryIfUnreachable(minute * 60_000);
    if (checkers.bitbucket.check.mock.calls.length > callsBefore) retryMinutes.push(minute);
    await vi.waitFor(() => expect(account.tokenOf("bitbucket")).toEqual({ kind: "unreachable" }));
  }
  expect(retryMinutes).toEqual([0, 1, 3, 7]);
});

test("a Bitbucket token check that could not reach Bitbucket runs again on a retry", async () => {
  checkers.bitbucket.check.mockRejectedValueOnce(new TypeError("fetch failed"));
  start({ tokens: BOTH_TOKENS });
  await vi.waitFor(() => expect(account.tokenOf("bitbucket")).toEqual({ kind: "unreachable" }));
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  account.retryIfUnreachable(Date.now());
  await vi.waitFor(() => expect(account.tokenOf("bitbucket").kind).toBe("connected"));
});

test.each([
  ["cannot reach Bitbucket again", () => Promise.reject(new TypeError("fetch failed"))],
  ["gives an identity that finds the same Jira access", async () => ({ name: "J. Doe", siteNames: [], emails: [] })],
])("a Bitbucket retry that %s keeps a connected Jira access and its projects", async (_, retryAnswer) => {
  const seen: string[] = [];
  account = new Account(checkers, () => seen.push(`${account.jira.kind} ${account.jiraAccess?.cloudId} ${account.jiraProjects}`));
  checkers.bitbucket.check.mockRejectedValueOnce(new TypeError("fetch failed")).mockImplementationOnce(retryAnswer);
  start({ tokens: BOTH_TOKENS, jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jiraProjects).toEqual(["ABC"]));
  seen.length = 0;
  account.retryIfUnreachable(Date.now());
  await vi.waitFor(() => expect(checkers.bitbucket.check).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(0);
  expect([...new Set(seen)]).toEqual(["connected cloud-acme ABC"]);
  expect(account.jiraAccess).toEqual({ cloudId: "cloud-acme", credentials: { email: "jane@example.com", token: JIRA_TOKEN } });
});

test("a new token drops the found Jira site, access and projects at once, until its check ends", async () => {
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jiraProjects).toEqual(["ABC"]));
  account.configure({ tokens: { ...GITHUB_ONLY, github: "new-github-token" }, jiraToken: JIRA_TOKEN, typedHost: null, typedEmail: null });
  expect([account.tokenOf("github"), account.jira, account.jiraAccess, account.jiraProjects]).toEqual([
    { kind: "checking" },
    { kind: "waiting", isTyped: false },
    null,
    null,
  ]);
  await vi.waitFor(() => expect(account.jiraProjects).toEqual(["ABC"]));
  expect(account.jira).toEqual({ kind: "connected", host: "acme.atlassian.net", isTyped: false });
});

test("nothing is checked before activate", async () => {
  account.configure({ tokens: BOTH_TOKENS, jiraToken: JIRA_TOKEN, typedHost: null, typedEmail: null });
  await vi.advanceTimersByTimeAsync(PROJECTS_REFRESH_MS);
  expect(checkers.github.check).not.toHaveBeenCalled();
  expect(checkers.bitbucket.check).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("a check that could not reach Jira runs again on a retry", async () => {
  jiraFetch.mockRejectedValueOnce(new TypeError("fetch failed"));
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "unreachable", host: "acme.atlassian.net", isTyped: false }));
  account.retryIfUnreachable(Date.now());
  await vi.waitFor(() => expect(account.jira.kind).toBe("connected"));
});

test("an unreachable Jira is tried again at once, then after waits that double up to 30 minutes", async () => {
  jiraFetch.mockRejectedValue(new TypeError("fetch failed"));
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira.kind).toBe("unreachable"));
  const retryTimesMs = [0, 60_000, 180_000, 420_000, 900_000, 1_860_000, 3_660_000, 5_460_000];
  for (const [index, retryMs] of retryTimesMs.entries()) {
    if (index > 0) {
      account.retryIfUnreachable(retryMs - 1);
      await vi.advanceTimersByTimeAsync(0);
      expect(jiraFetch).toHaveBeenCalledTimes(index + 1);
    }
    account.retryIfUnreachable(retryMs);
    await vi.advanceTimersByTimeAsync(0);
    expect(jiraFetch).toHaveBeenCalledTimes(index + 2);
  }
  expect(account.jira.kind).toBe("unreachable");
});

test("a project list that Jira refuses after the check makes the token refused, and Jira gets no more calls", async () => {
  jiraFetch.mockImplementation(async (url) => (new URL(url).pathname.endsWith(PROJECT_SEARCH_PATH) ? json(401, {}) : json(200, [])));
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "refused", host: "acme.atlassian.net", isTyped: false, reason: "expired" }));
  expect(account.jiraAccess).toBeNull();
  account.refreshProjects(Date.now() + PROJECTS_REFRESH_MS);
  expect(jiraPaths()).toEqual([STATUS_CATEGORY_PATH, PROJECT_SEARCH_PATH]);
});

test("the project list is asked again 5 minutes after a failure, and an hour after an answer", async () => {
  let failedMs = 0;
  jiraFetch.mockImplementation(async (url) => {
    if (!new URL(url).pathname.endsWith(PROJECT_SEARCH_PATH)) return json(200, []);
    failedMs = Date.now();
    return json(502, {});
  });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(jiraPaths()).toEqual([STATUS_CATEGORY_PATH, PROJECT_SEARCH_PATH]));
  jiraFetch.mockImplementation(async () => json(200, { values: [{ key: "ABC" }], isLast: true }));

  account.refreshProjects(failedMs + PROJECTS_RETRY_MS - 1);
  account.refreshProjects(failedMs + PROJECTS_RETRY_MS);
  await vi.waitFor(() => expect(account.jiraProjects).toEqual(["ABC"]));
  account.refreshProjects(failedMs + PROJECTS_RETRY_MS + PROJECTS_REFRESH_MS - 1);
  account.refreshProjects(failedMs + PROJECTS_RETRY_MS + PROJECTS_REFRESH_MS);
  await vi.waitFor(() => expect(jiraPaths().filter((path) => path === PROJECT_SEARCH_PATH)).toHaveLength(3));
});
