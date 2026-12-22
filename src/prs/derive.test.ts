import { describe, expect, test } from "vitest";
import type { PullRequest } from "./pull-request";
import {
  branchProjects,
  finishedShareOf,
  leadOf,
  pipelineOf,
  prIdentity,
  problemOf,
  reviewOf,
  sortMyPrs,
} from "./derive";

const JIRA_PROJECTS = ["ABC", "XYZ"];

function pullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    host: "github",
    number: 1,
    title: "Some change",
    url: "https://github.com/acme/billing/pull/1",
    createdAt: "2026-11-20T10:00:00Z",
    isDraft: false,
    sourceBranch: "feature",
    destinationBranch: "main",
    reviewDecision: "REVIEW_REQUIRED",
    mergeStateStatus: "CLEAN",
    repository: "billing",
    owner: "acme",
    rollupState: null,
    finishedChecks: 0,
    totalChecks: 0,
    ...overrides,
  };
}

describe("pipelineOf", () => {
  test.each([
    ["SUCCESS", "passed"],
    ["FAILURE", "failed"],
    ["PENDING", "running"],
    [null, "none"],
  ] as const)("maps the rollup state %s to a pipeline", (rollupState, expected) => {
    expect(pipelineOf(pullRequest({ rollupState }))).toBe(expected);
  });
});

describe("reviewOf", () => {
  test.each([
    [true, "APPROVED", "CLEAN", "draft"],
    [false, "CHANGES_REQUESTED", "CLEAN", "changes"],
    [false, "APPROVED", "BEHIND", "behind"],
    [false, "APPROVED", "DIRTY", "conflicts"],
    [false, "APPROVED", "CLEAN", "approved"],
    [false, "REVIEW_REQUIRED", "CLEAN", "review"],
  ] as const)(
    "maps draft=%s, decision %s and merge state %s to a review state",
    (isDraft, reviewDecision, mergeStateStatus, expected) => {
      expect(reviewOf(pullRequest({ isDraft, reviewDecision, mergeStateStatus }))).toBe(expected);
    },
  );
});

describe("leadOf", () => {
  test.each([
    ["ABC-20415 Profile page", "feature", "ABC-20415", "Profile page"],
    ["ABC-20415: Profile page", "feature", "ABC-20415", "Profile page"],
    ["Bulk edit users", "abc-20467-x", "ABC-20467", "Bulk edit users"],
    ["XYZ-2051 OAuth2", "abc-1", "XYZ-2051", "OAuth2"],
    ["UTF-8 fix", "feature", null, "UTF-8 fix"],
    ["ABC-1", "feature", "ABC-1", "ABC-1"],
    ["[ABC-960] Orders grid", "feature", "ABC-960", "Orders grid"],
    ["[ABC-960]: Orders grid", "feature", "ABC-960", "Orders grid"],
    ["[ABC-960]", "feature", "ABC-960", "[ABC-960]"],
    ["[UTF-8] fix", "feature", null, "[UTF-8] fix"],
    ["Orders grid", "feature/ABC-960-orders-grid", "ABC-960", "Orders grid"],
    ["Orders grid", "team/bugfix/abc-960", "ABC-960", "Orders grid"],
    ["Orders grid", "release-2026/ABC-960-orders-grid", "ABC-960", "Orders grid"],
    ["Orders grid", "ABC-960/part-2", "ABC-960", "Orders grid"],
    ["Orders grid", "feature/fix-ABC-960", null, "Orders grid"],
  ])("finds the ticket in the title, else in the branch: %s on %s", (title, sourceBranch, ticket, expectedTitle) => {
    expect(leadOf(pullRequest({ title, sourceBranch }), JIRA_PROJECTS)).toEqual({
      ticket,
      title: expectedTitle,
    });
  });

  test("a ticket of a project that is not in the list is no ticket", () => {
    expect(leadOf(pullRequest({ title: "ABC-1 Fix", sourceBranch: "feature" }), ["XYZ"])).toEqual({
      ticket: null,
      title: "ABC-1 Fix",
    });
  });

  test("with no Jira projects nothing is a ticket", () => {
    expect(leadOf(pullRequest({ title: "ABC-20415 Profile page", sourceBranch: "abc-1" }), [])).toEqual({
      ticket: null,
      title: "ABC-20415 Profile page",
    });
  });
});

describe("branchProjects", () => {
  test("learns each project once from an upper-case ticket at the start of a branch name or after a folder", () => {
    const branches = ["ABC-1-avatar", "ABC-22-export", "XYZ-3", "release-2026", "feature/OPS-4-login", "UTF-8-fix", "abc-5-lower"];
    expect(branchProjects(branches.map((sourceBranch) => pullRequest({ sourceBranch })))).toEqual(["ABC", "XYZ", "OPS", "UTF"]);
  });
});

describe("problemOf", () => {
  test.each([
    ["behind on master", { reviewDecision: "APPROVED", mergeStateStatus: "BEHIND", destinationBranch: "master" }, "behind master"],
    ["approved and conflicting", { reviewDecision: "APPROVED", mergeStateStatus: "DIRTY" }, "conflicts"],
    ["in review and conflicting", { reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "DIRTY" }, "conflicts"],
    ["a draft and conflicting", { isDraft: true, mergeStateStatus: "DIRTY" }, null],
    ["changes requested and conflicting", { reviewDecision: "CHANGES_REQUESTED", mergeStateStatus: "DIRTY" }, "changes asked"],
    ["in review and clean", { reviewDecision: "REVIEW_REQUIRED", mergeStateStatus: "CLEAN" }, null],
  ] as const)("names the problem that takes the place of the repo: %s", (_name, overrides, expected) => {
    expect(problemOf(pullRequest(overrides))).toBe(expected);
  });
});

describe("sortMyPrs", () => {
  test("orders newest first, then by repository and number", () => {
    const oldest = pullRequest({ number: 1, createdAt: "2026-11-18T10:00:00Z" });
    const newest = pullRequest({ number: 9, createdAt: "2026-11-21T10:00:00Z", repository: "zeta" });
    const sameDayWebshop = pullRequest({ number: 3, createdAt: "2026-11-20T10:00:00Z", repository: "webshop" });
    const sameDayBillingHigh = pullRequest({ number: 8, createdAt: "2026-11-20T10:00:00Z" });
    const sameDayBillingLow = pullRequest({ number: 2, createdAt: "2026-11-20T10:00:00Z" });

    const sorted = sortMyPrs([oldest, sameDayWebshop, sameDayBillingHigh, newest, sameDayBillingLow]);

    expect(sorted).toEqual([newest, sameDayBillingLow, sameDayBillingHigh, sameDayWebshop, oldest]);
  });
});

describe("finishedShareOf", () => {
  test("counts finished checks of all checks", () => {
    expect(finishedShareOf(pullRequest({ finishedChecks: 9, totalChecks: 10 }))).toBe(9 / 10);
  });

  test("is zero without checks", () => {
    expect(finishedShareOf(pullRequest())).toBe(0);
  });
});

describe("prIdentity", () => {
  test("joins host, owner, repository and number", () => {
    expect(prIdentity(pullRequest({ number: 10342 }))).toBe("github:acme/billing#10342");
  });

  test("differs between hosts for the same owner, repository and number", () => {
    expect(prIdentity(pullRequest({ host: "bitbucket", number: 10342 }))).toBe("bitbucket:acme/billing#10342");
  });
});
