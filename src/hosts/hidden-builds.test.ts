import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MyPullRequests } from "../github/types";
import { json, pullRequest } from "../test-support";
import { HiddenBuilds, MAX_BUILD_AGE_MS } from "./hidden-builds";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const TOKEN = "ghp_secret";
const NOW_MS = Date.parse("2026-11-11T12:00:00Z");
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

const found = (greenWithStatuses = [green]): MyPullRequests => ({ prs: greenWithStatuses, totalCount: greenWithStatuses.length, greenWithStatuses });

// GitHub: gives the history, or 304 when the ETag of the caller is the one of the history.
const historyAnswer = (statuses: object[], etag: string) => (_url: string, sentEtag?: string) =>
  sentEtag === etag ? new Response(null, { status: 304 }) : json(200, statuses, { ETag: etag });
const answerHistory = vi.fn<(url: string, sentEtag?: string) => Response>();

let hiddenBuilds: HiddenBuilds;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW_MS });
  answerHistory.mockReset().mockImplementation(historyAnswer(HIDDEN_BUILD, "hidden"));
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => answerHistory(url, init.headers["If-None-Match"]));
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
  answerHistory.mockImplementation(historyAnswer(ALL_ENDED, "ended"));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
});

test("asks nothing when no pull request is green with commit statuses", async () => {
  const running = pullRequest();
  expect(await hiddenBuilds.reveal(TOKEN, { prs: [running], totalCount: 1, greenWithStatuses: [] })).toEqual([running]);
  expect(answerHistory).not.toHaveBeenCalled();
});

test("a build stays open while its history does not change, and ends with its result", async () => {
  await hiddenBuilds.reveal(TOKEN, found());
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
  expect(answerHistory.mock.lastCall?.[1]).toBe("hidden");
  answerHistory.mockImplementation(historyAnswer(ALL_ENDED, "ended"));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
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
  answerHistory.mockImplementation(() => json(502, {}));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("a failed history read keeps GitHub's state and is tried again at the next poll", async () => {
  answerHistory.mockImplementationOnce(() => json(502, {}));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("a refused history does not stop the others, and is asked again only after an hour", async () => {
  const refused = { ...green, number: 7, repository: "webshop" };
  answerHistory.mockImplementation((url, sentEtag) =>
    url.includes("/webshop/") ? json(403, { message: "Resource not accessible" }) : historyAnswer(HIDDEN_BUILD, "hidden")(url, sentEtag),
  );
  const refusedCalls = () => answerHistory.mock.calls.filter(([url]) => url.includes("/webshop/")).length;
  expect(await hiddenBuilds.reveal(TOKEN, found([refused, green]))).toMatchObject([{ rollupState: "SUCCESS" }, { rollupState: "PENDING" }]);
  vi.setSystemTime(NOW_MS + 3_599_999);
  await hiddenBuilds.reveal(TOKEN, found([refused, green]));
  expect(refusedCalls()).toBe(1);
  vi.setSystemTime(NOW_MS + 3_600_000);
  await hiddenBuilds.reveal(TOKEN, found([refused, green]));
  expect(refusedCalls()).toBe(2);
});

test("a rate limit pauses the reads until its reset", async () => {
  answerHistory.mockImplementationOnce(() => new Response("{}", { status: 429, headers: { "Retry-After": "90" } }));
  expect(await hiddenBuilds.reveal(TOKEN, found())).toEqual([green]);
  vi.setSystemTime(NOW_MS + 60_000);
  await hiddenBuilds.reveal(TOKEN, found());
  expect(answerHistory).toHaveBeenCalledTimes(1);
  vi.setSystemTime(NOW_MS + 90_000);
  expect(await hiddenBuilds.reveal(TOKEN, found())).toMatchObject([{ rollupState: "PENDING" }]);
});

test("reads every history of a long list", async () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ ...green, number: index + 1 }));
  const revealed = await hiddenBuilds.reveal(TOKEN, found(many));
  expect(revealed.filter(({ rollupState }) => rollupState === "PENDING")).toHaveLength(25);
});
