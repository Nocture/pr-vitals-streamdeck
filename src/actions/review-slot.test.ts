import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { KeyUpEvent, WillAppearEvent } from "@elgato/streamdeck";
import { SVG_DATA_PREFIX } from "../face/svg";
import { REVIEW_REQUESTS_URL } from "../github/pages";
import { REVIEW_SEARCH } from "../github/query";
import { APPEAR_SETTLE_MS, PrStatus } from "../pr-status";
import type { KeySettings } from "../settings";
import { createKey, type FakeKey, githubFetch, json, prNode, searchBody, stage, streamDeckMock, svgTexts } from "../test-support";
import { ReviewSlotAction } from "./review-slot";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const { openUrl } = streamDeckMock.default.system;

const REVIEW_SLOT_ID = "com.nocture.prvitals.review-slot";

// Without a Jira token and without PRs of your own, no project is known, so the keys show the PR numbers.
const older = prNode({ number: 7, title: "XYZ-7 Old request", createdAt: "2026-11-01T10:00:00Z" });
const newer = prNode({ number: 8, title: "XYZ-8 New request", createdAt: "2026-11-20T10:00:00Z" });
const newest = prNode({ number: 9, title: "XYZ-9 Newest request", createdAt: "2026-11-30T10:00:00Z" });

let toReview: object[];
let slot: ReviewSlotAction;

// Resolves when the plugin has read the global settings.
function startPlugin(): Promise<void> {
  const status = new PrStatus();
  slot = new ReviewSlotAction(status);
  return status.start();
}

function appear(column: number): FakeKey {
  const key = createKey({ deviceId: "deck-1", row: 0, column }, `column-${column}`, { manifestId: REVIEW_SLOT_ID });
  stage.keys = [...stage.keys, key];
  void slot.onWillAppear({ action: key } as unknown as WillAppearEvent<KeySettings>);
  return key;
}

function shown(key: FakeKey): string[] {
  const image = key.setImage.mock.lastCall?.[0] ?? "";
  return svgTexts(decodeURIComponent(image.slice(SVG_DATA_PREFIX.length)));
}

function press(key: FakeKey): Promise<void> {
  return slot.onKeyUp({ action: key } as unknown as KeyUpEvent<KeySettings>);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  stage.keys = [];
  stage.globalSettings = { githubToken: "ghp_test" };
  toReview = [newer, older];
  vi.stubGlobal(
    "fetch",
    githubFetch(async (_url, init) => {
      const search: string = JSON.parse(String(init.body)).variables?.search ?? "";
      return json(200, searchBody(search.startsWith(REVIEW_SEARCH) ? toReview : []));
    }),
  );
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("fills the keys with the PRs that wait for your review, newest first", async () => {
  await startPlugin();
  const first = appear(0);
  const second = appear(1);
  const third = appear(2);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(first)[0]).toBe("#8");
  expect(shown(second)[0]).toBe("#7");
  expect(shown(third)).toEqual(["No PR"]);
});

test("with nothing to review the first key says so and opens the review requests", async () => {
  toReview = [];
  await startPlugin();
  const first = appear(0);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(first)).toEqual(["Nothing", "to review"]);
  await press(first);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(REVIEW_REQUESTS_URL);
});

test("the last key counts the waiting PRs that do not fit and opens the review requests", async () => {
  toReview = [newest, newer, older];
  await startPlugin();
  appear(0);
  const last = appear(1);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(last)).toEqual(["+2", "more PRs", "on GitHub"]);
  await press(last);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(REVIEW_REQUESTS_URL);
});
