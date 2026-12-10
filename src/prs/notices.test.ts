import { describe, expect, test } from "vitest";
import { formatAge, formatClock, noticeOf, noticeText } from "./notices";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

test.each([
  [0, "0m"],
  [-MINUTE_MS, "0m"],
  [59 * MINUTE_MS + 59_000, "59m"],
  [HOUR_MS, "1h"],
  [25 * HOUR_MS, "1d"],
])("formats the age of the data: %d ms is %s", (ms, expected) => {
  expect(formatAge(ms)).toBe(expected);
});

test("formats a time of day on a 24-hour clock", () => {
  expect(formatClock(new Date(2026, 10, 25, 9, 5).getTime())).toBe("09:05");
});

test("names the issue in a short notice", () => {
  const nowMs = new Date(2026, 10, 25, 10, 4).getTime();
  expect(noticeOf({ kind: "offline" }, nowMs - 4 * MINUTE_MS, nowMs)).toBe("offline 4m");
  expect(noticeOf({ kind: "offline" }, null, nowMs)).toBe("offline");
  expect(noticeOf({ kind: "rateLimited", untilMs: new Date(2026, 10, 25, 14, 5).getTime() }, nowMs, nowMs)).toBe("paused to 14:05");
  expect(noticeOf({ kind: "outdated" }, nowMs - 8 * HOUR_MS, nowMs)).toBe("8h old");
  expect(noticeOf(null, nowMs, nowMs)).toBeNull();
});

describe("noticeText", () => {
  const nowMs = new Date(2026, 10, 25, 10, 4).getTime();

  test.each([
    [{ host: "github", kind: "loading" }, "loading"],
    [{ host: "github", kind: "token", face: "missing" }, "add token"],
    [{ host: "github", kind: "token", face: "expired" }, "token expired"],
    [{ host: "bitbucket", kind: "token", face: "sso" }, "token needs SSO"],
    [{ host: "bitbucket", kind: "token", face: "noAccess" }, "token no access"],
    [{ host: "github", kind: "offline", updatedMs: null }, "offline"],
    [{ host: "github", kind: "offline", updatedMs: nowMs - 4 * MINUTE_MS }, "offline 4m"],
    [{ host: "github", kind: "paused", untilMs: new Date(2026, 10, 25, 14, 5).getTime(), updatedMs: null }, "paused to 14:05"],
    [{ host: "bitbucket", kind: "outdated", updatedMs: nowMs - 8 * HOUR_MS }, "8h old"],
  ] as const)("gives the state text of %j", (notice, expected) => {
    expect(noticeText(notice, nowMs)).toBe(expected);
  });
});
