import { afterEach, beforeEach, describe, expect, type Mock, test, vi } from "vitest";
import type { DidReceiveSettingsEvent, KeyDownEvent, KeyUpEvent, SendToPluginEvent, WillDisappearEvent } from "@elgato/streamdeck";
import { bitbucketPullRequest, hostsFetch, isRepositoryUrl, listBody, type OtherFetch, repositoryBody } from "../bitbucket/test-support";
import { TOKEN_PAGE_URL as BITBUCKET_TOKEN_PAGE_URL } from "../bitbucket/token-pages";
import { BUILD_LABEL } from "../build";
import { SVG_DATA_PREFIX } from "../face/svg";
import { FRAME_MS } from "../frame-timer";
import { MORE_PRS_URL } from "../github/pages";
import { SSO_PAGE_URL, TOKEN_PAGE_URL } from "../github/token-pages";
import { POLL_INTERVAL_MS as BITBUCKET_POLL_INTERVAL_MS } from "../hosts/bitbucket-poller";
import { POLL_INTERVAL_MS } from "../hosts/github-poller";
import { APPEAR_SETTLE_MS, PrStatus } from "../pr-status";
import { TOKENS_DOC_URL } from "../product";
import { PULSE_MS } from "../prs/failure-clock";
import type { PullRequest } from "../prs/pull-request";
import type { PropertyInspectorRequest } from "../property-inspector";
import type { KeySettings } from "../settings";
import { appear as sendWillAppear, createKey, type FakeKey, json, type KeyPosition, prNode, searchBody, type SearchFetch, stage, streamDeckMock, svgTexts } from "../test-support";
import { PrSlotAction } from "./pr-slot";
import { JIRA_WINDOW_MS } from "./slot-action";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const { onSystemDidWakeUp, openUrl } = streamDeckMock.default.system;
const { getGlobalSettings, onDidReceiveGlobalSettings } = streamDeckMock.default.settings;
const { sendToPropertyInspector } = streamDeckMock.default.ui;

const SETTINGS = { githubToken: "ghp_test", jiraSite: "https://example.atlassian.net" };
const BOTH_SETTINGS = { ...SETTINGS, bitbucketToken: "ATATT_test" };
const BITBUCKET_DASHBOARD_URL = "https://bitbucket.org/dashboard/pullrequests";
const MINUTE_MS = 60_000;
const NEWEST_URL = "https://github.com/acme/billing/pull/10342";
const NEWEST_JIRA_URL = "https://example.atlassian.net/browse/ABC-20415";

const newest = prNode({ createdAt: "2026-11-11T10:00:00Z" });
const second = prNode({
  number: 9871,
  title: "XYZ-417 Search result sorting",
  headRefName: "XYZ-417-search-sorting",
  url: "https://github.com/acme/billing/pull/9871",
  createdAt: "2026-11-09T10:00:00Z",
});
const failing = prNode({
  statusCheckRollup: {
    state: "FAILURE",
    contexts: { checkRunCountsByState: [{ state: "FAILURE", count: 1 }], statusContextCountsByState: [] },
  },
});
const oldest = prNode({
  number: 9764,
  title: "ABC-20388 Export to CSV",
  headRefName: "ABC-20388-export-to-csv",
  url: "https://github.com/acme/billing/pull/9764",
  createdAt: "2026-11-02T10:00:00Z",
});

// Created between newest and second.
const bitbucketPr = bitbucketPullRequest({
  number: 77,
  title: "XYZ-77 Checkout: saved cards",
  url: "https://bitbucket.org/acme/webshop/pull-requests/77",
  createdAt: "2026-11-10T10:00:00Z",
  sourceBranch: "XYZ-77-saved-cards",
  repository: "webshop",
});

let pullRequests: object[];
let fetchSpy: Mock<SearchFetch>;
let bitbucketPrs: PullRequest[];
let bitbucketSpy: Mock<OtherFetch>;
let status: PrStatus;
let slot: PrSlotAction;

// Resolves when the plugin has read the global settings.
function startPlugin(): Promise<void> {
  status = new PrStatus();
  slot = new PrSlotAction(status);
  return status.start();
}

function at(row: number, column: number, deviceId = "deck-1"): KeyPosition {
  return { deviceId, row, column };
}

function appear(position: KeyPosition | null, name: string, settings: KeySettings = {}): FakeKey {
  const key = createKey(position, name, { settings });
  stage.keys = [...stage.keys, key];
  sendWillAppear(slot, key);
  return key;
}

function disappear(key: FakeKey): void {
  stage.keys = stage.keys.filter((shownKey) => shownKey !== key);
  void slot.onWillDisappear({ action: key } as unknown as WillDisappearEvent<KeySettings>);
}

// Lets the poll and the redraws after it finish.
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
}

// The SVG of the last image that the key got.
function lastSvg(key: FakeKey): string {
  const image = key.setImage.mock.lastCall?.[0] ?? "";
  return decodeURIComponent(image.slice(SVG_DATA_PREFIX.length));
}

function shown(key: FakeKey): string[] {
  return svgTexts(lastSvg(key));
}

function bandColor(key: FakeKey): string | undefined {
  return lastSvg(key).match(/<rect x="0" y="0" width="144" height="25" fill="(#[0-9a-f]{6})"/)?.[1];
}

// A press is a key up. The key down does nothing.
function press(key: FakeKey): Promise<void> {
  return slot.onKeyUp({ action: key } as unknown as KeyUpEvent<KeySettings>);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  stage.keys = [];
  stage.globalSettings = SETTINGS;
  pullRequests = [newest];
  fetchSpy = vi.fn<SearchFetch>(async () => json(200, searchBody(pullRequests)));
  bitbucketPrs = [bitbucketPr];
  bitbucketSpy = vi.fn<OtherFetch>(async (url) => (isRepositoryUrl(url) ? json(200, repositoryBody("main")) : json(200, listBody(bitbucketPrs))));
  vi.stubGlobal("fetch", hostsFetch(fetchSpy, bitbucketSpy));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("fills the keys with the newest pull requests in key order", async () => {
  pullRequests = [second, newest];
  await startPlugin();
  const right = appear(at(0, 2), "right");
  const left = appear(at(0, 0), "left");
  const below = appear(at(1, 0), "below");
  await settle();
  expect(shown(left)[0]).toBe("ABC-20415");
  expect(shown(right)[0]).toBe("XYZ-417");
  expect(shown(below)).toEqual(["No PR"]);
});

test("a key whose image fails does not stop the other keys", async () => {
  pullRequests = [second, newest];
  await startPlugin();
  const first = appear(at(0, 0), "first");
  const next = appear(at(0, 1), "next");
  first.setImage.mockRejectedValue(new Error("Stream Deck is not connected"));
  await settle();
  expect(shown(next)[0]).toBe("XYZ-417");
});

test("a key in a multi-action takes no slot", async () => {
  pullRequests = [second, newest];
  await startPlugin();
  const inMultiAction = appear(null, "multi-action");
  const first = appear(at(0, 0), "first");
  const next = appear(at(0, 1), "next");
  await settle();
  expect(inMultiAction.setImage).not.toHaveBeenCalled();
  expect(shown(first)[0]).toBe("ABC-20415");
  expect(shown(next)[0]).toBe("XYZ-417");
});

test("a key that disappears gives its slot to the next key", async () => {
  await startPlugin();
  const first = appear(at(0, 0), "first");
  const next = appear(at(0, 1), "next");
  await settle();
  disappear(first);
  await settle();
  expect(shown(next)[0]).toBe("ABC-20415");
});

test("polling stops when the last key disappears", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  disappear(key);
  await vi.advanceTimersByTimeAsync(3 * POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test("a pull request that fails pulses, then stays solid after 5 minutes", async () => {
  pullRequests = [failing];
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  const bandColors = [bandColor(key)];
  await vi.advanceTimersByTimeAsync(FRAME_MS);
  bandColors.push(bandColor(key));
  // An odd frame: a band that still pulsed would be dim here.
  await vi.advanceTimersByTimeAsync(PULSE_MS);
  bandColors.push(bandColor(key));
  expect(bandColors).toEqual(["#d0312a", "#8f1d16", "#d0312a"]);
});

test("a pull request with conflicts flashes its word between frames", async () => {
  pullRequests = [prNode({ mergeStateStatus: "DIRTY" })];
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  const frameZero = lastSvg(key);
  await vi.advanceTimersByTimeAsync(FRAME_MS);
  expect(lastSvg(key)).not.toBe(frameZero);
  expect(lastSvg(key)).toContain('fill="#ff7ae0">conflicts<');
});

test("the last key counts the pull requests that do not fit", async () => {
  pullRequests = [oldest, second, newest];
  await startPlugin();
  appear(at(0, 0), "first");
  const last = appear(at(0, 1), "last");
  await settle();
  expect(shown(last)).toEqual(["+2", "more PRs", "on GitHub"]);
});

test("a press on the last key opens all open pull requests on GitHub", async () => {
  pullRequests = [oldest, second, newest];
  await startPlugin();
  appear(at(0, 0), "first");
  const last = appear(at(0, 1), "last");
  await settle();
  await press(last);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(MORE_PRS_URL);
});

test("a press opens the pull request and shows its Jira face", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(NEWEST_URL);
  expect(shown(key)).toEqual(["Press again", "to open JIRA", "3s"]);
});

test("a press opens nothing when the link of the pull request is not an https address", async () => {
  pullRequests = [prNode({ url: "file:///C:/Windows/System32/calc.exe" })];
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  expect(openUrl).not.toHaveBeenCalled();
});

test("a press opens the pull request even when the key image fails", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  key.setImage.mockRejectedValue(new Error("Stream Deck is not connected"));
  await settle();
  await press(key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(NEWEST_URL);
});

test("a second press within 3 s opens the Jira ticket and shows the pull request again", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  await vi.advanceTimersByTimeAsync(JIRA_WINDOW_MS - 1);
  await press(key);
  expect(openUrl.mock.calls).toEqual([[NEWEST_URL], [NEWEST_JIRA_URL]]);
  expect(shown(key)).toEqual(expect.arrayContaining(["ABC-20415", "billing"]));
});

test("the Jira face counts down the seconds left while the keys redraw", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  // The pipeline of the pull request runs, so the keys redraw every frame.
  await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  expect(shown(key)).toEqual(["Press again", "to open JIRA", "2s"]);
  await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  expect(shown(key)).toEqual(["Press again", "to open JIRA", "1s"]);
});

test("after 3 s the key shows its pull request again, and the next press opens the pull request", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  await vi.advanceTimersByTimeAsync(JIRA_WINDOW_MS);
  expect(shown(key)).toEqual(expect.arrayContaining(["ABC-20415", "billing"]));
  await press(key);
  expect(openUrl.mock.calls).toEqual([[NEWEST_URL], [NEWEST_URL]]);
  expect(shown(key)).toContain("Press again");
});

test("a second press on a pull request without a ticket opens nothing", async () => {
  pullRequests = [prNode({ title: "Bump the test runner", headRefName: "bump-test-runner" })];
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  expect(shown(key)).toEqual(["No JIRA", "ticket", "3s"]);
  await press(key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(NEWEST_URL);
});

test("without a Jira site the key asks for the site, and a second press opens nothing", async () => {
  stage.globalSettings = { ...SETTINGS, jiraSite: "" };
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  await press(key);
  expect(shown(key)).toEqual(["Set the", "JIRA site", "3s"]);
  await press(key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(NEWEST_URL);
});

test("a second press opens the ticket of the first press, even when the slot shows another pull request by then", async () => {
  pullRequests = [second];
  await startPlugin();
  const key = appear(at(0, 0), "first");
  appear(at(0, 1), "next");
  await settle();
  await press(key);
  pullRequests = [second, newest];
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
  await settle();
  await press(key);
  expect(openUrl.mock.calls).toEqual([
    ["https://github.com/acme/billing/pull/9871"],
    ["https://example.atlassian.net/browse/XYZ-417"],
  ]);
  expect(shown(key)[0]).toBe("ABC-20415");
});

test("a key held for 1 s and released is one press", async () => {
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  slot.onKeyDown?.({ action: key } as unknown as KeyDownEvent<KeySettings>);
  await vi.advanceTimersByTimeAsync(1_000);
  await press(key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(NEWEST_URL);
});

test("without a token the first key asks for one and opens the token steps of both hosts", async () => {
  stage.globalSettings = {};
  await startPlugin();
  const first = appear(at(0, 0), "first");
  const next = appear(at(0, 1), "next");
  await settle();
  expect(shown(first)).toEqual(["Add a", "token", "press to fix"]);
  expect(shown(next)).toEqual(["No PR"]);
  await press(first);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(TOKENS_DOC_URL);
});

describe("both hosts", () => {
  beforeEach(() => {
    stage.globalSettings = BOTH_SETTINGS;
  });

  test("the keys show the pull requests of both hosts, newest first", async () => {
    pullRequests = [second, newest];
    await startPlugin();
    const keys = [appear(at(0, 0), "first"), appear(at(0, 1), "next"), appear(at(0, 2), "last")];
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["ABC-20415", "XYZ-77", "XYZ-417"]);
  });

  test("with an expired Bitbucket token the last key names Bitbucket and its problem, and a press opens the Atlassian token page", async () => {
    bitbucketSpy.mockImplementation(async () => json(401, { type: "error", error: { message: "Token is invalid" } }));
    await startPlugin();
    const first = appear(at(0, 0), "first");
    const next = appear(at(0, 1), "next");
    const last = appear(at(0, 2), "last");
    await settle();
    expect(shown(first)[0]).toBe("ABC-20415");
    expect(shown(next)).toEqual(["No PR"]);
    expect(shown(last)).toEqual(["Bitbucket", "token expired", "press to fix"]);
    await press(last);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(BITBUCKET_TOKEN_PAGE_URL);
  });

  test("the count key of both hosts names no host, and a press opens the pull requests on GitHub and on Bitbucket", async () => {
    pullRequests = [oldest, second, newest];
    await startPlugin();
    appear(at(0, 0), "first");
    const last = appear(at(0, 1), "last");
    await settle();
    expect(shown(last)).toEqual(["+3", "more PRs"]);
    await press(last);
    expect(openUrl.mock.calls).toEqual([[MORE_PRS_URL], [BITBUCKET_DASHBOARD_URL]]);
  });
});

describe("an account per slot", () => {
  const GITHUB: KeySettings = { account: "github" };
  const BITBUCKET: KeySettings = { account: "bitbucket" };
  const FOLLOW: KeySettings = { account: "follow" };

  beforeEach(() => {
    stage.globalSettings = BOTH_SETTINGS;
  });

  test("two GitHub slots and two Bitbucket slots on one page each start with the first pull request of their host", async () => {
    pullRequests = [second, newest];
    await startPlugin();
    const keys = [
      appear(at(0, 0), "bitbucket-first", BITBUCKET),
      appear(at(0, 1), "github-first", GITHUB),
      appear(at(0, 2), "bitbucket-next", BITBUCKET),
      appear(at(0, 3), "github-next", GITHUB),
    ];
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["XYZ-77", "ABC-20415", "No PR", "XYZ-417"]);
  });

  test("with only a GitHub token, a GitHub slot and an all-accounts slot on one page fill one list", async () => {
    stage.globalSettings = SETTINGS;
    pullRequests = [second, newest];
    await startPlugin();
    const keys = [appear(at(0, 0), "github", GITHUB), appear(at(0, 1), "all")];
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["ABC-20415", "XYZ-417"]);
  });

  test("the keys of an all-accounts group carry the chip of their host, and the keys of a GitHub group carry none", async () => {
    await startPlugin();
    const all = [appear(at(0, 0), "all-first"), appear(at(0, 1), "all-next")];
    const github = appear(at(1, 0), "github-first", GITHUB);
    await settle();
    expect([...all, github].map((key) => shown(key).at(-1))).toEqual(["GH", "BB", "billing"]);
  });

  test("follow slots on a deck without a saved choice show all accounts", async () => {
    await startPlugin();
    const keys = [appear(at(0, 0), "first", FOLLOW), appear(at(0, 1), "next", FOLLOW)];
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["ABC-20415", "XYZ-77"]);
  });

  test("a GitHub choice saved for deck 1 turns its follow slots to GitHub, and the follow slots of deck 2 still show all accounts", async () => {
    await startPlugin();
    const deckOne = [appear(at(0, 0), "deck-1-first", FOLLOW), appear(at(0, 1), "deck-1-next", FOLLOW)];
    const deckTwo = [appear(at(0, 0, "deck-2"), "deck-2-first", FOLLOW), appear(at(0, 1, "deck-2"), "deck-2-next", FOLLOW)];
    await settle();
    status.rememberOpened("deck-1", "mine", "github");
    await settle();
    expect(deckOne.map((key) => shown(key)[0])).toEqual(["ABC-20415", "No PR"]);
    expect(deckTwo.map((key) => shown(key)[0])).toEqual(["ABC-20415", "XYZ-77"]);
  });

  test("after a restart, follow slots show the choice that their deck saved, with no press", async () => {
    stage.globalSettings = { ...BOTH_SETTINGS, openedAccounts: { "deck-1": { mine: "bitbucket" } } };
    await startPlugin();
    const keys = [appear(at(0, 0), "first", FOLLOW), appear(at(0, 1), "next", FOLLOW)];
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["XYZ-77", "No PR"]);
  });

  test("with an expired Bitbucket token, the last key of the all-accounts group names it, and the GitHub group has no notice key", async () => {
    bitbucketSpy.mockImplementation(async () => json(401, { type: "error", error: { message: "Token is invalid" } }));
    await startPlugin();
    const all = [appear(at(0, 0), "all-first"), appear(at(0, 1), "all-next"), appear(at(0, 2), "all-last")];
    const github = [appear(at(1, 0), "github-first", GITHUB), appear(at(1, 1), "github-last", GITHUB)];
    await settle();
    expect(all.map((key) => shown(key)[0])).toEqual(["ABC-20415", "No PR", "Bitbucket"]);
    expect(shown(all[2])).toEqual(["Bitbucket", "token expired", "press to fix"]);
    expect(github.map((key) => shown(key)[0])).toEqual(["ABC-20415", "No PR"]);
  });

  test("a GitHub group with an expired GitHub token asks for a new one without a host name, as in the GitHub plugin", async () => {
    fetchSpy.mockResolvedValue(json(401, { message: "Bad credentials" }));
    await startPlugin();
    const first = appear(at(0, 0), "first", GITHUB);
    await settle();
    expect(shown(first)).toEqual(["Token", "expired", "press to fix"]);
  });

  test("Bitbucket slots whose token was removed ask for one on the first key of their group and call no Bitbucket API", async () => {
    await startPlugin();
    const first = appear(at(0, 0), "first", BITBUCKET);
    const next = appear(at(0, 1), "next", BITBUCKET);
    await settle();
    const [listener] = onDidReceiveGlobalSettings.mock.lastCall ?? [];
    listener({ settings: SETTINGS });
    bitbucketSpy.mockClear();
    await vi.advanceTimersByTimeAsync(BITBUCKET_POLL_INTERVAL_MS);
    expect(shown(first)).toEqual(["Add Bitbucket", "token", "press to fix"]);
    expect(shown(next)).toEqual(["No PR"]);
    expect(bitbucketSpy).not.toHaveBeenCalled();
  });

  test("a settings change moves a slot to the group of its new account in the same redraw", async () => {
    await startPlugin();
    const keys = [appear(at(0, 0), "first"), appear(at(0, 1), "next"), appear(at(0, 2), "last")];
    await settle();
    const settingsEvent = { action: keys[0], payload: { settings: BITBUCKET } };
    slot.onDidReceiveSettings(settingsEvent as unknown as DidReceiveSettingsEvent<KeySettings>);
    await settle();
    expect(keys.map((key) => shown(key)[0])).toEqual(["XYZ-77", "ABC-20415", "XYZ-77"]);
  });

  test("the count key of a GitHub group names GitHub, and a press opens only the GitHub pull requests", async () => {
    pullRequests = [oldest, second, newest];
    await startPlugin();
    appear(at(0, 0), "first", GITHUB);
    const last = appear(at(0, 1), "last", GITHUB);
    await settle();
    expect(shown(last)).toEqual(["+2", "more PRs", "on GitHub"]);
    await press(last);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(MORE_PRS_URL);
  });

  test("the shown choices are the accounts that the visible slots show, each once", async () => {
    stage.globalSettings = { ...BOTH_SETTINGS, openedAccounts: { "deck-1": { mine: "bitbucket" } } };
    await startPlugin();
    appear(at(0, 0), "github", GITHUB);
    appear(at(0, 1), "follow", FOLLOW);
    appear(at(0, 2), "github-again", GITHUB);
    appear(at(0, 3), "all");
    expect(slot.shownChoices()).toEqual(["github", "bitbucket", "all"]);
  });

  test("the account of a deck is the choice of its follow slots, and null on a deck without a follow slot", async () => {
    stage.globalSettings = { ...BOTH_SETTINGS, openedAccounts: { "deck-1": { mine: "bitbucket" } } };
    await startPlugin();
    appear(at(0, 0), "deck-1-github", GITHUB);
    appear(at(0, 1), "deck-1-follow", FOLLOW);
    appear(at(0, 0, "deck-2"), "deck-2-github", GITHUB);
    expect(["deck-1", "deck-2", "deck-3"].map((deviceId) => slot.accountOn(deviceId))).toEqual(["bitbucket", null, null]);
  });
});

test("offline before any answer, the first key says there is no data and opens nothing", async () => {
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await startPlugin();
  const first = appear(at(0, 0), "first");
  const next = appear(at(0, 1), "next");
  await settle();
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(shown(first)).toEqual(["No data", "offline"]);
  expect(shown(next)).toEqual(["No PR"]);
  await press(first);
  expect(openUrl).not.toHaveBeenCalled();
});

test("the offline age counts from the last good update", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
  await settle();
  expect(shown(key)).toEqual(expect.arrayContaining(["ABC-20415", "offline 4m"]));
});

test("a rate-limited key says until when it is paused", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  const resetSeconds = new Date(2026, 10, 25, 14, 5).getTime() / 1000;
  fetchSpy.mockResolvedValue(
    json(200, { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }, { "x-ratelimit-reset": String(resetSeconds) }),
  );
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(shown(key)).toEqual(expect.arrayContaining(["ABC-20415", "paused to 14:05"]));
});

describe("a token problem", () => {
  test("an expired token asks for a new one on the first key", async () => {
    fetchSpy.mockResolvedValue(json(401, { message: "Bad credentials" }));
    await startPlugin();
    const first = appear(at(0, 0), "first");
    const next = appear(at(0, 1), "next");
    await settle();
    expect(shown(first)).toEqual(["Token", "expired", "press to fix"]);
    expect(shown(next)).toEqual(["No PR"]);
    await press(first);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(TOKEN_PAGE_URL);
  });

  test("an SSO problem opens the token list to authorise it", async () => {
    fetchSpy.mockResolvedValue(json(403, { message: "Resource protected by organization SAML enforcement" }));
    await startPlugin();
    const first = appear(at(0, 0), "first");
    await settle();
    expect(shown(first)).toEqual(["Token", "needs SSO", "press to fix"]);
    await press(first);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(SSO_PAGE_URL);
  });

  test("a token without access opens the token page", async () => {
    fetchSpy.mockResolvedValue(json(403, { message: "Resource not accessible by personal access token" }));
    await startPlugin();
    const first = appear(at(0, 0), "first");
    await settle();
    expect(shown(first)).toEqual(["Token", "no access", "press to fix"]);
    await press(first);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(TOKEN_PAGE_URL);
  });
});

test("before the settings load, no key asks for a token", async () => {
  getGlobalSettings.mockReturnValueOnce(new Promise(() => {}));
  void startPlugin();
  const first = appear(at(0, 0), "first");
  await settle();
  expect(shown(first)).toEqual(["No PR"]);
});

test("a token added in the settings fills the keys", async () => {
  stage.globalSettings = {};
  await startPlugin();
  const key = appear(at(0, 0), "first");
  await settle();
  const [listener] = onDidReceiveGlobalSettings.mock.lastCall ?? [];
  listener({ settings: SETTINGS });
  await settle();
  expect(shown(key)[0]).toBe("ABC-20415");
});

test("while no key is visible, neither the start nor a wake-up calls GitHub", async () => {
  await startPlugin();
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
  await settle();
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("answers the settings page", async () => {
  await startPlugin();
  sendToPropertyInspector.mockClear();
  const request: PropertyInspectorRequest = { event: "getBuild" };
  await slot.onSendToPlugin({ payload: request } as unknown as SendToPluginEvent<PropertyInspectorRequest, KeySettings>);
  expect(sendToPropertyInspector).toHaveBeenCalledExactlyOnceWith({ event: "build", label: BUILD_LABEL });
});
