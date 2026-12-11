import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import { BitbucketRateLimitError } from "../bitbucket/errors";
import { bitbucketFetch, bitbucketPullRequest, listBody, type OtherFetch, VIEWER_UUID } from "../bitbucket/test-support";
import { bitbucketTokenOf } from "../settings";
import { json, streamDeckMock } from "../test-support";
import { POLL_INTERVAL_MS, Poller, ticksPerPoll } from "./bitbucket-poller";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const warn = streamDeckMock.default.logger.warn;
const TOKEN = "ATATT_secret";

let fetchSpy: Mock<OtherFetch>;
let onChange: Mock<() => void>;
let poller: Poller;

beforeEach(() => {
  vi.useFakeTimers();
  warn.mockClear();
  fetchSpy = vi.fn<OtherFetch>(async () => json(200, listBody([bitbucketPullRequest()], 1)));
  vi.stubGlobal("fetch", bitbucketFetch(fetchSpy));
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
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [{ number: 10342 }], issue: null });
  expect(warn).toHaveBeenCalledWith("Bitbucket poll failed: fetch failed");
});

test("a second failed poll in a row keeps the pull requests and marks them offline", async () => {
  poller.setToken(TOKEN);
  await poller.pollNow();
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [{ number: 10342 }], issue: { kind: "offline" } });
});

test("a good poll between two failed ones starts the count again", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(4);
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

test("with a longer interval, one failed poll still adds no notice", async () => {
  const many = Array.from({ length: 25 }, (_, index) => bitbucketPullRequest({ number: index + 1 }));
  fetchSpy.mockImplementation(async () => json(200, listBody(many)));
  poller.setToken(TOKEN);
  // 51 calls: the next poll comes after 6 minutes.
  await vi.waitFor(() => expect(poller.snapshot.kind).toBe("ready"));
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(6 * POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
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
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() + 30_000));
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
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() + 150_000));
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
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() - 10_000));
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
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() - 10_000));
  await poller.pollNow();
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: { kind: "offline" } });
});

test("a new token clears the rate limit pause", async () => {
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ATATT_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a rate limit pause that ends while no key is visible polls when a key returns", async () => {
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() + 150_000));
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
  fetchSpy.mockRejectedValueOnce(new BitbucketRateLimitError(Date.now() + 150_000));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setVisible(false);
  await vi.advanceTimersByTimeAsync(200_000);
  poller.setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});

test("a refused token keeps being tried and recovers by itself", async () => {
  fetchSpy.mockResolvedValueOnce(json(401, { type: "error", error: { message: "Token is invalid" } }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "expired" });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("a permission refusal is a token problem that keeps being tried", async () => {
  fetchSpy.mockResolvedValueOnce(json(403, { type: "error", error: { message: "Access denied" } }));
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
  fetchSpy.mockResolvedValueOnce(json(403, { type: "error", error: { message: "Access denied" } }));
  await poller.pollNow();
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  await poller.pollNow();
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "noAccess" });
});

test("an error in the change callback is not a failed poll", async () => {
  poller.setToken(TOKEN);
  onChange.mockImplementationOnce(() => {
    throw new Error("boom");
  });
  await vi.advanceTimersByTimeAsync(0);
  const messages = warn.mock.calls.map(([message]) => String(message));
  expect(messages.some((message) => message.startsWith("Bitbucket poll failed"))).toBe(false);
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

test("a malformed response is a failed poll, not an unhandled rejection", async () => {
  fetchSpy.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  expect(warn).toHaveBeenCalledWith("Bitbucket poll failed: Unexpected Bitbucket response");
});

test("a new token while no key is visible does not call Bitbucket", async () => {
  poller.setVisible(false);
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("without a token it does not call Bitbucket", async () => {
  poller.setToken(null);
  await poller.pollNow();
  expect(poller.snapshot).toEqual({ kind: "noToken" });
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("a new token polls at once", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ATATT_other");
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
    return json(401, { type: "error", error: { message: "Token is invalid" } });
  });
  poller.setToken(bitbucketTokenOf({ bitbucketToken: savedToken }));
  await poller.pollNow();
  expect(warn).toHaveBeenCalled();
  expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN);
});

test("a request during a poll runs once after it", async () => {
  let release: () => void = () => {};
  fetchSpy.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(json(200, listBody([bitbucketPullRequest()], 1))))),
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
        const number = Authorization.includes("token_a") ? 1 : 2;
        releases[Authorization] = () => resolve(json(200, listBody([bitbucketPullRequest({ number })], 1)));
      }),
  );
  poller.setToken("token_a");
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("token_b");
  releases["Bearer token_a"]();
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
  releases["Bearer token_b"]();
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [{ number: 2 }] });
});

test("a new token resets a ready snapshot to waiting until its answer arrives", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot.kind).toBe("ready");
  fetchSpy.mockImplementationOnce(() => new Promise(() => {}));
  poller.setToken("ATATT_other");
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toEqual({ kind: "waiting", issue: null });
});

test("asks Bitbucket for the viewer once, then lists each shown workspace on every poll", async () => {
  const everything = vi.fn(bitbucketFetch(fetchSpy, { workspaces: ["acme", "zeta"] }));
  vi.stubGlobal("fetch", everything);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  const paths = everything.mock.calls.map(([url]) => new URL(url).pathname);
  expect(paths.filter((path) => path === "/2.0/user")).toHaveLength(1);
  expect(fetchSpy.mock.calls.map(([url]) => new URL(url).pathname.split("/")[3])).toEqual(["acme", "zeta", "acme", "zeta"]);
  expect(poller.viewer).toEqual({ uuid: VIEWER_UUID, name: "Nocture", workspaces: ["acme", "zeta"] });
});

test("a failed viewer request is a failed poll", async () => {
  vi.stubGlobal("fetch", async () => json(401, { type: "error", error: { message: "Token is invalid" } }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "tokenProblem", problem: "expired" });
});

test("a viewer call that fails on Bitbucket's side is tried again in the same poll", async () => {
  let failuresLeft = 1;
  const override = (url: string) => (new URL(url).pathname === "/2.0/user" && failuresLeft-- > 0 ? json(503, {}) : undefined);
  vi.stubGlobal("fetch", bitbucketFetch(fetchSpy, { override }));
  poller.setToken(TOKEN);
  await poller.pollNow();
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
});

test("a failed viewer call is logged with the time that it took", async () => {
  vi.stubGlobal("fetch", async () => {
    vi.setSystemTime(Date.now() + 15_000);
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  });
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(warn).toHaveBeenCalledWith("Bitbucket call failed after 15.0 s: The operation was aborted due to timeout");
});

test("a new token forgets the viewer", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  fetchSpy.mockImplementationOnce(() => new Promise(() => {}));
  poller.setToken("ATATT_other");
  expect(poller.viewer).toBeNull();
});

test("a changed workspace choice polls at once, without the hidden workspace", async () => {
  vi.stubGlobal("fetch", bitbucketFetch(fetchSpy, { workspaces: ["acme", "zeta"] }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setWorkspaceChoices({ zeta: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
  expect(new URL(fetchSpy.mock.calls[2][0]).pathname).toContain("/workspaces/acme/");
});

test("a workspace that Bitbucket no longer knows is dropped at the next poll", async () => {
  const workspaces = ["acme", "zeta"];
  vi.stubGlobal("fetch", bitbucketFetch(fetchSpy, { workspaces }));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  workspaces.pop();
  fetchSpy.mockImplementation(async (url) =>
    new URL(url).pathname.includes("/workspaces/zeta/")
      ? json(404, { type: "error", error: { message: "No workspace with identifier 'zeta'." } })
      : json(200, listBody([bitbucketPullRequest()], 1)),
  );
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(warn).toHaveBeenCalledWith("Bitbucket poll failed: No workspace with identifier 'zeta'.");
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ kind: "ready", issue: null });
  expect(poller.viewer?.workspaces).toEqual(["acme"]);
});

test("a workspace choice that changes nothing does not poll", async () => {
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setWorkspaceChoices({ acme: true, gone: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("unticking every workspace leaves the list empty and keeps polling", async () => {
  vi.setSystemTime(1_700_000_000_000);
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setWorkspaceChoices({ acme: false });
  await vi.advanceTimersByTimeAsync(0);
  expect(poller.snapshot).toMatchObject({ kind: "ready", prs: [], totalCount: 0 });
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(poller.snapshot).toMatchObject({ updatedMs: 1_700_000_000_000 + POLL_INTERVAL_MS });
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test.each([
  [0, 1],
  [10, 1],
  [11, 2],
  [20, 2],
  [21, 3],
  [51, 6],
])("a poll of %i calls runs on every %i. tick", (callsPerPoll, ticks) => {
  expect(ticksPerPoll(callsPerPoll)).toBe(ticks);
});

test("the interval follows the calls of the last poll, the merge state calls included", async () => {
  const many = Array.from({ length: 25 }, (_, index) => bitbucketPullRequest({ number: index + 1 }));
  fetchSpy.mockImplementation(async () => json(200, listBody(many)));
  poller.setToken(TOKEN);
  // The first poll makes 51 calls: the list, 25 builds and 25 merge states. That needs more than one turn of the event loop.
  await vi.waitFor(() => expect(poller.snapshot.kind).toBe("ready"));
  expect(poller.intervalMs).toBe(6 * POLL_INTERVAL_MS);
  await vi.advanceTimersByTimeAsync(5 * POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  // The second poll takes the merge states from the cache, so it makes 26 calls.
  await vi.waitFor(() => expect(poller.intervalMs).toBe(3 * POLL_INTERVAL_MS));
});

test("a new token polls every 60 s again until its first answer", async () => {
  const many = Array.from({ length: 25 }, (_, index) => bitbucketPullRequest({ number: index + 1 }));
  fetchSpy.mockImplementation(async () => json(200, listBody(many)));
  poller.setToken(TOKEN);
  await vi.waitFor(() => expect(poller.snapshot.kind).toBe("ready"));
  fetchSpy.mockImplementation(() => new Promise(() => {}));
  poller.setToken("ATATT_other");
  expect(poller.intervalMs).toBe(POLL_INTERVAL_MS);
});

test("an answer for a replaced token does not set the interval of the new token", async () => {
  const many = Array.from({ length: 50 }, (_, index) => bitbucketPullRequest({ number: index + 1 }));
  let releaseOld: () => void = () => {};
  fetchSpy.mockImplementationOnce(() => new Promise((resolve) => (releaseOld = () => resolve(json(200, listBody(many))))));
  fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
  poller.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  poller.setToken("ATATT_other");
  releaseOld();
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith("Bitbucket poll failed: fetch failed"));
  expect(poller.intervalMs).toBe(POLL_INTERVAL_MS);
});
