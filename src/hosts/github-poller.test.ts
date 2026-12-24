import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import { GitHubRateLimitError, GitHubSsoError } from "../github/client";
import { REVIEW_SEARCH, STATUS_IDS_QUERY } from "../github/query";
import { POLL_INTERVAL_MS, Poller } from "./github-poller";
import { githubTokenOf } from "../settings";
import { githubFetch, json, prNode, searchBody, type SearchFetch, streamDeckMock } from "../test-support";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const warn = streamDeckMock.default.logger.warn;
const TOKEN = "ghp_secret";
const badGateway = () => new Response("", { status: 502, statusText: "Bad Gateway" });
const searchOf = (init: RequestInit): string => JSON.parse(String(init.body)).variables.search;

let fetchSpy: Mock<SearchFetch>;
let onChange: Mock<() => void>;
let poller: Poller;

beforeEach(() => {
  vi.useFakeTimers();
  warn.mockClear();
  fetchSpy = vi.fn<SearchFetch>(async () => json(200, searchBody([prNode()], 1)));
  vi.stubGlobal("fetch", githubFetch(fetchSpy));
  onChange = vi.fn<() => void>();
  poller = new Poller(onChange);
  poller.setVisible(true);
});

afterEach(() => {
  poller.setVisible(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("polls at once when a key appears, then every 60 s while keys are visible", async () => {
  poller.setVisible(false);
  poller.setToken(TOKEN);
  poller.setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
});

test("stops polling while no key is visible", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("one failed poll keeps the pull requests without a notice", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  const answered = poller.snapshot;
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toEqual(answered);
  expect(warn).toHaveBeenCalledWith("GitHub poll failed after 0.0 s: fetch failed");
});

test("a second failed poll in a row keeps the pull requests and marks them offline", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  const answered = poller.snapshot;
  if (answered.kind !== "ready") throw new Error("expected a ready snapshot");
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(poller.snapshot).toEqual({ ...answered, issue: { kind: "offline" } });
});

test("a good poll between two failed ones starts the count again", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("one failed poll marks data that is two polls old offline at once", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  poller.setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: { kind: "offline" } });
});

test("a good poll after failed ones clears the issue", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed")).mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: { kind: "offline" } });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("before any answer, the second failed poll in a row marks the waiting snapshot offline", async () => {
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: { kind: "offline" } });
});

test("one failed poll replaces a rate limit notice at once", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() + 30_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: { kind: "offline" } });
});

test("a successful poll stores the time of its answer", async () => {
  vi.setSystemTime(1_700_000_000_000);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", updatedMs: 1_700_000_000_000, issue: null });
});

test("a rate limit pauses polling until the reset, then polls at once", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "waiting", issue: { kind: "rateLimited" } });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("a reset time in the past polls at the next interval", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() - 10_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a rate limit with a reset in the past keeps the previous issue", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed")).mockRejectedValueOnce(new TypeError("fetch failed"));
  await poller.pollNow();
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() - 10_000));
  await poller.pollNow();
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: { kind: "offline" } });
});

test("a new token clears the rate limit pause", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ghp_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a rate limit pause that ends while no key is visible polls when a key returns", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  await vi.advanceTimersByTimeAsync(100_000);
  poller.setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(50_000);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a rate limit pause that ended while no key was visible sends one poll when a key returns", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  await vi.advanceTimersByTimeAsync(200_000);
  poller.setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a refused token keeps being tried and recovers by itself", async () => {
  fetchSpy.mockResolvedValueOnce(json(401, { message: "Bad credentials" }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "expired" });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("an SSO refusal is its own token problem", async () => {
  fetchSpy.mockRejectedValueOnce(new GitHubSsoError());
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "sso" });
});

test("a permission refusal is a token problem that keeps being tried", async () => {
  fetchSpy.mockResolvedValueOnce(json(403, { message: "Resource not accessible by personal access token" }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "noAccess" });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("a network failure after a refusal keeps the token problem", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new GitHubSsoError());
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await poller.pollNow();
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "sso" });
});

test("an error in the change callback is not a failed poll", async () => {
  poller.setToken(TOKEN);
  onChange.mockImplementationOnce(() => {
    throw new Error("boom");
  });
  await vi.advanceTimersByTimeAsync(0);
  const messages = warn.mock.calls.map(([message]) => String(message));
  expect(messages.some((message) => message.startsWith("GitHub poll failed"))).toBe(false);
  expect(messages).toContain("PR Vitals redraw failed: boom");
  expect(poller.snapshot).toMatchObject({ kind: "ready" });
});

test("a skipped poll does not tell the owner", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  onChange.mockClear();
  await poller.pollNow();
  expect(onChange).not.toHaveBeenCalled();
});

test("a GitHub server failure is tried again at once, in the same poll", async () => {
  fetchSpy.mockResolvedValueOnce(badGateway());
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
  expect(warn).toHaveBeenCalledExactlyOnceWith("GitHub poll failed after 0.0 s, trying again: Bad Gateway");
});

test("the warning of a failed call says how long the call took", async () => {
  fetchSpy.mockImplementationOnce(async () => {
    vi.setSystemTime(Date.now() + 10_000);
    return badGateway();
  });
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(warn).toHaveBeenCalledExactlyOnceWith("GitHub poll failed after 10.0 s, trying again: Bad Gateway");
});

test("a server failure is tried only once more", async () => {
  fetchSpy.mockImplementation(async () => badGateway());
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenLastCalledWith("GitHub poll failed after 0.0 s: Bad Gateway");
});

test("a network failure is not tried again in the same poll", async () => {
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("one failed review search adds no notice, and the second in a row marks the review requests offline", async () => {
  poller.setReviewWanted(true);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockImplementation(async (_url, init) => {
    if (searchOf(init).startsWith(REVIEW_SEARCH)) throw new TypeError("fetch failed");
    return json(200, searchBody([prNode()], 1));
  });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.reviewSnapshot).toMatchObject({ kind: "ready", issue: null });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.reviewSnapshot).toMatchObject({ kind: "ready", issue: { kind: "offline" } });
});

test("a server failure of the review search is tried again too", async () => {
  let reviewFailures = 1;
  fetchSpy.mockImplementation(async (_url, init) =>
    searchOf(init).startsWith(REVIEW_SEARCH) && reviewFailures-- > 0 ? badGateway() : json(200, searchBody([prNode()], 1)),
  );
  poller.setReviewWanted(true);
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(poller.reviewSnapshot).toMatchObject({ kind: "ready", issue: null });
});

test("a new token while no key is visible does not call GitHub", async () => {
  poller.setVisible(false);
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("without a token it does not call GitHub", async () => {
  poller.setToken(null);
  await poller.pollNow();
  expect(poller.snapshot).toEqual({ kind: "noToken" });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("a new token polls at once", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ghp_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("the same token does not poll again", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test.each([TOKEN, `${TOKEN}\u0000`])("the warning of a failed poll holds no token: %j", async (savedToken) => {
  fetchSpy.mockImplementationOnce(async (_url: string, init: RequestInit) => {
    // Node's fetch checks the headers this way. Its error holds an invalid header value.
    new Headers(init.headers);
    return json(401, { message: "Bad credentials" });
  });
  poller.setToken(githubTokenOf({ githubToken: savedToken }));
  await poller.pollNow();
  expect(warn).toHaveBeenCalled();
  expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
});

test("a request during a poll runs once after it", async () => {
  let release: () => void = () => {};
  fetchSpy.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(json(200, searchBody([prNode()], 1))))),
  );
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  const second = poller.pollNow();
  const third = poller.pollNow();
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([second, third]);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("tells the owner after a successful poll and after the snapshot kind changes", async () => {
  poller.setToken(TOKEN);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  expect(onChange).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready" });
  expect(onChange).toHaveBeenCalledTimes(2);
  poller.setToken(null);
  expect(onChange).toHaveBeenCalledTimes(3);
});

test("an answer for a replaced token is dropped, then the new token fills the snapshot", async () => {
  const releases: Record<string, () => void> = {};
  fetchSpy.mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((resolve) => {
        const { Authorization } = init.headers as Record<string, string>;
        const number = Authorization.includes("ghp_a") ? 1 : 2;
        releases[Authorization] = () => resolve(json(200, searchBody([prNode({ number })], 1)));
      }),
  );
  poller.setToken("ghp_a");
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ghp_b");
  releases["bearer ghp_a"]();
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  releases["bearer ghp_b"]();
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [{ number: 2 }] });
});

test("a new token resets a ready snapshot to waiting until its answer arrives", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot.kind).toBe("ready");
  fetchSpy.mockImplementationOnce(() => new Promise(() => {}));
  poller.setToken("ghp_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
});

test("asks GitHub for the viewer once, then searches without hidden owners", async () => {
  const everything = vi.fn(githubFetch(async () => json(200, searchBody([prNode()], 1))));
  vi.stubGlobal("fetch", everything);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(everything).toHaveBeenCalledTimes(3);
  const searchVariables = everything.mock.calls.map(([, init]) => searchOf(init));
  expect(searchVariables[1]).toMatch(/ -user:Nocture$/);
  expect(poller.viewer).toEqual({ login: "Nocture", organizations: ["acme"] });
  expect(poller.seenOwners).toEqual(["acme"]);
});

test("a failed viewer request is a failed poll", async () => {
  vi.stubGlobal("fetch", async () => json(401, { message: "Bad credentials" }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "expired" });
});

test("a new token forgets the viewer and the seen owners", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockImplementationOnce(() => new Promise(() => {}));
  poller.setToken("ghp_other");
  expect(poller.viewer).toBeNull();
  expect(poller.seenOwners).toEqual([]);
});

test("a changed owner choice polls at once", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setOwnerChoices({ Acme: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(searchOf(fetchSpy.mock.calls[1][1])).toMatch(/ -user:Acme -user:Nocture$/);
});

test("an owner choice that keeps the search does not poll", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setOwnerChoices({ Acme: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("unticking every owner leaves the list empty and keeps polling", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockResolvedValue(json(200, searchBody([], 0)));
  poller.setOwnerChoices({ acme: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [], totalCount: 0 });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
});

const hiddenBuildFetch = (statusIds: () => Response) => {
  const contexts = { checkRunCountsByState: [], statusContextCountsByState: [{ state: "SUCCESS", count: 5 }] };
  const greenNode = prNode({ statusCheckRollup: { state: "SUCCESS", contexts } });
  const created_at = new Date().toISOString();
  const statusOf = (state: string, job: string) => ({ context: "ci/build", state, target_url: `https://ci.example.com/${job}/7`, created_at });
  return githubFetch((url, init) => {
    if (url.includes("/statuses?")) return json(200, [statusOf("success", "fast"), statusOf("pending", "slow"), statusOf("pending", "fast")]);
    return JSON.parse(String(init.body)).query === STATUS_IDS_QUERY ? statusIds() : json(200, searchBody([greenNode]));
  });
};
const statusIdsAnswer = () =>
  json(200, { data: { nodes: [{ id: "PR_10342", commits: { nodes: [{ commit: { oid: "abc123", status: { contexts: [{ id: "SC_1" }] } } }] } }] } });

test("a green pull request with a hidden build is running in both lists", async () => {
  vi.stubGlobal("fetch", hiddenBuildFetch(statusIdsAnswer));
  poller.setReviewWanted(true);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  const running = { kind: "ready", prs: [{ rollupState: "PENDING", finishedChecks: 5, totalChecks: 6 }] };
  expect(poller.snapshot).toMatchObject(running);
  expect(poller.reviewSnapshot).toMatchObject(running);
});

test("a new token forgets the hidden builds of the old one", async () => {
  vi.stubGlobal("fetch", hiddenBuildFetch(statusIdsAnswer));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  vi.stubGlobal("fetch", hiddenBuildFetch(badGateway));
  poller.setToken("ghp_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [{ rollupState: "SUCCESS" }] });
});
