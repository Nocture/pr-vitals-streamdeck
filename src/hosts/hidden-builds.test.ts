import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MyPullRequests } from "../github/types";
import { json, pullRequest, streamDeckMock } from "../test-support";
import { HiddenBuilds, MAX_BUILD_AGE_MS } from "./hidden-builds";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const TOKEN = "ghp_secret";
const NOW_MS = Date.parse("2026-11-11T12:00:00Z");
const GRAPHQL_URL = "https://api.github.com/graphql";
const green = pullRequest({ rollupState: "SUCCESS", finishedChecks: 5, totalChecks: 5 });

const status = (state: string, job: string, atMs = NOW_MS) => ({
  context: "ci/build",
  state,
  target_url: `https://ci.example.com/${job}/7`,
  created_at: new Date(atMs).toISOString(),
});
// The newest first, as GitHub lists them.
const HIDDEN_BUILD = [status("success", "fast"), status("pending", "slow"), status("pending", "fast")];
const ALL_ENDED = [status("success", "slow"), ...HIDDEN_BUILD];

const found = (prs = [green]): MyPullRequests => ({
  prs,
  totalCount: prs.length,
  greenWithStatuses: prs.map((pr) => ({ nodeId: `PR_${pr.number}`, pr })),
});

const answerStatusIds = vi.fn<(nodeIds: string[]) => Response>();
const answerHistory = vi.fn<(url: string) => Response>();
const statusIds = (...ids: string[]) => (nodeIds: string[]) =>
  json(200, {
    data: { nodes: nodeIds.map((id) => ({ id, commits: { nodes: [{ commit: { oid: "abc123", status: { contexts: ids.map((contextId) => ({ id: contextId })) } } }] } })) },
  });

let hiddenBuilds: HiddenBuilds;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW_MS });
  streamDeckMock.default.logger.warn.mockClear();
  answerStatusIds.mockReset().mockImplementation(statusIds("SC_1"));
  answerHistory.mockReset().mockImplementation(() => json(200, HIDDEN_BUILD));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
    url === GRAPHQL_URL ? answerStatusIds(JSON.parse(String(init.body)).variables.ids) : answerHistory(url),
  );
  hiddenBuilds = new HiddenBuilds();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a green pull request with an open build is running, with one more check", async () => {
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([{ ...green, rollupState: "PENDING", finishedChecks: 5, totalChecks: 6 }]);
});

test("a green pull request without an open build stays green", async () => {
  answerHistory.mockImplementation(() => json(200, ALL_ENDED));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
});

test("asks nothing when no pull request is green with commit statuses", async () => {
  const running = pullRequest();
  expect(await hiddenBuilds.reveal(TOKEN, { prs: [running], totalCount: 1, greenWithStatuses: [] })).toEqual([running]);
  expect(answerStatusIds).not.toHaveBeenCalled();
});

test("reads the history again only when a status changed", async () => {
  await hiddenBuilds.reveal(TOKEN, found());
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
  expect(answerHistory).toHaveBeenCalledTimes(1);
  answerStatusIds.mockImplementation(statusIds("SC_2"));
  answerHistory.mockImplementation(() => json(200, ALL_ENDED));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  expect(answerHistory).toHaveBeenCalledTimes(2);
});

test("a build without an update for 6 hours does not count", async () => {
  await hiddenBuilds.reveal(TOKEN, found());
  vi.setSystemTime(NOW_MS + MAX_BUILD_AGE_MS - 1);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
  vi.setSystemTime(NOW_MS + MAX_BUILD_AGE_MS);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
});

test("the last known answer counts while GitHub does not answer", async () => {
  await hiddenBuilds.reveal(TOKEN, found());
  answerStatusIds.mockImplementation(() => json(502, {}));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("a failed history read keeps GitHub's state and is tried again at the next poll", async () => {
  answerHistory.mockImplementationOnce(() => json(502, {}));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("a repo that refuses its history does not stop the others, and is not asked again", async () => {
  const other = { ...green, number: 7, repository: "webshop" };
  answerHistory.mockImplementation((url) => (url.includes("/webshop/") ? json(404, {}) : json(200, HIDDEN_BUILD)));
  for (let poll = 1; poll <= 2; poll += 1) {
    expect(await hiddenBuilds.reveal(TOKEN, found([other, green]))).toMatchObject([{ rollupState: "SUCCESS" }, { rollupState: "PENDING" }]);
  }
  expect(answerHistory).toHaveBeenCalledTimes(2);
});

test("a token that cannot read commits is asked again only after an hour", async () => {
  answerStatusIds.mockImplementation(() => json(200, { errors: [{ type: "FORBIDDEN", message: "Resource not accessible" }] }));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  vi.setSystemTime(NOW_MS + 3_599_999);
  await hiddenBuilds.reveal(TOKEN, found());
  expect(answerStatusIds).toHaveBeenCalledTimes(1);
  vi.setSystemTime(NOW_MS + 3_600_000);
  await hiddenBuilds.reveal(TOKEN, found());
  expect(answerStatusIds).toHaveBeenCalledTimes(2);
});

test("a rate limit pauses the reads until its reset", async () => {
  answerHistory.mockImplementationOnce(() => new Response("{}", { status: 429, headers: { "Retry-After": "90" } }));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  vi.setSystemTime(NOW_MS + 60_000);
  await hiddenBuilds.reveal(TOKEN, found());
  expect(answerStatusIds).toHaveBeenCalledTimes(1);
  vi.setSystemTime(NOW_MS + 90_000);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("reads every history of a long list", async () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ ...green, number: index + 1 }));
  const revealed = await hiddenBuilds.reveal(TOKEN, found(many));
  expect(revealed.filter(({ rollupState }) => rollupState === "PENDING")).toHaveLength(25);
});
