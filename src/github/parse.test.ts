import { expect, test } from "vitest";
import { prNode, searchBody } from "../test-support";
import { GitHubRequestError } from "./errors";
import { parseMyPullRequests } from "./parse";

test("reads a pull request with its checks", () => {
  const {
    prs: [pr],
    totalCount,
  } = parseMyPullRequests(searchBody([prNode()], 120));
  expect(totalCount).toBe(120);
  expect(pr).toMatchObject({
    host: "github",
    number: 10342,
    sourceBranch: "ABC-20415-Avatar-upload-design",
    destinationBranch: "main",
    repository: "billing",
    owner: "acme",
    rollupState: "PENDING",
    finishedChecks: 9,
    totalChecks: 10,
    mergeStateStatus: "BEHIND",
  });
});

test("a pull request without checks has no rollup", () => {
  const [pr] = parseMyPullRequests(searchBody([prNode({ statusCheckRollup: null })])).prs;
  expect([pr.rollupState, pr.finishedChecks, pr.totalChecks]).toEqual([null, 0, 0]);
});

test("counts check runs and status contexts together", () => {
  const rollup = {
    state: "FAILURE",
    contexts: {
      checkRunCountsByState: [
        { state: "SUCCESS", count: 2 },
        { state: "SKIPPED", count: 1 },
        { state: "FAILURE", count: 1 },
      ],
      statusContextCountsByState: [
        { state: "NEUTRAL", count: 1 },
        { state: "PENDING", count: 3 },
      ],
    },
  };
  const node = prNode({ statusCheckRollup: rollup });
  const [pr] = parseMyPullRequests(searchBody([node])).prs;
  expect([pr.finishedChecks, pr.totalChecks]).toEqual([4, 8]);
});

test("skips search results that are not pull requests", () => {
  expect(parseMyPullRequests(searchBody([{}, prNode()])).prs).toHaveLength(1);
});

test("skips null search results", () => {
  expect(parseMyPullRequests(searchBody([null as unknown as object, prNode()])).prs).toHaveLength(1);
});

test.each([[null], [{ data: null }], [{ data: {} }], [{ data: { search: { issueCount: 1 } } }]])(
  "a response without search results is a request error: %j",
  (body) => {
    expect(() => parseMyPullRequests(body)).toThrow(new GitHubRequestError(200, "Unexpected GitHub response"));
  },
);

test("a pull request without a review decision is waiting for review", () => {
  const [pr] = parseMyPullRequests(searchBody([prNode({ reviewDecision: null })])).prs;
  expect(pr.reviewDecision).toBe("REVIEW_REQUIRED");
});

test.each([
  ["BEHIND", "BEHIND"],
  ["DIRTY", "DIRTY"],
  ["BLOCKED", "CLEAN"],
  ["UNKNOWN", "CLEAN"],
  ["CLEAN", "CLEAN"],
] as const)("maps the merge state %s to %s", (mergeStateStatus, expected) => {
  const [pr] = parseMyPullRequests(searchBody([prNode({ mergeStateStatus })])).prs;
  expect(pr.mergeStateStatus).toBe(expected);
});

test.each([
  ["ERROR", "FAILURE"],
  ["EXPECTED", "PENDING"],
  ["SUCCESS", "SUCCESS"],
] as const)("maps the roll-up state %s to %s", (state, expected) => {
  const [pr] = parseMyPullRequests(searchBody([prNode({ statusCheckRollup: { state } })])).prs;
  expect(pr.rollupState).toBe(expected);
});

const statusCounts = [{ state: "SUCCESS", count: 2 }];

test("lists a green pull request with commit statuses for the hidden builds", () => {
  const node = prNode({ statusCheckRollup: { state: "SUCCESS", contexts: { checkRunCountsByState: [], statusContextCountsByState: statusCounts } } });
  const { prs, greenWithStatuses } = parseMyPullRequests(searchBody([node]));
  expect(greenWithStatuses).toEqual([{ nodeId: "PR_10342", pr: prs[0] }]);
});

test.each([
  ["is not green", { state: "PENDING", contexts: { statusContextCountsByState: statusCounts } }],
  ["has only check runs", { state: "SUCCESS", contexts: { checkRunCountsByState: statusCounts, statusContextCountsByState: [] } }],
  ["has no checks", null],
])("a pull request that %s has no hidden builds to look for", (_case, statusCheckRollup) => {
  expect(parseMyPullRequests(searchBody([prNode({ statusCheckRollup })])).greenWithStatuses).toEqual([]);
});
