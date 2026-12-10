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
import { json, tenantInfoAnswer } from "./test-support";

vi.mock("@elgato/streamdeck", async () => (await import("./test-support")).streamDeckMock);

const TOKEN = "product-token";
const JIRA_TOKEN = "jira-token";
const SITES: Record<string, string> = { "acme.atlassian.net": "cloud-acme", "other.atlassian.net": "cloud-other" };
const STATUS_CATEGORY_PATH = "/rest/api/3/statuscategory";
const PROJECT_SEARCH_PATH = "/rest/api/3/project/search";
const IDENTITY: Identity = { name: "Jane Doe", siteNames: ["team_1", "nosite", "acme", "other"], emails: ["jane@example.com"] };

let checker: { check: Mock<IdentityChecker["check"]>; problemOf: Mock<IdentityChecker["problemOf"]> };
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
  account.configure({ token: TOKEN, jiraToken: null, typedHost: null, typedEmail: null, ...input });
  account.activate();
}

beforeEach(() => {
  vi.useFakeTimers();
  checker = { check: vi.fn(async () => IDENTITY), problemOf: vi.fn(() => ({ kind: "unreachable" as const })) };
  jiraFetch = vi.fn(async (url) =>
    new URL(url).pathname.endsWith(PROJECT_SEARCH_PATH) ? json(200, { values: [{ key: "ABC" }], isLast: true }) : json(200, []),
  );
  // tenant_info answers without a login. Every other call goes to the Jira gateway.
  fetchSpy = vi.fn(async (url, init) => tenantInfoAnswer(url, SITES) ?? jiraFetch(url, init));
  vi.stubGlobal("fetch", fetchSpy);
  account = new Account(checker, () => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("without a Jira token, the site is the first site name that is a Jira site, and Jira gets no call", async () => {
  start({});
  await vi.waitFor(() => expect(account.jira).toEqual({ kind: "site", host: "acme.atlassian.net", isTyped: false }));
  expect(account.token).toEqual({ kind: "connected", name: "Jane Doe", email: "jane@example.com" });
  expect(account.jiraHost).toBe("acme.atlassian.net");
  expect(jiraFetch).not.toHaveBeenCalled();
});

test("with a Jira token, the site is the first one that accepts it, with the first email that it accepts, and the projects load", async () => {
  checker.check.mockResolvedValue({ ...IDENTITY, emails: ["personal@example.com", "work@example.com"] });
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
  checker.check.mockResolvedValue({ ...IDENTITY, emails: [] });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.jira).toMatchObject({ kind: "refused", reason: "noEmail" }));
  expect(account.token).toEqual({ kind: "connected", name: "Jane Doe", email: null });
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
  account.configure({ token: TOKEN, jiraToken: null, typedHost: "o", typedEmail: null });
  await vi.advanceTimersByTimeAsync(TYPING_SETTLE_MS / 2);
  account.configure({ token: TOKEN, jiraToken: null, typedHost: "other.atlassian.net", typedEmail: null });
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
  account.configure({ token: TOKEN, jiraToken: null, typedHost: null, typedEmail: "typed@example.com" });
  await vi.advanceTimersByTimeAsync(TYPING_SETTLE_MS);
  await vi.waitFor(() => expect(account.jira.kind).toBe("site"));
  const tenantInfoHosts = fetchSpy.mock.calls.map(([url]) => new URL(url).host);
  expect(tenantInfoHosts).toEqual(["nosite.atlassian.net", "acme.atlassian.net", "nosite.atlassian.net"]);
});

test("a refused token shows the problem of the checker, and the Jira site is not looked for", async () => {
  checker.check.mockRejectedValue(new Error("401"));
  checker.problemOf.mockReturnValue({ kind: "refused", message: "The token is refused." });
  start({ jiraToken: JIRA_TOKEN });
  await vi.waitFor(() => expect(account.token).toEqual({ kind: "refused", message: "The token is refused." }));
  expect(account.jira).toEqual({ kind: "waiting", isTyped: false });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("nothing is checked before activate", async () => {
  account.configure({ token: TOKEN, jiraToken: JIRA_TOKEN, typedHost: null, typedEmail: null });
  await vi.advanceTimersByTimeAsync(PROJECTS_REFRESH_MS);
  expect(checker.check).not.toHaveBeenCalled();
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
      expect(account.jira.kind).toBe("unreachable");
    }
    account.retryIfUnreachable(retryMs);
    expect(account.jira.kind).toBe("waiting");
    await vi.waitFor(() => expect(account.jira.kind).toBe("unreachable"));
  }
  expect(jiraFetch).toHaveBeenCalledTimes(retryTimesMs.length + 1);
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
