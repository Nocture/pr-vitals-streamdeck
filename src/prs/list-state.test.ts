import { describe, expect, test } from "vitest";
import type { PrSnapshot, ReviewSnapshot } from "../hosts/host-source";
import { pullRequest } from "../test-support";
import { hasNoData, hasOnlyOldData, hostListOf, mergeLists, type HostList, type HostNotice } from "./list-state";
import type { Host, PullRequest } from "./pull-request";

const byNumber = (prs: PullRequest[]) => [...prs].sort((a, b) => a.number - b.number);
const githubPr = pullRequest({ host: "github", number: 2 });
const bitbucketPr = pullRequest({ host: "bitbucket", number: 1 });

function ready(prs: PullRequest[], overrides: Partial<Extract<HostList, { kind: "ready" }>> = {}): HostList {
  return { kind: "ready", prs, totalCount: prs.length, updatedMs: 5000, issue: null, ...overrides };
}

const expired: HostList = { kind: "tokenProblem", problem: "expired" };
const offlineWait: HostList = { kind: "waiting", issue: { kind: "offline" } };
const plainWait: HostList = { kind: "waiting", issue: null };

describe("mergeLists", () => {
  test("no entry gives the token state without a host", () => {
    expect(mergeLists([], byNumber)).toEqual({ kind: "token", host: null, face: "missing" });
  });

  test("one entry without a token gives the missing face of its host", () => {
    expect(mergeLists([{ host: "bitbucket", list: { kind: "noToken" } }], byNumber)).toEqual({ kind: "token", host: "bitbucket", face: "missing" });
  });

  test("one expired entry gives its token state", () => {
    expect(mergeLists([{ host: "github", list: expired }], byNumber)).toEqual({ kind: "token", host: "github", face: "expired" });
  });

  test("one waiting entry without an issue gives a wait with no notice", () => {
    expect(mergeLists([{ host: "github", list: plainWait }], byNumber)).toEqual({ kind: "waiting", notice: null });
  });

  test("one waiting entry with an offline issue gives a wait with an offline notice", () => {
    expect(mergeLists([{ host: "github", list: offlineWait }], byNumber)).toEqual({
      kind: "waiting",
      notice: { host: "github", kind: "offline", updatedMs: null },
    });
  });

  test("a rate limited wait gives a paused notice without data", () => {
    const list: HostList = { kind: "waiting", issue: { kind: "rateLimited", untilMs: 9000 } };
    expect(mergeLists([{ host: "bitbucket", list }], byNumber)).toEqual({
      kind: "waiting",
      notice: { host: "bitbucket", kind: "paused", untilMs: 9000, updatedMs: null },
    });
  });

  test("two ready entries give the ordered pull requests and the sum of the counts", () => {
    const state = mergeLists(
      [
        { host: "github", list: ready([githubPr], { totalCount: 7 }) },
        { host: "bitbucket", list: ready([bitbucketPr], { totalCount: 3 }) },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "ready", prs: [bitbucketPr, githubPr], totalCount: 10, notices: [] });
  });

  test("a ready host and a waiting host give a loading notice for the waiting one", () => {
    const state = mergeLists(
      [
        { host: "github", list: ready([githubPr]) },
        { host: "bitbucket", list: plainWait },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "ready", prs: [githubPr], totalCount: 1, notices: [{ host: "bitbucket", kind: "loading" }] });
  });

  test("a ready host and a rate limited waiting host give a paused notice without data", () => {
    const state = mergeLists(
      [
        { host: "github", list: ready([githubPr]) },
        { host: "bitbucket", list: { kind: "waiting", issue: { kind: "rateLimited", untilMs: 9000 } } },
      ],
      byNumber,
    );
    expect(state).toEqual({
      kind: "ready",
      prs: [githubPr],
      totalCount: 1,
      notices: [{ host: "bitbucket", kind: "paused", untilMs: 9000, updatedMs: null }],
    });
  });

  test("notices without data come before notices with old data", () => {
    const state = mergeLists(
      [
        { host: "github", list: ready([githubPr], { issue: { kind: "offline" }, updatedMs: 1000 }) },
        { host: "bitbucket", list: expired },
      ],
      byNumber,
    );
    expect(state).toMatchObject({
      kind: "ready",
      notices: [
        { host: "bitbucket", kind: "token", face: "expired" },
        { host: "github", kind: "offline", updatedMs: 1000 },
      ],
    });
  });

  test("notices of one group follow the order of the hosts, whatever the order of the entries", () => {
    const state = mergeLists(
      [
        { host: "bitbucket", list: ready([bitbucketPr], { issue: { kind: "outdated" }, updatedMs: 3000 }) },
        { host: "github", list: ready([githubPr], { issue: { kind: "offline" }, updatedMs: 1000 }) },
      ],
      byNumber,
    );
    expect(state).toMatchObject({
      notices: [
        { host: "github", kind: "offline", updatedMs: 1000 },
        { host: "bitbucket", kind: "outdated", updatedMs: 3000 },
      ],
    });
  });

  test("a paused ready host gives a paused notice with its data age", () => {
    const list = ready([githubPr], { issue: { kind: "rateLimited", untilMs: 9000 }, updatedMs: 2000 });
    expect(mergeLists([{ host: "github", list }], byNumber)).toMatchObject({
      notices: [{ host: "github", kind: "paused", untilMs: 9000, updatedMs: 2000 }],
    });
  });

  test("an outdated review list gives an outdated notice", () => {
    const state = mergeLists(
      [
        { host: "github", list: ready([githubPr]) },
        { host: "bitbucket", list: ready([bitbucketPr], { issue: { kind: "outdated" }, updatedMs: 3000 }) },
      ],
      byNumber,
    );
    expect(state).toMatchObject({ notices: [{ host: "bitbucket", kind: "outdated", updatedMs: 3000 }] });
  });

  test("a token state wins over a wait with an offline issue", () => {
    const state = mergeLists(
      [
        { host: "github", list: offlineWait },
        { host: "bitbucket", list: expired },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "token", host: "bitbucket", face: "expired" });
  });

  test("a wait with an issue wins over a wait without one", () => {
    const state = mergeLists(
      [
        { host: "github", list: plainWait },
        { host: "bitbucket", list: offlineWait },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "waiting", notice: { host: "bitbucket", kind: "offline", updatedMs: null } });
  });

  test("two waits with an issue give the notice of GitHub", () => {
    const state = mergeLists(
      [
        { host: "bitbucket", list: offlineWait },
        { host: "github", list: offlineWait },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "waiting", notice: { host: "github", kind: "offline", updatedMs: null } });
  });

  test("two token states give the one of GitHub", () => {
    const state = mergeLists(
      [
        { host: "bitbucket", list: { kind: "tokenProblem", problem: "sso" } },
        { host: "github", list: expired },
      ],
      byNumber,
    );
    expect(state).toEqual({ kind: "token", host: "github", face: "expired" });
  });
});

describe("hostListOf", () => {
  const readySnapshot: PrSnapshot = { kind: "ready", prs: [githubPr, bitbucketPr], totalCount: 9, updatedMs: 4000, issue: null };
  const reviewSnapshot: ReviewSnapshot = { kind: "ready", prs: [bitbucketPr], updatedMs: 6000, issue: { kind: "outdated" } };
  const keepFirst = (prs: PullRequest[]) => prs.slice(0, 1);

  test("an expired snapshot gives the token problem for the review list", () => {
    const expiredSnapshot: PrSnapshot = { kind: "tokenProblem", problem: "expired", error: new Error("expired") };
    expect(hostListOf(expiredSnapshot, reviewSnapshot, "review", keepFirst)).toEqual({ kind: "tokenProblem", problem: "expired" });
  });

  test("a snapshot without a token gives noToken for each list", () => {
    expect(hostListOf({ kind: "noToken" }, reviewSnapshot, "mine", keepFirst)).toEqual({ kind: "noToken" });
  });

  test("the mine list is the snapshot as it is", () => {
    expect(hostListOf(readySnapshot, reviewSnapshot, "mine", keepFirst)).toEqual({
      kind: "ready",
      prs: [githubPr, bitbucketPr],
      totalCount: 9,
      updatedMs: 4000,
      issue: null,
    });
  });

  test("the deploy list uses the deploy function and counts its result", () => {
    expect(hostListOf(readySnapshot, reviewSnapshot, "deploy", keepFirst)).toEqual({
      kind: "ready",
      prs: [githubPr],
      totalCount: 1,
      updatedMs: 4000,
      issue: null,
    });
  });

  test("the review list reads the review snapshot and counts its pull requests", () => {
    expect(hostListOf(readySnapshot, reviewSnapshot, "review", keepFirst)).toEqual({
      kind: "ready",
      prs: [bitbucketPr],
      totalCount: 1,
      updatedMs: 6000,
      issue: { kind: "outdated" },
    });
  });

  test("a waiting review snapshot gives a wait with its issue", () => {
    expect(hostListOf(readySnapshot, { kind: "waiting", issue: { kind: "offline" } }, "review", keepFirst)).toEqual(offlineWait);
  });
});

describe("hasNoData", () => {
  test.each([
    [{ host: "github", kind: "loading" }, true],
    [{ host: "github", kind: "token", face: "sso" }, true],
    [{ host: "github", kind: "offline", updatedMs: null }, true],
    [{ host: "github", kind: "paused", untilMs: 9, updatedMs: null }, true],
    [{ host: "github", kind: "offline", updatedMs: 1 }, false],
    [{ host: "github", kind: "paused", untilMs: 9, updatedMs: 1 }, false],
    [{ host: "github", kind: "outdated", updatedMs: 1 }, false],
  ] as const)("%j has no data: %s", (notice, expected) => {
    expect(hasNoData(notice)).toBe(expected);
  });
});

describe("hasOnlyOldData", () => {
  const githubOffline: HostNotice = { host: "github", kind: "offline", updatedMs: 1 };
  const bitbucketLoading: HostNotice = { host: "bitbucket", kind: "loading" };
  const bitbucketOutdated: HostNotice = { host: "bitbucket", kind: "outdated", updatedMs: 1 };
  const both: Host[] = ["github", "bitbucket"];

  test.each([
    ["one host with old data shows only old data", [githubOffline], ["github"], true],
    ["one host with fresh data shows fresh data", [], ["github"], false],
    ["old data beside a host without data shows only old data", [githubOffline, bitbucketLoading], both, true],
    ["fresh data beside a host without data shows fresh data", [bitbucketLoading], both, false],
    ["fresh data beside old data shows fresh data", [bitbucketOutdated], both, false],
    ["old data on both hosts shows only old data", [githubOffline, bitbucketOutdated], both, true],
  ] as const)("%s", (_, notices, hosts, expected) => {
    expect(hasOnlyOldData([...notices], [...hosts])).toBe(expected);
  });
});
