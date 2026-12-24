import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import {
  bitbucketPullRequest,
  hostsFetch,
  type HostsOptions,
  isRepositoryListUrl,
  isRepositoryUrl,
  isReviewListUrl,
  listBody,
  type OtherFetch,
  repositoriesBody,
  repositoryBody,
  reviewListBody,
} from "./bitbucket/test-support";
import { TOKEN_PAGE_URL as BITBUCKET_TOKEN_PAGE_URL } from "./bitbucket/token-pages";
import type { PullRequest } from "./prs/pull-request";
import type { AccountChoice, ListState } from "./prs/list-state";
import { FRAME_MS } from "./frame-timer";
import { REVIEW_REQUESTS_URL } from "./github/pages";
import { MY_PRS_SEARCH, REVIEW_SEARCH, VIEWER_QUERY } from "./github/query";
import { JIRA_INTERVAL_MS, JIRA_NEW_TICKET_WAIT_MS } from "./jira/statuses";
import { DEFAULT_BRANCH_RETRY_MS } from "./hosts/default-branches";
import { POLL_INTERVAL_MS } from "./hosts/github-poller";
import { MIN_SCAN_INTERVAL_MS } from "./hosts/review-scanner";
import { APPEAR_SETTLE_MS, PrStatus, type StatusView } from "./pr-status";
import { TOKENS_DOC_URL } from "./product";
import { PULSE_MS } from "./prs/failure-clock";
import { githubFetch, json, prNode, searchBody, type SearchFetch, stage, streamDeckMock, viewerBody } from "./test-support";

vi.mock("@elgato/streamdeck", async () => (await import("./test-support")).streamDeckMock);

function createView(isAnimating: boolean, choices: AccountChoice[] = ["all"]) {
  return { shownChoices: () => choices, isAnimating: () => isAnimating, redraw: vi.fn(async () => {}) } satisfies StatusView;
}

const { setGlobalSettings, onDidReceiveGlobalSettings } = streamDeckMock.default.settings;
const TOKEN = "ghp_secret";
const BITBUCKET_TOKEN = "ATATT_secret";
const BOTH_TOKENS = { githubToken: TOKEN, bitbucketToken: BITBUCKET_TOKEN };
const BITBUCKET_API_HOST = "api.bitbucket.org";
const BITBUCKET_DASHBOARD_URL = "https://bitbucket.org/dashboard/pullrequests";
const BITBUCKET_LIST_PATH = /^\/2\.0\/workspaces\/([^/]+)\/pullrequests\//;
const GITHUB_REPOS_URL = "https://api.github.com/repos/";
const JIRA_SITES = { "acme.atlassian.net": "cloud-1" };
const RETRY_AFTER_SECONDS = 600;

function savedSettings(call = -1) {
  return setGlobalSettings.mock.calls.at(call)?.[0] as Record<string, unknown>;
}

const NEW_REPO_PR = prNode({ repository: { name: "mobile-app", owner: { login: "acme" } } });
const FAILED_NODE = prNode({
  statusCheckRollup: {
    state: "FAILURE",
    contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 9 }, { state: "FAILURE", count: 1 }], statusContextCountsByState: [] },
  },
});
const BITBUCKET_PR = bitbucketPullRequest({
  number: 77,
  title: "XYZ-77 Checkout: saved cards",
  url: "https://bitbucket.org/acme/webshop/pull-requests/77",
  createdAt: "2026-11-12T10:00:00Z",
  sourceBranch: "XYZ-77-saved-cards",
  repository: "webshop",
});
// The title names XYZ-77. The branch names no ticket, so the project XYZ must come from elsewhere.
const BITBUCKET_TITLE_TICKET_PR = { ...BITBUCKET_PR, sourceBranch: "saved-cards" };
const XYZ_BRANCH_NODE = prNode({ headRefName: "XYZ-5-saved-cards" });
const UNAUTHORIZED = () => json(401, { type: "error", error: { message: "Token is invalid" } });
const GITHUB_UNAUTHORIZED = () => json(401, { message: "Bad credentials" });

let searchFetch: Mock<SearchFetch>;

function prsOf(state: ListState): PullRequest[] {
  return state.kind === "ready" ? state.prs : [];
}

function hostsAndNumbers(state: ListState): [string, number][] {
  return prsOf(state).map((pr) => [pr.host, pr.number]);
}

// The fake GitHub answers each search with the nodes, and each repo with the default branch main.
function githubAnswers(nodes: object[], issueCount = nodes.length): SearchFetch {
  return (url) => (url.startsWith(GITHUB_REPOS_URL) ? json(200, { default_branch: "main" }) : json(200, searchBody(nodes, issueCount)));
}

// The fake Bitbucket lists the pull requests in each workspace, has the default branch main, and has no review request.
function bitbucketAnswers(prs: PullRequest[], size = prs.length): OtherFetch {
  return (url) => {
    if (isRepositoryUrl(url)) return json(200, repositoryBody("main"));
    if (isRepositoryListUrl(url)) return json(200, repositoriesBody(["webshop"]));
    if (isReviewListUrl(url)) return json(200, reviewListBody([]));
    return json(200, listBody(prs, size));
  };
}

// Jira knows the projects ABC and XYZ and resolves no ticket. Each bulk call adds its tickets to bulkTickets.
function withJira(other: SearchFetch, bulkTickets: string[][] = []): SearchFetch {
  return (url, init) => {
    if (url.endsWith("/issue/bulkfetch")) {
      bulkTickets.push(JSON.parse(String(init.body)).issueIdsOrKeys);
      return json(200, { issues: [] });
    }
    if (url.includes("/project/search")) return json(200, { values: [{ key: "ABC" }, { key: "XYZ" }], isLast: true });
    if (url.endsWith("/statuscategory")) return json(200, []);
    return other(url, init);
  };
}

function stubHosts(github: SearchFetch, bitbucket: OtherFetch, options: HostsOptions = {}): Mock<OtherFetch> {
  const fetchSpy = vi.fn<OtherFetch>(hostsFetch(github, bitbucket, options));
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

function bitbucketCallCount(fetchSpy: Mock<OtherFetch>): number {
  return fetchSpy.mock.calls.filter(([url]) => new URL(url).host === BITBUCKET_API_HOST).length;
}

async function startWith(settings: object, view: StatusView = createView(false), { showsReviews = false } = {}): Promise<PrStatus> {
  stage.globalSettings = settings;
  const status = new PrStatus();
  status.addView(view);
  if (showsReviews) status.addReviewView(view);
  status.keysChanged();
  await status.start();
  await vi.advanceTimersByTimeAsync(0);
  return status;
}

async function startStatus(settings: object, pr: object = NEW_REPO_PR, view = createView(false)) {
  searchFetch = vi.fn<SearchFetch>(async () => json(200, searchBody([pr])));
  vi.stubGlobal("fetch", githubFetch(searchFetch));
  return startWith(settings, view);
}

function receiveSettings(settings: object): void {
  const [listener] = onDidReceiveGlobalSettings.mock.lastCall ?? [];
  (listener as (ev: { settings: object }) => void)({ settings });
}

beforeEach(() => {
  vi.useFakeTimers();
  setGlobalSettings.mockClear();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a view that fails to redraw stops neither the other views nor the animation", async () => {
  const status = new PrStatus();
  const failing = createView(false);
  failing.redraw.mockRejectedValue(new Error("Stream Deck is not connected"));
  const animating = createView(true);
  status.addView(failing);
  status.addView(animating);
  await status.redrawAll();
  expect(animating.redraw).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(FRAME_MS);
  expect(status.frame).toBe(1);
});

test("a new repo gets a free colour that is saved", async () => {
  await startStatus({ githubToken: TOKEN });
  expect(setGlobalSettings).toHaveBeenCalledTimes(1);
  expect(savedSettings()).toMatchObject({ githubToken: TOKEN, repoColors: { "mobile-app": "#a3e635" } });
});

test("a saved colour survives a restart", async () => {
  const status = await startStatus({ githubToken: TOKEN, repoColors: { billing: "#38bdf8" } }, prNode());
  const [pr] = prsOf(status.listState("mine", "all"));
  expect(status.viewOf(pr, "all").repoColor).toBe("#38bdf8");
});

test("a failed settings write is logged without the token and does not stop the redraw", async () => {
  const warn = streamDeckMock.default.logger.warn;
  warn.mockClear();
  const view = createView(false);
  const status = await startStatus({ githubToken: TOKEN }, prNode(), view);
  view.redraw.mockClear();
  setGlobalSettings.mockRejectedValueOnce(new Error("Stream Deck is not connected"));
  await status.setRepoColor("billing", "#38bdf8");
  await vi.advanceTimersByTimeAsync(0);
  expect(warn).toHaveBeenCalledWith("Settings save failed: Stream Deck is not connected");
  expect(warn.mock.calls.flat().join(" ")).not.toContain(TOKEN);
  expect(view.redraw).toHaveBeenCalledTimes(1);
});

test("the account view has a part for each host in order, and a host without a token has no sources", async () => {
  const status = await startStatus({ githubToken: TOKEN });
  const { hosts } = status.accountView();
  expect(hosts.map(({ host, name }) => [host, name])).toEqual([
    ["github", "GitHub"],
    ["bitbucket", "Bitbucket"],
  ]);
  expect(hosts[1]).toMatchObject({ token: { kind: "noToken" }, sources: [], updatedMs: null });
});

test.each([
  { sources: "one hidden owner", organizations: [], ownerChoices: {}, hasSourceChoice: true },
  { sources: "one shown owner", organizations: [], ownerChoices: { Nocture: true }, hasSourceChoice: false },
  { sources: "two shown owners", organizations: ["acme"], ownerChoices: { Nocture: true }, hasSourceChoice: true },
])("the account view tells whether Show PRs from has something to pick: $sources", async ({ organizations, ownerChoices, hasSourceChoice }) => {
  const otherFetch = githubFetch(async () => json(200, searchBody([])));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const isViewerQuery = init.body !== undefined && JSON.parse(String(init.body)).query === VIEWER_QUERY;
    return isViewerQuery ? json(200, viewerBody("Nocture", organizations)) : otherFetch(url, init);
  });
  const status = await startWith({ githubToken: TOKEN, ownerChoices });
  expect(status.accountView().hasSourceChoice).toBe(hasSourceChoice);
});

test("the settings page can hide an owner, which is saved and leaves the search", async () => {
  const status = await startStatus({ githubToken: TOKEN, ownerChoices: { Old: true } });
  expect(status.accountView().hosts[0].sources.map(({ label }) => label)).toEqual(["Nocture (your own repos)", "acme", "Old"]);
  setGlobalSettings.mockClear();
  await status.setSourceShown("github", "acme", false);
  await vi.advanceTimersByTimeAsync(0);
  expect(savedSettings()).toMatchObject({ ownerChoices: { Old: true, acme: false } });
  const { search } = JSON.parse(String(searchFetch.mock.lastCall?.[1].body)).variables;
  expect(search).toBe(`${MY_PRS_SEARCH} -user:Nocture -user:acme`);
});

test("the settings page can hide a Bitbucket workspace, which is saved and leaves the list calls", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([]));
  stubHosts(githubAnswers([]), bitbucket, { workspaces: ["acme", "billing"] });
  const status = await startWith(BOTH_TOKENS);
  setGlobalSettings.mockClear();
  bitbucket.mockClear();
  await status.setSourceShown("bitbucket", "billing", false);
  await vi.advanceTimersByTimeAsync(0);
  expect(savedSettings()).toMatchObject({ workspaceChoices: { billing: false } });
  const listedWorkspaces = bitbucket.mock.calls.map(([url]) => BITBUCKET_LIST_PATH.exec(new URL(url).pathname)?.[1]).filter((workspace) => workspace !== undefined);
  expect(listedWorkspaces).toEqual(["acme"]);
});

test("the account shows a token that the PR search refused after the token check passed", async () => {
  const status = await startStatus({ githubToken: TOKEN });
  expect(status.accountView().hosts[0].token.kind).toBe("connected");
  searchFetch.mockResolvedValue(json(401, { message: "Bad credentials" }));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(status.accountView().hosts[0].token).toEqual({ kind: "refused", message: "GitHub refused the token." });
});

test("an owner choice for an unknown owner writes nothing", async () => {
  const status = await startStatus({ githubToken: TOKEN });
  setGlobalSettings.mockClear();
  await status.setSourceShown("github", "stranger", true);
  expect(setGlobalSettings).not.toHaveBeenCalled();
});

test.each([
  ["changes asked", { reviewDecision: "CHANGES_REQUESTED" }],
  ["behind main", { reviewDecision: "APPROVED", mergeStateStatus: "BEHIND" }],
  ["conflicts", { reviewDecision: "APPROVED", mergeStateStatus: "DIRTY" }],
])("a notice replaces the review problem: %s", async (problem, review) => {
  const status = await startStatus({ githubToken: TOKEN }, prNode(review));
  const [pr] = prsOf(status.listState("mine", "all"));
  expect(status.viewOf(pr, "all").problem).toBe(problem);
  searchFetch.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(status.viewOf(pr, "all").problem).toBe("offline 2m");
});

test("an offline notice of one host shows on the pull requests of that host only", async () => {
  const github = vi.fn(githubAnswers([prNode()]));
  stubHosts(github, bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith(BOTH_TOKENS);
  github.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  const prs = prsOf(status.listState("mine", "all"));
  expect(prs.map((pr) => [pr.host, status.viewOf(pr, "all").problem])).toEqual([
    ["bitbucket", null],
    ["github", "offline 2m"],
  ]);
});

test("a page of keys that appears at once is drawn once", async () => {
  const view = createView(false);
  const status = new PrStatus();
  status.addView(view);
  status.keysChanged();
  status.keysChanged();
  status.keysChanged();
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS - 1);
  expect(view.redraw).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(view.redraw).toHaveBeenCalledTimes(1);
});

test("the Deploy list holds approved PRs into the default branch", async () => {
  const approved = { reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" };
  const intoMaster = prNode({ ...approved, number: 1, baseRefName: "master" });
  const intoMain = prNode({ ...approved, number: 2, baseRefName: "main" });
  vi.stubGlobal(
    "fetch",
    githubFetch((url) => (url.startsWith(GITHUB_REPOS_URL) ? json(200, { default_branch: "master" }) : json(200, searchBody([intoMaster, intoMain])))),
  );
  const status = await startWith({ githubToken: TOKEN });
  expect(prsOf(status.listState("deploy", "all")).map((pr) => pr.number)).toEqual([1]);
});

test("My PRs for all accounts holds the pull requests of both hosts, newest created first, and the sum of their counts", async () => {
  stubHosts(githubAnswers([prNode()], 7), bitbucketAnswers([BITBUCKET_PR], 3));
  const status = await startWith(BOTH_TOKENS);
  const state = status.listState("mine", "all");
  expect(state).toMatchObject({ kind: "ready", totalCount: 10, notices: [] });
  expect(hostsAndNumbers(state)).toEqual([
    ["bitbucket", 77],
    ["github", 10342],
  ]);
});

test("Deploy for all accounts puts a ready Bitbucket pull request before a newer GitHub one that is behind", async () => {
  const behind = prNode({ reviewDecision: "APPROVED", mergeStateStatus: "BEHIND", createdAt: "2026-11-20T10:00:00Z" });
  const ready = { ...BITBUCKET_PR, reviewDecision: "APPROVED", mergeStateStatus: "CLEAN", rollupState: "SUCCESS", finishedChecks: 10 } as const;
  stubHosts(githubAnswers([behind]), bitbucketAnswers([ready]));
  const status = await startWith(BOTH_TOKENS);
  expect(hostsAndNumbers(status.listState("deploy", "all"))).toEqual([
    ["bitbucket", 77],
    ["github", 10342],
  ]);
});

test("with only a GitHub token, My PRs for all accounts is the GitHub list without a notice, and Bitbucket gets no call", async () => {
  const fetchSpy = stubHosts(githubAnswers([prNode()]), bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith({ githubToken: TOKEN }, createView(false), { showsReviews: true });
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  expect(status.listState("mine", "all")).toEqual({
    kind: "ready",
    prs: [expect.objectContaining({ host: "github", number: 10342 })],
    totalCount: 1,
    notices: [],
  });
  expect(bitbucketCallCount(fetchSpy)).toBe(0);
});

test("a key for Bitbucket without a Bitbucket token shows the missing token of Bitbucket", async () => {
  stubHosts(githubAnswers([prNode()]), bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith({ githubToken: TOKEN });
  expect(status.listState("mine", "bitbucket")).toEqual({ kind: "token", host: "bitbucket", face: "missing" });
});

test("without a token, a key for all accounts shows the missing token of no host", async () => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith({});
  expect(status.listState("mine", "all")).toEqual({ kind: "token", host: null, face: "missing" });
});

test.each([
  ["both tokens", BOTH_TOKENS, ["github", "bitbucket"], null],
  ["only a Bitbucket token", { bitbucketToken: BITBUCKET_TOKEN }, ["bitbucket"], "bitbucket"],
  ["no token", {}, [], null],
])("with %s, the set-up hosts give the cap of a key for all accounts", async (_, settings, hosts, cap) => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith(settings);
  expect({ hosts: status.setUpHosts(), cap: status.capFor("all") }).toEqual({ hosts, cap });
});

test.each([
  ["both tokens and all accounts", BOTH_TOKENS, "all", ["GitHub", "Bitbucket", null]],
  ["both tokens and GitHub", BOTH_TOKENS, "github", [null, null, null]],
  ["only a GitHub token and all accounts", { githubToken: TOKEN }, "all", [null, "Bitbucket", null]],
  ["only a GitHub token and Bitbucket", { githubToken: TOKEN }, "bitbucket", [null, "Bitbucket", null]],
] as const)("with %s, a face names a host on a mixed key, or when the host is not set up", async (_, settings, choice, names) => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith(settings);
  expect([status.hostNameOf("github", choice), status.hostNameOf("bitbucket", choice), status.hostNameOf(null, choice)]).toEqual(names);
});

test.each([
  ["both tokens and all accounts", BOTH_TOKENS, "all", ["bitbucket", "github"]],
  ["both tokens and GitHub", BOTH_TOKENS, "github", [null]],
  ["only a GitHub token and all accounts", { githubToken: TOKEN }, "all", [null]],
] as const)("with %s, a pull request key has the chip of its host only in a mixed list", async (_, settings, choice, chips) => {
  stubHosts(githubAnswers([prNode()]), bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith(settings);
  expect(prsOf(status.listState("mine", choice)).map((pr) => status.viewOf(pr, choice).hostChip)).toEqual(chips);
});

test("a key for one host has the cap of that host, also before its token is added", async () => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith({ githubToken: TOKEN });
  expect([status.capFor("github"), status.capFor("bitbucket")]).toEqual(["github", "bitbucket"]);
});

test.each([
  ["both tokens and all accounts", BOTH_TOKENS, "all", [REVIEW_REQUESTS_URL, BITBUCKET_DASHBOARD_URL]],
  ["both tokens and Bitbucket", BOTH_TOKENS, "bitbucket", [BITBUCKET_DASHBOARD_URL]],
  ["no token and all accounts", {}, "all", []],
] as const)("with %s, the Review list opens one page per set-up host", async (_, settings, choice, urls) => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith(settings);
  expect(status.listUrls("review", choice)).toEqual(urls);
});

test.each([
  ["a token face without a host", null, "missing", TOKENS_DOC_URL],
  ["an expired Bitbucket token face", "bitbucket", "expired", BITBUCKET_TOKEN_PAGE_URL],
] as const)("%s opens its token page", (_, host, face, url) => {
  expect(new PrStatus().tokenPageOf(host, face)).toBe(url);
});

test("a 401 of Bitbucket after a good poll leaves the GitHub list as it was, and all accounts show the Bitbucket token notice", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(githubAnswers([prNode()]), bitbucket);
  const status = await startWith(BOTH_TOKENS);
  const githubBefore = status.listState("mine", "github");
  expect(hostsAndNumbers(githubBefore)).toEqual([["github", 10342]]);
  bitbucket.mockImplementation(UNAUTHORIZED);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(status.listState("mine", "github")).toEqual(githubBefore);
  expect(status.listState("mine", "all")).toEqual({
    kind: "ready",
    prs: prsOf(githubBefore),
    totalCount: 1,
    notices: [{ host: "bitbucket", kind: "token", face: "expired" }],
  });
});

test("the same owner, repo and number on both hosts are two pull requests, and a failed pipeline pulses only its own", async () => {
  const passing = bitbucketPullRequest({ rollupState: "SUCCESS", finishedChecks: 10 });
  const failed = bitbucketPullRequest({ rollupState: "FAILURE" });
  const bitbucket = vi.fn(bitbucketAnswers([passing]));
  stubHosts(githubAnswers([FAILED_NODE]), bitbucket);
  const status = await startWith(BOTH_TOKENS);
  await vi.advanceTimersByTimeAsync(PULSE_MS - POLL_INTERVAL_MS);
  bitbucket.mockImplementation(bitbucketAnswers([failed]));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  const prs = prsOf(status.listState("mine", "all"));
  expect(prs.map((pr) => [pr.host, pr.owner, pr.repository, pr.number, status.isPulsing(pr)])).toEqual([
    ["github", "acme", "billing", 10342, false],
    ["bitbucket", "acme", "billing", 10342, true],
  ]);
});

test("a failed GitHub pull request does not pulse again after a GitHub token problem while Bitbucket kept polling", async () => {
  const github = vi.fn(githubAnswers([FAILED_NODE]));
  stubHosts(github, bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith(BOTH_TOKENS);
  const [failed] = prsOf(status.listState("mine", "github"));
  expect(status.isPulsing(failed)).toBe(true);
  github.mockImplementation(GITHUB_UNAUTHORIZED);
  await vi.advanceTimersByTimeAsync(PULSE_MS);
  expect(status.listState("mine", "github")).toEqual({ kind: "token", host: "github", face: "expired" });
  github.mockImplementation(githubAnswers([FAILED_NODE]));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  const prs = prsOf(status.listState("mine", "github"));
  expect(prs.map((pr) => [pr.number, status.isPulsing(pr)])).toEqual([[10342, false]]);
});

test("a project of the GitHub branches still names the ticket of a Bitbucket pull request while GitHub has a token problem", async () => {
  const github = vi.fn(githubAnswers([XYZ_BRANCH_NODE]));
  stubHosts(github, bitbucketAnswers([BITBUCKET_TITLE_TICKET_PR]));
  const status = await startWith(BOTH_TOKENS);
  github.mockImplementation(GITHUB_UNAUTHORIZED);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(status.listState("mine", "github")).toEqual({ kind: "token", host: "github", face: "expired" });
  const [pr] = prsOf(status.listState("mine", "bitbucket"));
  expect(status.viewOf(pr, "bitbucket").label).toBe("XYZ-77");
});

test("the branches of a removed GitHub token no longer name the ticket of a Bitbucket pull request", async () => {
  stubHosts(githubAnswers([XYZ_BRANCH_NODE]), bitbucketAnswers([BITBUCKET_TITLE_TICKET_PR]));
  const status = await startWith(BOTH_TOKENS);
  const [pr] = prsOf(status.listState("mine", "bitbucket"));
  expect(status.viewOf(pr, "bitbucket").label).toBe("XYZ-77");
  receiveSettings({ ...BOTH_TOKENS, githubToken: "" });
  expect(status.viewOf(pr, "bitbucket").label).toBe("#77");
});

test("a Bitbucket pause leaves GitHub updating every 60 s, and all accounts show the pause of Bitbucket", async () => {
  const github = vi.fn(githubAnswers([prNode()]));
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(github, bitbucket);
  const status = await startWith(BOTH_TOKENS);
  const firstPollMs = Date.now();
  github.mockImplementation(githubAnswers([prNode({ number: 10343, createdAt: "2026-11-13T10:00:00Z" }), prNode()]));
  bitbucket.mockImplementation(() => json(429, {}, { "Retry-After": String(RETRY_AFTER_SECONDS) }));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  const state = status.listState("mine", "all");
  expect(hostsAndNumbers(state)).toEqual([
    ["github", 10343],
    ["bitbucket", 77],
    ["github", 10342],
  ]);
  const pausedUntilMs = firstPollMs + POLL_INTERVAL_MS + RETRY_AFTER_SECONDS * 1_000;
  expect(state).toMatchObject({ notices: [{ host: "bitbucket", kind: "paused", untilMs: pausedUntilMs, updatedMs: firstPollMs }] });
});

test("an emptied Bitbucket token takes its pull requests out of the lists at once, and Bitbucket gets no more calls", async () => {
  const fetchSpy = stubHosts(githubAnswers([prNode()]), bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith(BOTH_TOKENS, createView(false), { showsReviews: true });
  expect(hostsAndNumbers(status.listState("mine", "all"))).toEqual([
    ["bitbucket", 77],
    ["github", 10342],
  ]);
  receiveSettings({ ...BOTH_TOKENS, bitbucketToken: " " });
  expect(status.listState("mine", "all")).toEqual({
    kind: "ready",
    prs: [expect.objectContaining({ host: "github", number: 10342 })],
    totalCount: 1,
    notices: [],
  });
  const callsBefore = bitbucketCallCount(fetchSpy);
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  expect(bitbucketCallCount(fetchSpy)).toBe(callsBefore);
});

// The token check of each set-up account still asks Bitbucket. The fake answers it, so `bitbucket` sees only the reads.
test("a view for GitHub reads no pull request from Bitbucket, although a Bitbucket token is set", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(githubAnswers([prNode()]), bitbucket);
  const status = await startWith(BOTH_TOKENS, createView(false, ["github"]), { showsReviews: true });
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  expect(hostsAndNumbers(status.listState("mine", "github"))).toEqual([["github", 10342]]);
  expect(bitbucket).not.toHaveBeenCalled();
});

test("a Review view for GitHub starts no Bitbucket review scan, while a view for all accounts polls Bitbucket", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(githubAnswers([prNode()]), bitbucket);
  const status = await startWith(BOTH_TOKENS);
  const githubReviews = createView(false, ["github"]);
  status.addView(githubReviews);
  status.addReviewView(githubReviews);
  status.keysChanged();
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  const paths = bitbucket.mock.calls.map(([url]) => new URL(url).pathname);
  expect(paths.some((path) => BITBUCKET_LIST_PATH.test(path))).toBe(true);
  expect(bitbucket.mock.calls.filter(([url]) => isRepositoryListUrl(url) || isReviewListUrl(url))).toEqual([]);
});

test("a view for Bitbucket without a Bitbucket token reads no pull request from either host", async () => {
  const github = vi.fn(githubAnswers([prNode()]));
  const fetchSpy = stubHosts(github, bitbucketAnswers([BITBUCKET_PR]));
  await startWith({ githubToken: TOKEN }, createView(false, ["bitbucket"]), { showsReviews: true });
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  expect(github).not.toHaveBeenCalled();
  expect(bitbucketCallCount(fetchSpy)).toBe(0);
});

test("a Bitbucket token added while a key for all accounts is visible starts the Bitbucket polls", async () => {
  stubHosts(githubAnswers([prNode()]), bitbucketAnswers([BITBUCKET_PR]));
  const status = await startWith({ githubToken: TOKEN });
  // A key that appears after the settings load sees Bitbucket without a token.
  status.keysChanged();
  receiveSettings(BOTH_TOKENS);
  await vi.advanceTimersByTimeAsync(0);
  expect(hostsAndNumbers(status.listState("mine", "all"))).toEqual([
    ["bitbucket", 77],
    ["github", 10342],
  ]);
});

test("a follow key takes the choice that the last pressed summary key of its deck had for the list", async () => {
  stubHosts(githubAnswers([]), bitbucketAnswers([]));
  const status = await startWith(BOTH_TOKENS);
  expect(status.accountFor("follow", "deck-1", "mine")).toBe("all");
  status.rememberOpened("deck-1", "mine", "github");
  expect([status.accountFor("follow", "deck-1", "mine"), status.accountFor("follow", "deck-2", "mine")]).toEqual(["github", "all"]);
});

test("a remembered GitHub choice stops the Bitbucket polls of a follow view", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(githubAnswers([prNode()]), bitbucket);
  stage.globalSettings = BOTH_TOKENS;
  const status = new PrStatus();
  status.addView({ ...createView(false), shownChoices: () => [status.accountFor("follow", "deck-1", "mine")] });
  status.keysChanged();
  await status.start();
  await vi.advanceTimersByTimeAsync(0);
  status.rememberOpened("deck-1", "mine", "github");
  bitbucket.mockClear();
  await vi.advanceTimersByTimeAsync(2 * MIN_SCAN_INTERVAL_MS);
  expect(bitbucket).not.toHaveBeenCalled();
});

test("a host that no key shows gets no repository call", async () => {
  const approved = { ...BITBUCKET_PR, reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" } as const;
  const bitbucketList = bitbucketAnswers([approved]);
  // The default branch lookup fails, so it is due again after DEFAULT_BRANCH_RETRY_MS.
  const bitbucket = vi.fn<OtherFetch>((url, init) => (isRepositoryUrl(url) ? json(500, {}) : bitbucketList(url, init)));
  stubHosts(githubAnswers([prNode()]), bitbucket);
  let choices: AccountChoice[] = ["all"];
  const status = await startWith(BOTH_TOKENS, { ...createView(false), shownChoices: () => choices });
  expect(bitbucket.mock.calls.some(([url]) => isRepositoryUrl(url))).toBe(true);
  choices = ["github"];
  status.keysChanged();
  bitbucket.mockClear();
  await vi.advanceTimersByTimeAsync(DEFAULT_BRANCH_RETRY_MS + POLL_INTERVAL_MS);
  expect(bitbucket.mock.calls.filter(([url]) => isRepositoryUrl(url))).toEqual([]);
});

test("with only the two tokens, a resolved Jira ticket redraws the keys with the tick", async () => {
  const closed = { key: "ABC-20415", fields: { status: { name: "Closed", statusCategory: { key: "done" } } } };
  vi.stubGlobal(
    "fetch",
    githubFetch(
      (url) => {
        if (url.endsWith("/issue/bulkfetch")) return json(200, { issues: [closed] });
        if (url.includes("/project/search")) return json(200, { values: [{ key: "ABC" }], isLast: true });
        if (url.endsWith("/statuscategory")) return json(200, []);
        return json(200, searchBody([prNode()]));
      },
      { jiraSites: JIRA_SITES },
    ),
  );
  stage.globalSettings = { githubToken: TOKEN, jiraToken: "jira-secret" };
  const status = new PrStatus();
  const resolvedAtRedraw: boolean[] = [];
  const view = createView(false);
  view.redraw.mockImplementation(async () => {
    const [pr] = prsOf(status.listState("mine", "all"));
    if (pr !== undefined) resolvedAtRedraw.push(status.viewOf(pr, "all").isTicketResolved);
  });
  status.addView(view);
  status.keysChanged();
  await status.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(resolvedAtRedraw[0]).toBe(false);
  expect(resolvedAtRedraw.at(-1)).toBe(true);
});

test("a Jira token that Jira refuses after its check shows as refused, and Jira gets no more status calls", async () => {
  const otherFetch = vi.fn<SearchFetch>((url) => {
    if (url.endsWith("/issue/bulkfetch")) return json(401, {});
    if (url.includes("/project/search")) return json(200, { values: [{ key: "ABC" }], isLast: true });
    if (url.endsWith("/statuscategory")) return json(200, []);
    return json(200, searchBody([prNode()]));
  });
  vi.stubGlobal("fetch", githubFetch(otherFetch, { jiraSites: JIRA_SITES }));
  const status = await startWith({ githubToken: TOKEN, jiraToken: "jira-secret" });
  await vi.advanceTimersByTimeAsync(JIRA_INTERVAL_MS);
  expect(status.accountView().jira).toEqual({ kind: "refused", host: "acme.atlassian.net", isTyped: false, reason: "expired" });
  expect(otherFetch.mock.calls.filter(([url]) => url.endsWith("/issue/bulkfetch"))).toHaveLength(1);
});

test("a review request gets the Jira tick and a colour for its repo", async () => {
  const toReview = prNode({ number: 77, title: "XYZ-77 Their change", repository: { name: "shop", owner: { login: "acme" } } });
  const closed = { key: "XYZ-77", fields: { status: { name: "Closed", statusCategory: { key: "done" } } } };
  vi.stubGlobal(
    "fetch",
    githubFetch(
      (url, init) => {
        if (url.endsWith("/issue/bulkfetch")) {
          const { issueIdsOrKeys } = JSON.parse(String(init.body)) as { issueIdsOrKeys: string[] };
          return json(200, { issues: issueIdsOrKeys.includes(closed.key) ? [closed] : [] });
        }
        if (url.includes("/project/search")) return json(200, { values: [{ key: "ABC" }, { key: "XYZ" }], isLast: true });
        if (url.endsWith("/statuscategory")) return json(200, []);
        const search: string = JSON.parse(String(init.body)).variables?.search ?? "";
        return json(200, searchBody(search.startsWith(REVIEW_SEARCH) ? [toReview] : [prNode()]));
      },
      { jiraSites: JIRA_SITES },
    ),
  );
  const status = await startWith({ githubToken: TOKEN, jiraToken: "jira-secret" }, createView(false), { showsReviews: true });
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  // The review ticket is new after the first Jira call, so Jira is asked again after the wait for new tickets.
  await vi.advanceTimersByTimeAsync(JIRA_NEW_TICKET_WAIT_MS);
  const [pr] = prsOf(status.listState("review", "all"));
  expect(status.viewOf(pr, "all").isTicketResolved).toBe(true);
  expect(Object.keys(savedSettings().repoColors as object)).toContain("shop");
});

test("the tickets of both hosts go out in one Jira call", async () => {
  const bulkTickets: string[][] = [];
  stubHosts(withJira(githubAnswers([prNode()]), bulkTickets), bitbucketAnswers([BITBUCKET_PR]), { jiraSites: JIRA_SITES });
  await startWith({ ...BOTH_TOKENS, jiraToken: "jira-secret" });
  await vi.advanceTimersByTimeAsync(JIRA_NEW_TICKET_WAIT_MS);
  expect(bulkTickets.at(-1)).toEqual(["ABC-20415", "XYZ-77"]);
});

test("a Jira site found through Bitbucket stays connected after Bitbucket refuses its token", async () => {
  const bitbucket = vi.fn(bitbucketAnswers([BITBUCKET_PR]));
  stubHosts(withJira(githubAnswers([prNode()])), bitbucket, { workspaces: ["webshop"], jiraSites: { "webshop.atlassian.net": "cloud-1" } });
  const status = await startWith({ ...BOTH_TOKENS, jiraToken: "jira-secret" });
  expect(status.accountView().jira).toEqual({ kind: "connected", host: "webshop.atlassian.net", isTyped: false });
  bitbucket.mockImplementation(UNAUTHORIZED);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(status.listState("mine", "bitbucket")).toEqual({ kind: "token", host: "bitbucket", face: "expired" });
  expect(status.accountView().jira.kind).toBe("connected");
});
