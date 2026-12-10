import { describe, expect, test } from "vitest";
import { pullRequest } from "../test-support";
import { deployList, isDeployable, orderDeploy } from "./deploy";

const approved = { reviewDecision: "APPROVED", mergeStateStatus: "CLEAN" } as const;

describe("isDeployable", () => {
  test.each([
    ["approved into the default branch", { ...approved, destinationBranch: "main" }, "main", true],
    ["approved into another branch", { ...approved, destinationBranch: "feature/x" }, "main", false],
    ["into master with an unknown default branch", { ...approved, destinationBranch: "master" }, undefined, true],
    ["into develop with an unknown default branch", { ...approved, destinationBranch: "develop" }, undefined, false],
    ["into develop when develop is the default", { ...approved, destinationBranch: "develop" }, "develop", true],
    ["changes requested", { ...approved, reviewDecision: "CHANGES_REQUESTED" }, "main", false],
    ["a draft", { ...approved, isDraft: true }, "main", false],
  ] as const)("only PRs into the default branch are deployable: %s", (_name, overrides, defaultBranch, expected) => {
    expect(isDeployable(pullRequest(overrides), defaultBranch)).toBe(expected);
  });
});

describe("deployList", () => {
  test("ready PRs come first, then the rest, newest first", () => {
    const behindNewest = pullRequest({ ...approved, number: 1, mergeStateStatus: "BEHIND", rollupState: "SUCCESS" });
    const readyNewer = pullRequest({ ...approved, number: 2, rollupState: "SUCCESS" });
    const runningOlder = pullRequest({ ...approved, number: 3, rollupState: "PENDING" });
    const readyOlder = pullRequest({ ...approved, number: 4, rollupState: "SUCCESS" });
    const notDeployable = pullRequest({ number: 5 });

    const list = deployList([behindNewest, readyNewer, runningOlder, readyOlder, notDeployable], () => "main");

    expect(list.map((pr) => pr.number)).toEqual([2, 4, 1, 3]);
  });
});

describe("orderDeploy", () => {
  test("a ready PR comes before a newer one that is not ready", () => {
    const readyOlder = pullRequest({ ...approved, number: 1, rollupState: "SUCCESS", createdAt: "2026-11-10T10:00:00Z" });
    const runningNewer = pullRequest({ ...approved, number: 2, rollupState: "PENDING", createdAt: "2026-11-12T10:00:00Z" });

    expect(orderDeploy([runningNewer, readyOlder]).map((pr) => pr.number)).toEqual([1, 2]);
  });

  test("PRs of the same readiness come newest first", () => {
    const older = pullRequest({ ...approved, number: 1, rollupState: "SUCCESS", createdAt: "2026-11-10T10:00:00Z" });
    const newer = pullRequest({ ...approved, number: 2, rollupState: "SUCCESS", createdAt: "2026-11-12T10:00:00Z" });

    expect(orderDeploy([older, newer]).map((pr) => pr.number)).toEqual([2, 1]);
  });
});
