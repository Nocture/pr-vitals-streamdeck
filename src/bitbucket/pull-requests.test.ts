import { afterEach, beforeEach, describe, expect, type Mock, test, vi } from "vitest";
import type { PullRequest } from "../prs/pull-request";
import { json } from "../test-support";
import { bitbucketFetch, bitbucketPullRequest, listBody, repositoriesBody, reviewListBody, VIEWER_UUID } from "./test-support";
import { BitbucketForbiddenError, BitbucketRequestError, BitbucketServerError, BitbucketUnauthorizedError } from "./errors";
import { RATE_LIMIT_WAIT_MS } from "./http";
import { MergeabilityCache } from "./mergeability-cache";
import { fetchMyPullRequests, fetchReviewRequests, MAX_PULL_REQUESTS, type PullRequestSource, type ReviewRequestSource } from "./pull-requests";

const NOW_MS = 1_700_000_000_000;
const STATUSES = "/statuses";
const MERGEABILITY = "/mergeability/checks";
const WORKSPACE_SEGMENT = 3; // /2.0/workspaces/<workspace>/pullrequests/<user>

let byWorkspace: Record<string, PullRequest[]>;
let override: (url: string) => Response | undefined;
let fetchSpy: Mock<(url: string, init: RequestInit) => Promise<Response>>;
let warn: Mock<(message: string) => void>;
let cache: MergeabilityCache;

function source(overrides: Partial<PullRequestSource> = {}): PullRequestSource {
  return { token: "ATATT_test", viewerUuid: VIEWER_UUID, workspaces: Object.keys(byWorkspace), cache, nowMs: NOW_MS, warn, ...overrides };
}

function callsTo(part: string): string[] {
  return fetchSpy.mock.calls.map(([url]) => url).filter((url) => url.includes(part));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
  byWorkspace = { acme: [bitbucketPullRequest()] };
  override = () => undefined;
  cache = new MergeabilityCache();
  warn = vi.fn();
  const list = async (url: string) => json(200, listBody(byWorkspace[new URL(url).pathname.split("/")[WORKSPACE_SEGMENT]] ?? []));
  fetchSpy = vi.fn(bitbucketFetch(list, { override: (url) => override(url) }));
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("reads each pull request with its builds, its review and its merge state", async () => {
  const approved = bitbucketPullRequest({
    number: 2,
    createdAt: "2026-11-10T10:00:00Z",
    reviewDecision: "APPROVED",
    mergeStateStatus: "CLEAN",
    rollupState: "SUCCESS",
    finishedChecks: 3,
    totalChecks: 3,
  });
  const conflicting = bitbucketPullRequest({
    number: 3,
    createdAt: "2026-11-09T10:00:00Z",
    reviewDecision: "CHANGES_REQUESTED",
    mergeStateStatus: "DIRTY",
    rollupState: "FAILURE",
    finishedChecks: 1,
    totalChecks: 2,
  });
  byWorkspace = { acme: [conflicting, bitbucketPullRequest(), approved] };
  expect(await fetchMyPullRequests(source())).toEqual({ prs: [bitbucketPullRequest(), approved, conflicting], totalCount: 3, callCount: 7 });
});

test("asks one page per workspace for the open pull requests of the user, newest first", async () => {
  await fetchMyPullRequests(source());
  const { pathname, searchParams } = new URL(callsTo("/workspaces/")[0]);
  expect(pathname).toBe("/2.0/workspaces/acme/pullrequests/%7B11111111-2222-4333-8444-555555555555%7D");
  expect(Object.fromEntries(searchParams)).toMatchObject({ state: "OPEN", pagelen: "50", sort: "-created_on" });
  expect(searchParams.get("fields")).toContain("values.participants.state");
});

test("counts every workspace and reads the builds of the newest 50 only", async () => {
  const day = (index: number) => `2026-10-${String(index + 1).padStart(2, "0")}T10:00:00Z`;
  byWorkspace = {
    acme: Array.from({ length: 30 }, (_, index) => bitbucketPullRequest({ number: index + 1, createdAt: day(index) })),
    zeta: Array.from({ length: 30 }, (_, index) => bitbucketPullRequest({ owner: "zeta", number: index + 101, createdAt: day(index) })),
  };
  const { prs, totalCount } = await fetchMyPullRequests(source());
  expect(totalCount).toBe(60);
  expect(prs).toHaveLength(MAX_PULL_REQUESTS);
  expect(callsTo(STATUSES)).toHaveLength(MAX_PULL_REQUESTS);
  expect(prs.map((pr) => pr.number)).not.toContain(1);
});

test("does not ask for the merge state of a draft", async () => {
  byWorkspace = { acme: [bitbucketPullRequest({ isDraft: true, mergeStateStatus: "CLEAN" })] };
  const { prs } = await fetchMyPullRequests(source());
  expect(prs[0]).toMatchObject({ isDraft: true, rollupState: "PENDING", mergeStateStatus: "CLEAN" });
  expect(callsTo(MERGEABILITY)).toEqual([]);
});

test("asks for the builds on every read, and for the merge state only after the pull request changes", async () => {
  await fetchMyPullRequests(source());
  await fetchMyPullRequests(source({ nowMs: NOW_MS + 60_000 }));
  expect(callsTo(STATUSES)).toHaveLength(2);
  expect(callsTo(MERGEABILITY)).toHaveLength(1);
  byWorkspace = { acme: [bitbucketPullRequest({ reviewDecision: "APPROVED" })] };
  const { prs } = await fetchMyPullRequests(source({ nowMs: NOW_MS + 120_000 }));
  expect(callsTo(MERGEABILITY)).toHaveLength(2);
  expect(prs[0].reviewDecision).toBe("APPROVED");
});

test("counts the calls of a read, and a merge state from the cache costs no call", async () => {
  byWorkspace = { acme: [bitbucketPullRequest({ number: 1 }), bitbucketPullRequest({ number: 2 })] };
  expect((await fetchMyPullRequests(source())).callCount).toBe(5);
  expect((await fetchMyPullRequests(source({ nowMs: NOW_MS + 60_000 }))).callCount).toBe(3);
});

test("a failing mergeability call keeps the pull request and logs a warning", async () => {
  byWorkspace = { acme: [bitbucketPullRequest({ reviewDecision: "APPROVED", mergeStateStatus: "DIRTY" })] };
  override = (url) => (url.includes(MERGEABILITY) ? json(500, { type: "error", error: { message: "Custom merge checks are not available" } }) : undefined);
  const { prs } = await fetchMyPullRequests(source());
  expect(prs[0]).toMatchObject({ reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" });
  expect(warn).toHaveBeenLastCalledWith("The mergeability of acme/billing#10342 is unknown: Custom merge checks are not available");
});

test("a failed mergeability call is not asked again while the pull request stays the same", async () => {
  override = (url) => (url.includes(MERGEABILITY) ? json(500, { type: "error", error: { message: "Custom merge checks are not available" } }) : undefined);
  await fetchMyPullRequests(source());
  await fetchMyPullRequests(source({ nowMs: NOW_MS + 60_000 }));
  // The first read tries the failed call again, one time. The second read asks nothing.
  expect(callsTo(MERGEABILITY)).toHaveLength(2);
  expect(warn.mock.calls.filter(([message]) => message.startsWith("The mergeability"))).toHaveLength(1);
});

test("a rate limit on the mergeability calls stops them until the wait is over", async () => {
  override = (url) => (url.includes(MERGEABILITY) ? json(429, {}) : undefined);
  await fetchMyPullRequests(source());
  await fetchMyPullRequests(source({ nowMs: NOW_MS + 60_000 }));
  expect(callsTo(MERGEABILITY)).toHaveLength(1);
  await fetchMyPullRequests(source({ nowMs: NOW_MS + RATE_LIMIT_WAIT_MS }));
  expect(callsTo(MERGEABILITY)).toHaveLength(2);
});

test("a refused mergeability call is a token problem, not an unknown merge state", async () => {
  override = (url) => (url.includes(MERGEABILITY) ? json(403, { type: "error", error: { message: "Access denied" } }) : undefined);
  await expect(fetchMyPullRequests(source())).rejects.toBeInstanceOf(BitbucketForbiddenError);
});

test("a refused builds call fails the whole read", async () => {
  override = (url) => (url.includes(STATUSES) ? json(401, { type: "error", error: { message: "Token is invalid" } }) : undefined);
  await expect(fetchMyPullRequests(source())).rejects.toBeInstanceOf(BitbucketUnauthorizedError);
});

test("a call that fails on Bitbucket's side is tried again, and the read counts both tries", async () => {
  let failuresLeft = 1;
  override = (url) => (url.includes(STATUSES) && failuresLeft-- > 0 ? json(503, {}) : undefined);
  const { prs, callCount } = await fetchMyPullRequests(source());
  expect(prs).toEqual([bitbucketPullRequest()]);
  expect(callCount).toBe(4);
});

test("a call that fails twice on Bitbucket's side fails the read, without a third try", async () => {
  override = (url) => (url.includes(STATUSES) ? json(503, {}) : undefined);
  await expect(fetchMyPullRequests(source())).rejects.toBeInstanceOf(BitbucketServerError);
  expect(callsTo(STATUSES)).toHaveLength(2);
});

test.each([
  [
    "a network failure",
    (): Response => {
      throw new TypeError("fetch failed");
    },
  ],
  ["a refused call", () => json(401, { type: "error", error: { message: "Token is invalid" } })],
])("%s is not tried again", async (_name, answer) => {
  override = (url) => (url.includes(STATUSES) ? answer() : undefined);
  await expect(fetchMyPullRequests(source())).rejects.toThrow();
  expect(callsTo(STATUSES)).toHaveLength(1);
});

test("the warning of a failed call says how long the call took, and that it is tried again", async () => {
  let failuresLeft = 1;
  override = (url) => {
    if (!url.includes(STATUSES) || failuresLeft-- <= 0) return undefined;
    vi.setSystemTime(NOW_MS + 10_100);
    return new Response("", { status: 503, statusText: "Service Unavailable" });
  };
  await fetchMyPullRequests(source());
  expect(warn).toHaveBeenCalledExactlyOnceWith("Bitbucket call failed after 10.1 s, trying again: Service Unavailable");
});

test("the warning of a call that is not tried again does not say so", async () => {
  override = (url) => {
    if (url.includes(STATUSES)) throw new TypeError("fetch failed");
    return undefined;
  };
  await expect(fetchMyPullRequests(source())).rejects.toThrow("fetch failed");
  expect(warn).toHaveBeenCalledExactlyOnceWith("Bitbucket call failed after 0.0 s: fetch failed");
});

test("without a shown workspace it asks nothing", async () => {
  expect(await fetchMyPullRequests(source({ workspaces: [] }))).toEqual({ prs: [], totalCount: 0, callCount: 0 });
  expect(fetchSpy).not.toHaveBeenCalled();
});

describe("fetchReviewRequests", () => {
  const SECOND_PAGE = "https://api.bitbucket.org/2.0/repositories/acme?page=2";
  let repositoryPages: Record<string, object>;
  let reviewsByRepo: Record<string, PullRequest[] | Response>;
  let callCount: number;

  function reviewSource(): ReviewRequestSource {
    return { token: "ATATT_test", viewerUuid: VIEWER_UUID, workspaces: ["acme"], beforeCall: async () => void (callCount += 1), warn };
  }

  beforeEach(() => {
    repositoryPages = { "": repositoriesBody(["billing", "shop"]) };
    reviewsByRepo = { billing: [bitbucketPullRequest({ number: 7, rollupState: "FAILURE", finishedChecks: 0, totalChecks: 1 })], shop: [] };
    callCount = 0;
    const other = async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      const [, , , , repository] = pathname.split("/");
      if (repository === undefined) return json(200, repositoryPages[searchParams.get("page") ?? ""]);
      const answer = reviewsByRepo[repository];
      if (answer === undefined) return json(404, { type: "error", error: { message: "Repository not found" } });
      return answer instanceof Response ? answer : json(200, reviewListBody(answer));
    };
    fetchSpy = vi.fn(bitbucketFetch(other));
    vi.stubGlobal("fetch", fetchSpy);
  });

  test("reads the pull requests that wait for the user's review in each repository, with their builds", async () => {
    const prs = await fetchReviewRequests(reviewSource());
    expect(prs.map((pr) => [pr.number, pr.rollupState])).toEqual([[7, "FAILURE"]]);
    const query = new URL(callsTo("/acme/billing/pullrequests?")[0]).searchParams;
    expect([query.get("state"), query.get("q")]).toEqual(["OPEN", `reviewers.uuid="${VIEWER_UUID}"`]);
  });

  test("follows the pages of the repository list", async () => {
    repositoryPages = { "": repositoriesBody(["billing"], SECOND_PAGE), "2": repositoriesBody(["shop"]) };
    reviewsByRepo.shop = [bitbucketPullRequest({ number: 8, repository: "shop" })];
    const prs = await fetchReviewRequests(reviewSource());
    expect(prs.map((pr) => pr.number)).toEqual([7, 8]);
  });

  test("skips a repository that is gone and says so in the log", async () => {
    repositoryPages = { "": repositoriesBody(["billing", "gone"]) };
    const prs = await fetchReviewRequests(reviewSource());
    expect(prs.map((pr) => pr.number)).toEqual([7]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("acme/gone"));
  });

  test("a repository that fails otherwise fails the whole read", async () => {
    reviewsByRepo.shop = json(500, { type: "error", error: { message: "Something broke" } });
    await expect(fetchReviewRequests(reviewSource())).rejects.toBeInstanceOf(BitbucketRequestError);
  });

  test("tries a call that fails on Bitbucket's side again, and asks before the second try too", async () => {
    fetchSpy.mockResolvedValueOnce(json(503, {}));
    const prs = await fetchReviewRequests(reviewSource());
    expect(prs.map((pr) => pr.number)).toEqual([7]);
    expect(callCount).toBe(5);
  });

  test("a rejection of beforeCall is no failed call, so it writes no warning", async () => {
    const dropped = new Error("dropped");
    await expect(fetchReviewRequests({ ...reviewSource(), beforeCall: () => Promise.reject(dropped) })).rejects.toBe(dropped);
    expect(warn).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("the time of a failed call leaves out the wait before the call", async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError("fetch failed"));
    const beforeCall = async () => void vi.setSystemTime(Date.now() + 18_000);
    await expect(fetchReviewRequests({ ...reviewSource(), beforeCall })).rejects.toThrow("fetch failed");
    expect(warn).toHaveBeenCalledExactlyOnceWith("Bitbucket call failed after 0.0 s: fetch failed");
  });

  test("asks before every call", async () => {
    await fetchReviewRequests(reviewSource());
    expect(callCount).toBe(4);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });
});
