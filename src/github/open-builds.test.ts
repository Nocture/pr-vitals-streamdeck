import { expect, test } from "vitest";
import { openBuilds } from "./open-builds";

const FAST = "https://ci.example.com/billing-base/7";
const SLOW = "https://ci.example.com/billing/7";

type Entry = [state: string, link: string, context?: string];

// The entries are oldest first, one per second, as a CI writes them. GitHub lists the newest first.
function openAfter(...entries: Entry[]): number[] {
  const history = entries.map(([state, link, context = "ci/build"], index) => ({ context, state, link, writtenMs: index * 1000 }));
  return openBuilds(history.reverse());
}

test("a fast job does not end the slow job that writes the same status", () => {
  expect(openAfter(["pending", FAST], ["pending", SLOW], ["success", FAST])).toEqual([1000]);
});

test("the time of an open build is its last entry", () => {
  expect(openAfter(["pending", SLOW], ["pending", FAST], ["pending", SLOW], ["success", FAST])).toEqual([2000]);
});

test.each(["success", "failure", "error"])("no build is open after both jobs ended, the slow one with %s", (state) => {
  expect(openAfter(["pending", FAST], ["pending", SLOW], ["success", FAST], [state, SLOW])).toEqual([]);
});

test("a result with a link of its own ends the build", () => {
  expect(openAfter(["pending", SLOW], ["success", "https://preview.example.com"])).toEqual([]);
});

test("a queued entry with another link ends with the build that follows it", () => {
  expect(openAfter(["pending", ""], ["pending", SLOW], ["success", SLOW])).toEqual([]);
});

test("a build that never reported a result ends with the build that replaced it", () => {
  const replacement = "https://ci.example.com/billing/8";
  expect(openAfter(["pending", SLOW], ["pending", SLOW], ["pending", replacement], ["success", replacement])).toEqual([]);
});

test("a result of one status does not end a build of another status", () => {
  expect(openAfter(["pending", SLOW, "ci/build"], ["pending", SLOW, "ci/lint"], ["success", SLOW, "ci/lint"])).toEqual([0]);
});

test("a commit without statuses has no open build", () => {
  expect(openAfter()).toEqual([]);
});
