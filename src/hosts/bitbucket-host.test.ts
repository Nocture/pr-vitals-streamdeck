import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import {
  bitbucketFetch,
  bitbucketPullRequest,
  isRepositoryListUrl,
  isRepositoryUrl,
  isReviewListUrl,
  listBody,
  repositoriesBody,
  repositoryBody,
  reviewListBody,
} from "../bitbucket/test-support";
import { json, streamDeckMock } from "../test-support";
import { BitbucketHost } from "./bitbucket-host";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const TOKEN = "ATATT_secret";
const WORKSPACE_SEGMENT = 3; // /2.0/workspaces/<workspace>/pullrequests/<user>
const TOKEN_PAGE = "https://id.atlassian.com/manage-profile/security/api-tokens";
const DASHBOARD = "https://bitbucket.org/dashboard/pullrequests";

let fetchSpy: Mock<(url: string, init: RequestInit) => Response | Promise<Response>>;
let host: BitbucketHost;

function reviewListCount(): number {
  return fetchSpy.mock.calls.filter(([url]) => isReviewListUrl(url)).length;
}

function otherAnswer(url: string): Response {
  if (isRepositoryUrl(url)) return json(200, repositoryBody("master"));
  if (isRepositoryListUrl(url)) return json(200, repositoriesBody(["billing"]));
  if (isReviewListUrl(url)) return json(200, reviewListBody([bitbucketPullRequest({ number: 7 })]));
  const workspace = new URL(url).pathname.split("/")[WORKSPACE_SEGMENT];
  const number = workspace === "acme" ? 1 : 2;
  return json(200, listBody([bitbucketPullRequest({ number, owner: workspace })]));
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchSpy = vi.fn(async (url: string) => otherAnswer(url));
  vi.stubGlobal("fetch", bitbucketFetch(fetchSpy, { workspaces: ["acme", "zeta"] }));
  host = new BitbucketHost(() => {});
});

afterEach(() => {
  host.setVisible(false);
  host.setReviewVisible(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a token and a visible key give the Bitbucket pull requests of every workspace", async () => {
  host.setVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  const { snapshot } = host;
  expect(snapshot.kind).toBe("ready");
  if (snapshot.kind !== "ready") return;
  expect(snapshot.prs.map((pr) => [pr.host, pr.owner, pr.number])).toEqual([
    ["bitbucket", "acme", 1],
    ["bitbucket", "zeta", 2],
  ]);
});

test("no review call goes out while no Review key is visible", async () => {
  host.setVisible(true);
  host.setReviewVisible(false);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(reviewListCount()).toBe(0);
});

test("a visible Review key starts a scan that fills the review snapshot", async () => {
  host.setVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  host.setReviewVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  const { reviewSnapshot } = host;
  expect(reviewSnapshot.kind).toBe("ready");
  if (reviewSnapshot.kind !== "ready") return;
  expect(reviewSnapshot.prs.map((pr) => pr.number)).toEqual([7, 7]);
});

test("a change hook that throws after a review scan is logged, and the scan result stays", async () => {
  const { warn } = streamDeckMock.default.logger;
  warn.mockClear();
  host = new BitbucketHost(() => {
    if (host.reviewSnapshot.kind === "ready") throw new Error("boom");
  });
  host.setVisible(true);
  host.setReviewVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.reviewSnapshot.kind).toBe("ready");
  expect(warn).toHaveBeenCalledWith("PR Vitals redraw failed: boom");
});

test("wake starts a new scan", async () => {
  host.setVisible(true);
  host.setReviewVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(reviewListCount()).toBe(2);
  host.wake();
  await vi.advanceTimersByTimeAsync(0);
  expect(reviewListCount()).toBe(4);
});

test("the sources are the workspaces of the user, with the slug as id and label", async () => {
  host.setVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.sourceOptions()).toEqual([
    { id: "acme", label: "acme", isShown: true },
    { id: "zeta", label: "zeta", isShown: true },
  ]);
});

test("without a token there is no source to show", () => {
  expect(host.sourceOptions()).toEqual([]);
});

test("hiding a workspace removes its pull requests after the next poll", async () => {
  host.setVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  host.setSourceChoices({ acme: false });
  await vi.advanceTimersByTimeAsync(0);
  const { snapshot } = host;
  expect(snapshot.kind).toBe("ready");
  if (snapshot.kind !== "ready") return;
  expect(snapshot.prs.map((pr) => pr.owner)).toEqual(["zeta"]);
});

test("the default branch of a loaded pull request comes from its workspace and repository", async () => {
  host.setToken(TOKEN);
  const pr = bitbucketPullRequest();
  expect(await host.loadDefaultBranches([pr], Date.now())).toBe(true);
  expect(host.defaultBranchOf(pr)).toBe("master");
});

test.each(["mine", "deploy", "review"] as const)("the %s list opens the dashboard of Bitbucket", (list) => {
  expect(host.listUrl(list)).toBe(DASHBOARD);
});

test.each(["missing", "expired", "sso", "noAccess"] as const)("the %s token face opens the Atlassian token page", (face) => {
  expect(host.tokenPageOf(face)).toBe(TOKEN_PAGE);
});
