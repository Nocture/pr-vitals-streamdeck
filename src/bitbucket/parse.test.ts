import { describe, expect, test } from "vitest";
import { BitbucketRequestError } from "./errors";
import { type Builds, type ListedPullRequest, type Mergeability, parseBuilds, parseMergeability, parsePullRequestPage, toPullRequest, waitingForReview } from "./parse";

const VALUE = {
  id: 4521,
  title: "ABC-20415 Profile page: avatar upload",
  draft: false,
  created_on: "2026-11-11T10:00:00.123456+00:00",
  links: { html: { href: "https://bitbucket.org/acme/billing/pull-requests/4521" } },
  source: { branch: { name: "ABC-20415-avatar-upload" }, commit: { hash: "1a2b3c4d5e6f" } },
  destination: { branch: { name: "main" }, commit: { hash: "9f8e7d6c5b4a" }, repository: { full_name: "acme/billing" } },
  participants: [{ state: "approved" }, { state: null }, { state: "approved" }],
};

const LISTED: ListedPullRequest = {
  number: 4521,
  title: "ABC-20415 Profile page: avatar upload",
  url: "https://bitbucket.org/acme/billing/pull-requests/4521",
  createdAt: "2026-11-11T10:00:00.123456+00:00",
  isDraft: false,
  sourceBranch: "ABC-20415-avatar-upload",
  destinationBranch: "main",
  sourceHash: "1a2b3c4d5e6f",
  destinationHash: "9f8e7d6c5b4a",
  workspace: "acme",
  repository: "billing",
  approvals: 2,
  hasChangesRequested: false,
};

describe("parsePullRequestPage", () => {
  test("reads a pull request of the list and the total of the workspace", () => {
    expect(parsePullRequestPage({ size: 120, values: [VALUE] })).toEqual({ pullRequests: [LISTED], size: 120 });
  });

  test("without a size, the total is the number of pull requests on the page", () => {
    expect(parsePullRequestPage({ values: [VALUE, VALUE] }).size).toBe(2);
  });

  test("a reviewer who asked for changes is counted apart from the approvals", () => {
    const value = { ...VALUE, participants: [{ state: "approved" }, { state: "changes_requested" }] };
    expect(parsePullRequestPage({ values: [value] }).pullRequests[0]).toMatchObject({ approvals: 1, hasChangesRequested: true });
  });

  test("a pull request without participants has no approval", () => {
    const { participants: _participants, ...value } = VALUE;
    expect(parsePullRequestPage({ values: [value] }).pullRequests[0]).toMatchObject({ approvals: 0, hasChangesRequested: false });
  });

  test("a pull request whose source branch is gone has an empty source hash", () => {
    const value = { ...VALUE, source: { branch: { name: "gone" }, commit: null } };
    expect(parsePullRequestPage({ values: [value] }).pullRequests[0]).toMatchObject({ sourceBranch: "gone", sourceHash: "" });
  });

  test("skips an entry that is not a pull request", () => {
    expect(parsePullRequestPage({ values: [null, { title: "no id" }, VALUE] }).pullRequests).toEqual([LISTED]);
  });

  test.each([[null], [{}], [{ values: "nope" }]])("an answer that is not a page is a request error: %j", (body) => {
    expect(() => parsePullRequestPage(body)).toThrow(BitbucketRequestError);
  });
});

describe("parseBuilds", () => {
  const statuses = (...states: string[]) => ({ values: states.map((state) => ({ state })) });

  test.each([
    ["no build", [], { rollupState: null, finished: 0, total: 0 }],
    ["every build passed", ["SUCCESSFUL", "SUCCESSFUL"], { rollupState: "SUCCESS", finished: 2, total: 2 }],
    ["a build runs", ["SUCCESSFUL", "INPROGRESS"], { rollupState: "PENDING", finished: 1, total: 2 }],
    ["a build failed while another runs", ["SUCCESSFUL", "INPROGRESS", "FAILED"], { rollupState: "FAILURE", finished: 1, total: 3 }],
    ["a build was stopped", ["STOPPED"], { rollupState: "FAILURE", finished: 0, total: 1 }],
    ["a state that the plugin does not know", ["SUCCESSFUL", "QUEUED"], { rollupState: "PENDING", finished: 1, total: 2 }],
  ] as const)("rolls the build statuses up: %s", (_name, states, expected) => {
    expect(parseBuilds(statuses(...states))).toEqual(expected);
  });

  test("an answer that is not a list is a request error", () => {
    expect(() => parseBuilds({})).toThrow(BitbucketRequestError);
  });
});

describe("parseMergeability", () => {
  const git = (status: string, reason?: string) => ({ type: "git_mergeability_check", status, required: true, ...(reason ? { reason } : {}) });
  const check = (kind: string, status: string) => ({ type: "standard_merge_check", status, required: false, check: { type: "standard_merge_check_definition", kind } });
  const answer = (...values: object[]) => ({ size: values.length, values: [{ type: "pullrequest_state_check", status: "PASSED" }, ...values] });

  test("a clean pull request with passed approval checks", () => {
    const body = answer(git("PASSED", "clean"), check("minimum_approvals", "PASSED"), check("resolved_tasks", "FAILED"));
    expect(parseMergeability(body)).toEqual({ hasConflicts: false, isBehind: false, approvalChecks: "passed" });
  });

  test.each([
    ["conflicts", true],
    ["merge_impossible", true],
    ["clean", false],
  ])("the Git reason %s gives conflicts=%s", (reason, hasConflicts) => {
    expect(parseMergeability(answer(git(reason === "clean" ? "PASSED" : "FAILED", reason))).hasConflicts).toBe(hasConflicts);
  });

  test("a Git check that Bitbucket could not evaluate is not a conflict", () => {
    expect(parseMergeability(answer(git("UNKNOWN"))).hasConflicts).toBe(false);
  });

  test.each([
    ["FAILED", true],
    ["PASSED", false],
  ])("the commits-behind check with status %s gives behind=%s", (status, isBehind) => {
    expect(parseMergeability(answer(check("maximum_commits_behind", status))).isBehind).toBe(isBehind);
  });

  test("one failed approval check fails the approvals", () => {
    const body = answer(check("minimum_approvals", "PASSED"), check("minimum_default_reviewer_approvals", "FAILED"));
    expect(parseMergeability(body).approvalChecks).toBe("failed");
  });

  test("a repo without an approval check has none", () => {
    expect(parseMergeability(answer(git("PASSED", "clean"), check("failed_builds", "FAILED"))).approvalChecks).toBe("none");
  });

  test("the answer for a draft has no check that the plugin reads", () => {
    const body = { size: 1, values: [{ type: "pullrequest_state_check", status: "FAILED", blocking: true }] };
    expect(parseMergeability(body)).toEqual({ hasConflicts: false, isBehind: false, approvalChecks: "none" });
  });

  test("an answer that is not a list is a request error", () => {
    expect(() => parseMergeability({ size: 0 })).toThrow(BitbucketRequestError);
  });
});

describe("toPullRequest", () => {
  const BUILDS: Builds = { rollupState: "PENDING", finished: 9, total: 10 };
  const CLEAN: Mergeability = { hasConflicts: false, isBehind: false, approvalChecks: "passed" };

  test("copies the list fields and the builds", () => {
    expect(toPullRequest(LISTED, BUILDS, CLEAN)).toEqual({
      host: "bitbucket",
      number: 4521,
      title: "ABC-20415 Profile page: avatar upload",
      url: "https://bitbucket.org/acme/billing/pull-requests/4521",
      createdAt: "2026-11-11T10:00:00.123456+00:00",
      isDraft: false,
      sourceBranch: "ABC-20415-avatar-upload",
      destinationBranch: "main",
      reviewDecision: "APPROVED",
      mergeStateStatus: "CLEAN",
      repository: "billing",
      owner: "acme",
      rollupState: "PENDING",
      finishedChecks: 9,
      totalChecks: 10,
    });
  });

  test.each([
    ["one approval where the repo asks for two", { approvals: 1 }, { ...CLEAN, approvalChecks: "failed" }, "REVIEW_REQUIRED"],
    ["an approval in a repo without an approval check", { approvals: 1 }, { ...CLEAN, approvalChecks: "none" }, "APPROVED"],
    ["an approval while the merge state is unknown", { approvals: 1 }, null, "APPROVED"],
    ["no approval", { approvals: 0 }, { ...CLEAN, approvalChecks: "none" }, "REVIEW_REQUIRED"],
    ["no approval while the merge state is unknown", { approvals: 0 }, null, "REVIEW_REQUIRED"],
    ["changes requested next to approvals", { approvals: 2, hasChangesRequested: true }, CLEAN, "CHANGES_REQUESTED"],
  ] as const)("the review decision: %s", (_name, overrides, mergeability, expected) => {
    expect(toPullRequest({ ...LISTED, ...overrides }, BUILDS, mergeability).reviewDecision).toBe(expected);
  });

  test.each([
    ["behind and with conflicts", { ...CLEAN, hasConflicts: true, isBehind: true }, "DIRTY"],
    ["with conflicts", { ...CLEAN, hasConflicts: true }, "DIRTY"],
    ["behind", { ...CLEAN, isBehind: true }, "BEHIND"],
    ["unknown", null, "CLEAN"],
  ] as const)("the merge state: %s", (_name, mergeability, expected) => {
    expect(toPullRequest(LISTED, BUILDS, mergeability).mergeStateStatus).toBe(expected);
  });
});

describe("waitingForReview", () => {
  const VIEWER = "{viewer}";
  const reviewer = (state: string | null, uuid = VIEWER) => ({ user: { uuid }, role: "REVIEWER", state });
  const page = (value: object) => ({ values: [{ ...VALUE, ...value }] });

  test("keeps a pull request that the user has not reviewed, whatever the other reviewers did", () => {
    const listed = waitingForReview(page({ participants: [reviewer(null), reviewer("approved", "{other}")] }), VIEWER);
    expect(listed.map((pr) => pr.number)).toEqual([4521]);
  });

  test.each(["approved", "changes_requested"])("leaves out a pull request where the user's state is %s", (state) => {
    expect(waitingForReview(page({ participants: [reviewer(state)] }), VIEWER)).toEqual([]);
  });

  test("leaves out a draft", () => {
    expect(waitingForReview(page({ draft: true, participants: [reviewer(null)] }), VIEWER)).toEqual([]);
  });
});
