import { beforeEach, expect, test } from "vitest";
import { MERGEABILITY_MAX_AGE_MS, MergeabilityCache } from "./mergeability-cache";
import type { Mergeability } from "./parse";

const CLEAN: Mergeability = { hasConflicts: false, isBehind: false, approvalChecks: "passed" };
const NOW_MS = 1_700_000_000_000;
let cache: MergeabilityCache;

beforeEach(() => {
  cache = new MergeabilityCache();
  cache.set("acme/billing#1", "a:b:1:false", CLEAN, NOW_MS);
});

test("gives a stored value back while the signature is the same", () => {
  expect(cache.get("acme/billing#1", "a:b:1:false", NOW_MS + MERGEABILITY_MAX_AGE_MS - 1)).toEqual(CLEAN);
});

test("has no value for another signature or another pull request", () => {
  expect(cache.get("acme/billing#1", "a:c:1:false", NOW_MS)).toBeUndefined();
  expect(cache.get("acme/billing#2", "a:b:1:false", NOW_MS)).toBeUndefined();
});

test("has no value once the stored one is 30 minutes old", () => {
  expect(cache.get("acme/billing#1", "a:b:1:false", NOW_MS + MERGEABILITY_MAX_AGE_MS)).toBeUndefined();
});

test("forgets the pull requests that are not kept", () => {
  cache.set("acme/billing#2", "x", CLEAN, NOW_MS);
  cache.keepOnly(new Set(["acme/billing#2"]));
  expect(cache.get("acme/billing#1", "a:b:1:false", NOW_MS)).toBeUndefined();
  expect(cache.get("acme/billing#2", "x", NOW_MS)).toEqual(CLEAN);
});

test("is paused until the given time", () => {
  expect(cache.isPaused(NOW_MS)).toBe(false);
  cache.pauseUntil(NOW_MS + 1_000);
  expect(cache.isPaused(NOW_MS + 999)).toBe(true);
  expect(cache.isPaused(NOW_MS + 1_000)).toBe(false);
});
