import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { KeyUpEvent, WillAppearEvent } from "@elgato/streamdeck";
import {
  bitbucketPullRequest,
  hostsFetch,
  isRepositoryListUrl,
  isReviewListUrl,
  listBody,
  repositoriesBody,
  reviewListBody,
} from "../bitbucket/test-support";
import { SVG_DATA_PREFIX } from "../face/svg";
import { REVIEW_REQUESTS_URL } from "../github/pages";
import { REVIEW_SEARCH } from "../github/query";
import { APPEAR_SETTLE_MS, PrStatus } from "../pr-status";
import type { PullRequest } from "../prs/pull-request";
import type { KeySettings } from "../settings";
import { createKey, type FakeKey, json, prNode, searchBody, stage, streamDeckMock, svgTexts } from "../test-support";
import { ReviewSlotAction } from "./review-slot";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const { onSystemDidWakeUp, openUrl } = streamDeckMock.default.system;

const REVIEW_SLOT_ID = "com.nocture.prvitals.review-slot";
const GITHUB_SETTINGS = { githubToken: "ghp_test" };
const BITBUCKET_SETTINGS = { bitbucketToken: "ATATT_test" };
const BITBUCKET_DASHBOARD_URL = "https://bitbucket.org/dashboard/pullrequests";

// Without a Jira token and without PRs of your own, no project is known, so the keys show the PR numbers.
const older = prNode({ number: 7, title: "XYZ-7 Old request", createdAt: "2026-11-01T10:00:00Z" });
const newer = prNode({ number: 8, title: "XYZ-8 New request", createdAt: "2026-11-20T10:00:00Z" });
const newest = prNode({ number: 9, title: "XYZ-9 Newest request", createdAt: "2026-11-30T10:00:00Z" });

const bitbucketOlder = bitbucketPullRequest({ number: 7, title: "XYZ-7 Old request", createdAt: "2026-11-01T10:00:00Z" });
const bitbucketNewer = bitbucketPullRequest({ number: 8, title: "XYZ-8 New request", createdAt: "2026-11-20T10:00:00Z" });
const bitbucketNewest = bitbucketPullRequest({ number: 9, title: "XYZ-9 Newest request", createdAt: "2026-11-30T10:00:00Z" });

let toReview: object[];
// The answer of the reviewer list of the one Bitbucket repository.
let bitbucketReviews: PullRequest[] | Promise<Response>;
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
  stage.globalSettings = GITHUB_SETTINGS;
  toReview = [newer, older];
  bitbucketReviews = [bitbucketOlder, bitbucketNewer];
  const github = async (_url: string, init: RequestInit) => {
    const search: string = JSON.parse(String(init.body)).variables?.search ?? "";
    return json(200, searchBody(search.startsWith(REVIEW_SEARCH) ? toReview : []));
  };
  const bitbucket = async (url: string) => {
    if (isRepositoryListUrl(url)) return json(200, repositoriesBody(["billing"]));
    if (!isReviewListUrl(url)) return json(200, listBody([]));
    return Array.isArray(bitbucketReviews) ? json(200, reviewListBody(bitbucketReviews)) : bitbucketReviews;
  };
  vi.stubGlobal("fetch", hostsFetch(github, bitbucket));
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

test("with only a Bitbucket token, the last key counts the waiting PRs that do not fit on Bitbucket and opens its page", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  bitbucketReviews = [bitbucketOlder, bitbucketNewer, bitbucketNewest];
  await startPlugin();
  appear(0);
  const last = appear(1);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(last)).toEqual(["+2", "more PRs", "on Bitbucket"]);
  await press(last);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(BITBUCKET_DASHBOARD_URL);
});

test("after a long sleep, an empty Bitbucket review list says on the first key how old it is until the new scan ends", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BITBUCKET_SETTINGS;
  bitbucketReviews = [];
  await startPlugin();
  const first = appear(0);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(first)).toEqual(["Nothing", "to review"]);
  bitbucketReviews = new Promise<Response>(() => {});
  vi.setSystemTime(new Date(2026, 10, 25, 18, 0));
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(first)).toEqual(["No data", "8h old"]);
});

test("while the first Bitbucket review scan runs, the keys show the GitHub requests and the last key says Bitbucket is loading", async () => {
  stage.globalSettings = { ...GITHUB_SETTINGS, ...BITBUCKET_SETTINGS };
  bitbucketReviews = new Promise<Response>(() => {});
  await startPlugin();
  const first = appear(0);
  const second = appear(1);
  const last = appear(2);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect([shown(first)[0], shown(second)[0]]).toEqual(["#8", "#7"]);
  expect(shown(last)).toEqual(["Bitbucket", "loading"]);
});

test("a press on the notice key of a host that is loading opens nothing", async () => {
  stage.globalSettings = { ...GITHUB_SETTINGS, ...BITBUCKET_SETTINGS };
  bitbucketReviews = new Promise<Response>(() => {});
  await startPlugin();
  appear(0);
  const last = appear(1);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  await press(last);
  expect(openUrl).not.toHaveBeenCalled();
});

test("without GitHub requests, while the first Bitbucket review scan runs, the first key says nothing waits and the last says Bitbucket is loading", async () => {
  stage.globalSettings = { ...GITHUB_SETTINGS, ...BITBUCKET_SETTINGS };
  toReview = [];
  bitbucketReviews = new Promise<Response>(() => {});
  await startPlugin();
  const first = appear(0);
  const last = appear(1);
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
  expect(shown(first)).toEqual(["Nothing", "to review"]);
  expect(shown(last)).toEqual(["Bitbucket", "loading"]);
});
