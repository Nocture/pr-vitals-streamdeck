import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import { DeviceType } from "@elgato/streamdeck";
import type { DidReceiveSettingsEvent, KeyUpEvent, SendToPluginEvent, WillDisappearEvent } from "@elgato/streamdeck";
import {
  bitbucketPullRequest,
  hostsFetch,
  isRepositoryListUrl,
  isRepositoryUrl,
  isReviewListUrl,
  listBody,
  type OtherFetch,
  repositoriesBody,
  repositoryBody,
  reviewListBody,
} from "../bitbucket/test-support";
import { TOKEN_PAGE_URL as BITBUCKET_TOKEN_PAGE_URL } from "../bitbucket/token-pages";
import { BUILD_LABEL } from "../build";
import { SVG_DATA_PREFIX } from "../face/svg";
import { FRAME_MS } from "../frame-timer";
import { GITHUB_API_URL } from "../github/rest";
import { TOKEN_PAGE_URL } from "../github/token-pages";
import { POLL_INTERVAL_MS as BITBUCKET_POLL_INTERVAL_MS } from "../hosts/bitbucket-poller";
import { POLL_INTERVAL_MS } from "../hosts/github-poller";
import { APPEAR_SETTLE_MS, PrStatus } from "../pr-status";
import { REVIEW_SEARCH } from "../github/query";
import { TOKENS_DOC_URL } from "../product";
import { PULSE_MS } from "../prs/failure-clock";
import type { PullRequest } from "../prs/pull-request";
import type { ListKind } from "../profiles";
import type { PropertyInspectorRequest } from "../property-inspector";
import type { KeySettings } from "../settings";
import { appear as sendWillAppear, createKey, type FakeKey, json, prNode, searchBody, type SearchFetch, stage, streamDeckMock, svgTexts } from "../test-support";
import { SummaryDeployAction, SummaryMineAction, SummaryReviewAction } from "./summary";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const { onSystemDidWakeUp, openUrl } = streamDeckMock.default.system;
const { switchToProfile } = streamDeckMock.default.profiles;
const { info } = streamDeckMock.default.logger;
const { sendToPropertyInspector } = streamDeckMock.default.ui;
const { onDidReceiveGlobalSettings } = streamDeckMock.default.settings;

const SETTINGS = { githubToken: "ghp_test" };
const BITBUCKET_SETTINGS = { bitbucketToken: "ATATT_test" };
const BOTH_SETTINGS = { ...SETTINGS, ...BITBUCKET_SETTINGS };
const SUMMARY_IDS: Record<ListKind, string> = {
  mine: "com.nocture.prvitals.summary-mine",
  deploy: "com.nocture.prvitals.summary-deploy",
  review: "com.nocture.prvitals.summary-review",
};
const TOP_LEFT = { deviceId: "deck-1", row: 0, column: 0 };
const MINUTE_MS = 60_000;
const GITHUB_MARK_START = '<path d="M130 4.5';
const BITBUCKET_CAP = /<rect x="116"[^>]*fill="#0052cc"/;
const UNAUTHORIZED = () => json(401, { type: "error", error: { message: "Token is invalid" } });

const running = prNode();
const failing = prNode({
  number: 9871,
  statusCheckRollup: {
    state: "FAILURE",
    contexts: { checkRunCountsByState: [{ state: "FAILURE", count: 1 }], statusContextCountsByState: [] },
  },
});
const passed = prNode({
  number: 9871,
  statusCheckRollup: {
    state: "SUCCESS",
    contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 1 }], statusContextCountsByState: [] },
  },
});

const toReview = prNode({ number: 501, url: "https://github.com/acme/billing/pull/501" });

const bitbucketRunning = bitbucketPullRequest();
const bitbucketFailing = bitbucketPullRequest({ number: 9871, rollupState: "FAILURE", finishedChecks: 0, totalChecks: 1 });
const bitbucketToReview = bitbucketPullRequest({ number: 501, url: "https://bitbucket.org/acme/billing/pull-requests/501" });

let pullRequests: object[];
let reviewRequests: object[];
let fetchSpy: Mock<SearchFetch>;
let bitbucketPrs: PullRequest[];
// The reviewer list of each Bitbucket repository of the workspace acme, or the answer of its call.
let reviewsByRepo: Record<string, PullRequest[] | Response | Promise<Response>>;
let bitbucketSpy: Mock<OtherFetch>;
let status: PrStatus;
let summaries: Record<ListKind, SummaryMineAction | SummaryDeployAction | SummaryReviewAction>;

// Resolves when the plugin has read the global settings.
function startPlugin(): Promise<void> {
  status = new PrStatus();
  summaries = { mine: new SummaryMineAction(status), deploy: new SummaryDeployAction(status), review: new SummaryReviewAction(status) };
  return status.start();
}

type SummaryKeyOptions = { deviceType?: number; settings?: KeySettings; column?: number };

// The column tells two keys of one action apart.
function appear(list: ListKind, { deviceType = DeviceType.StreamDeckXL, settings = {}, column = 0 }: SummaryKeyOptions = {}): FakeKey {
  const key = createKey({ ...TOP_LEFT, column }, `${list}-${column}`, { manifestId: SUMMARY_IDS[list], deviceType, settings });
  stage.keys = [...stage.keys, key];
  sendWillAppear(summaries[list], key);
  return key;
}

function disappear(list: ListKind, key: FakeKey): void {
  stage.keys = stage.keys.filter((candidate) => candidate !== key);
  summaries[list].onWillDisappear({ action: key } as unknown as WillDisappearEvent<KeySettings>);
}

function press(list: ListKind, key: FakeKey): Promise<void> {
  return summaries[list].onKeyUp({ action: key } as unknown as KeyUpEvent<KeySettings>);
}

function wakeUp(): void {
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
}

// Resolves the answer that the fake holds back, so that a test can act while a call waits.
function heldAnswer(): { answer: Promise<Response>; release: (response: Response) => void } {
  let release: (response: Response) => void = () => {};
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer, release };
}

function reviewListCalls(): number {
  return bitbucketSpy.mock.calls.filter(([url]) => isReviewListUrl(url)).length;
}

// Lets the poll and the redraws after it finish.
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(APPEAR_SETTLE_MS);
}

function lastSvg(key: FakeKey): string {
  const image = key.setImage.mock.lastCall?.[0] ?? "";
  return decodeURIComponent(image.slice(SVG_DATA_PREFIX.length));
}

function shown(key: FakeKey): string[] {
  return svgTexts(lastSvg(key));
}

function searchOf(init: RequestInit): string {
  return JSON.parse(String(init.body)).variables?.search ?? "";
}

function searches(): string[] {
  return fetchSpy.mock.calls.map(([, init]) => searchOf(init));
}

function backgroundColor(key: FakeKey): string | undefined {
  return lastSvg(key).match(/<rect [^>]*fill="(#[0-9a-f]{6})"/)?.[1];
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  stage.keys = [];
  stage.globalSettings = SETTINGS;
  pullRequests = [running, failing];
  reviewRequests = [toReview, failing];
  fetchSpy = vi.fn<SearchFetch>(async (url: string, init: RequestInit) => {
    if (url.startsWith(`${GITHUB_API_URL}/repos/`)) return json(200, { default_branch: "main" });
    return json(200, searchBody(searchOf(init).startsWith(REVIEW_SEARCH) ? reviewRequests : pullRequests));
  });
  bitbucketPrs = [bitbucketRunning, bitbucketFailing];
  reviewsByRepo = { billing: [bitbucketToReview, bitbucketFailing] };
  bitbucketSpy = vi.fn<OtherFetch>(async (url) => {
    if (isRepositoryUrl(url)) return json(200, repositoryBody("main"));
    if (isRepositoryListUrl(url)) return json(200, repositoriesBody(Object.keys(reviewsByRepo)));
    if (!isReviewListUrl(url)) return json(200, listBody(bitbucketPrs));
    const answer = reviewsByRepo[new URL(url).pathname.split("/")[4]];
    return Array.isArray(answer) ? json(200, reviewListBody(answer)) : answer;
  });
  vi.stubGlobal("fetch", hostsFetch(fetchSpy, bitbucketSpy));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("shows the My PRs summary in the chosen style", async () => {
  stage.globalSettings = { ...SETTINGS, mineStyle: "ledger" };
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "failing", "1", "running"]);
});

test("a My PRs key without a style setting shows the Scoreboard", async () => {
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "0", "1"]);
});

test("a Deploy key without a style setting shows Signal", async () => {
  pullRequests = [running];
  await startPlugin();
  const key = appear("deploy");
  await settle();
  expect(shown(key)).toEqual(["Deploy", "0", "approved"]);
});

test("an unknown style falls back to each key's own default", async () => {
  stage.globalSettings = { ...SETTINGS, mineStyle: "neon", deployStyle: "neon" };
  pullRequests = [running];
  await startPlugin();
  const mineKey = appear("mine");
  const deployKey = appear("deploy");
  await settle();
  expect(shown(mineKey)).toEqual(["My PRs", "1", "0", "0", "1"]);
  expect(shown(deployKey)).toEqual(["Deploy", "0", "approved"]);
});

test("a press switches the XL to the PR Vitals list profile of the key", async () => {
  await startPlugin();
  const mine = appear("mine");
  const deploy = appear("deploy");
  const review = appear("review");
  await settle();
  await press("mine", mine);
  await press("deploy", deploy);
  await press("review", review);
  expect(switchToProfile.mock.calls).toEqual([
    ["deck-1", "profiles/PR Vitals - My PRs XL"],
    ["deck-1", "profiles/PR Vitals - Deploy XL"],
    ["deck-1", "profiles/PR Vitals - Review XL"],
  ]);
});

test("a press on a Mini switches to its own profile", async () => {
  await startPlugin();
  const key = appear("mine", { deviceType: DeviceType.StreamDeckMini });
  await settle();
  await press("mine", key);
  expect(switchToProfile.mock.calls).toEqual([["deck-1", "profiles/PR Vitals - My PRs Mini"]]);
});

test("a press on a deck without a bundled profile switches nothing", async () => {
  await startPlugin();
  const key = appear("mine", { deviceType: DeviceType.StreamDeckMobile });
  await settle();
  await press("mine", key);
  expect(switchToProfile).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith("No bundled profile for device type 3");
});

test("without a token the summary key asks for one and its press opens the token steps of both hosts", async () => {
  stage.globalSettings = {};
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "Add a", "token"]);
  await press("mine", key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(TOKENS_DOC_URL);
  expect(switchToProfile).not.toHaveBeenCalled();
});

test("with both tokens expired, the token face names GitHub and its press opens the GitHub token page", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  fetchSpy.mockImplementation(async () => json(401, { message: "Bad credentials" }));
  bitbucketSpy.mockImplementation(async () => UNAUTHORIZED());
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "GitHub", "token expired"]);
  await press("mine", key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(TOKEN_PAGE_URL);
});

test("an offline summary dims the last face and says how old it is", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = { ...SETTINGS, mineStyle: "signal" };
  await startPlugin();
  const key = appear("mine");
  await settle();
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
  const [wakeUpListener] = onSystemDidWakeUp.mock.lastCall ?? [];
  wakeUpListener();
  await settle();
  const offline = lastSvg(key);
  expect(offline).toContain('<g opacity="0.4">');
  expect(shown(key)).toEqual(["My PRs", "2", "1", "failing", "1", "My PRs", "offline 4m"]);
  // The failing count blinks on a live face, but a stale face stays still.
  await vi.advanceTimersByTimeAsync(FRAME_MS);
  expect(lastSvg(key)).toBe(offline);
});

test("a rate-limited summary says until when it is paused", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const key = appear("mine");
  await settle();
  const resetSeconds = new Date(2026, 10, 25, 14, 5).getTime() / 1000;
  fetchSpy.mockResolvedValue(
    json(200, { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] }, { "x-ratelimit-reset": String(resetSeconds) }),
  );
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(shown(key).at(-1)).toBe("until 14:05");
});

test("blinks while a counted PR fails", async () => {
  stage.globalSettings = { ...SETTINGS, mineStyle: "signal" };
  await startPlugin();
  const key = appear("mine");
  await settle();
  const colors = [backgroundColor(key)];
  await vi.advanceTimersByTimeAsync(FRAME_MS);
  colors.push(backgroundColor(key));
  // An odd frame after the 5 minutes that a PR key pulses.
  await vi.advanceTimersByTimeAsync(PULSE_MS);
  colors.push(backgroundColor(key));
  expect(colors).toEqual(["#d0312a", "#8f1d16", "#8f1d16"]);
});

test("a calm summary key is not painted again while the other one blinks", async () => {
  await startPlugin();
  const mine = appear("mine");
  const deploy = appear("deploy");
  await settle();
  mine.setImage.mockClear();
  deploy.setImage.mockClear();
  await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  expect(mine.setImage).toHaveBeenCalledTimes(2);
  expect(deploy.setImage).not.toHaveBeenCalled();
});

test("the frame timer stops once the failing PR passes", async () => {
  pullRequests = [failing];
  await startPlugin();
  appear("mine");
  await settle();
  pullRequests = [passed];
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  const frameWhenPassed = status.frame;
  expect(frameWhenPassed).toBeGreaterThan(0);
  await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  expect(status.frame).toBe(frameWhenPassed);
});

test("answers the settings page", async () => {
  await startPlugin();
  sendToPropertyInspector.mockClear();
  const request: PropertyInspectorRequest = { event: "getBuild" };
  await summaries.mine.onSendToPlugin({ payload: request } as unknown as SendToPluginEvent<PropertyInspectorRequest, KeySettings>);
  expect(sendToPropertyInspector).toHaveBeenCalledExactlyOnceWith({ event: "build", label: BUILD_LABEL });
});

test("a Review key shows Signal by default with the PRs that wait for your review", async () => {
  await startPlugin();
  const key = appear("review");
  await settle();
  expect(shown(key)).toEqual(["Review", "2", "to review", "1", "1"]);
});

test("asks for the review requests only while a Review key is visible", async () => {
  await startPlugin();
  appear("mine");
  await settle();
  expect(searches().some((search) => search.startsWith(REVIEW_SEARCH))).toBe(false);
  appear("review");
  await settle();
  expect(searches().filter((search) => search.startsWith(REVIEW_SEARCH))).toHaveLength(1);
});

test("an offline Review key keeps the last count and says how old it is", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const key = appear("review");
  await settle();
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
  expect(shown(key)).toEqual(["Review", "2", "to review", "1", "1", "Review", "offline 4m"]);
});

test("a failed review search marks only the Review key offline and keeps My PRs fresh", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const mine = appear("mine");
  const review = appear("review");
  await settle();
  fetchSpy.mockImplementation(async (url: string, init: RequestInit) =>
    searchOf(init).startsWith(REVIEW_SEARCH) ? json(502, {}) : json(200, searchBody(pullRequests)),
  );
  await vi.advanceTimersByTimeAsync(4 * MINUTE_MS);
  expect(shown(mine)).toEqual(["My PRs", "2", "1", "0", "1"]);
  expect(shown(review)).toEqual(["Review", "2", "to review", "1", "1", "Review", "offline 4m"]);
});

test("with only a GitHub token, the key looks as in the GitHub plugin: the mark, a notice without a host name, Token expired", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(lastSvg(key)).toContain(GITHUB_MARK_START);
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(shown(key).slice(-2)).toEqual(["My PRs", "offline 2m"]);
  fetchSpy.mockImplementation(async () => json(401, { message: "Bad credentials" }));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(shown(key)).toEqual(["My PRs", "Token", "expired"]);
  expect(lastSvg(key)).toContain(GITHUB_MARK_START);
});

test("with both tokens, a GitHub key names no host, as in the GitHub plugin: offline 2m, then Token expired", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BOTH_SETTINGS;
  await startPlugin();
  const key = appear("mine", { settings: { account: "github" } });
  await settle();
  fetchSpy.mockRejectedValue(new TypeError("fetch failed"));
  await vi.advanceTimersByTimeAsync(2 * POLL_INTERVAL_MS);
  expect(shown(key).slice(-2)).toEqual(["My PRs", "offline 2m"]);
  fetchSpy.mockImplementation(async () => json(401, { message: "Bad credentials" }));
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(shown(key)).toEqual(["My PRs", "Token", "expired"]);
});

test("with only a Bitbucket token, the band has the blue cap and no GitHub mark", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "0", "1"]);
  expect(lastSvg(key)).toMatch(BITBUCKET_CAP);
  expect(lastSvg(key)).not.toContain(GITHUB_MARK_START);
});

test("with both tokens, My PRs counts the pull requests of both hosts and has no cap", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  bitbucketPrs = [bitbucketRunning];
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "3", "1", "0", "2"]);
  expect(lastSvg(key)).not.toContain('x="116"');
});

test("with an expired Bitbucket token, My PRs counts GitHub and names Bitbucket with its token problem", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  bitbucketSpy.mockImplementation(async () => UNAUTHORIZED());
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "0", "1", "Bitbucket", "token expired"]);
  expect(lastSvg(key)).not.toContain("<g opacity");
});

test("while Bitbucket has not answered yet, My PRs counts GitHub and says that Bitbucket is loading", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  bitbucketSpy.mockImplementation(() => new Promise<Response>(() => {}));
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "0", "1", "Bitbucket", "loading"]);
});

test("while neither host has answered, My PRs shows the loading face", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  fetchSpy.mockImplementation(() => new Promise<Response>(() => {}));
  bitbucketSpy.mockImplementation(() => new Promise<Response>(() => {}));
  await startPlugin();
  const key = appear("mine");
  await settle();
  expect(shown(key)).toEqual(["My PRs", "Loading"]);
});

test("a Bitbucket pause names Bitbucket and the end of the pause, and the GitHub count stays live", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = { ...BOTH_SETTINGS, mineStyle: "signal" };
  await startPlugin();
  const key = appear("mine");
  await settle();
  // The answer comes at 10:01, one poll after the start. So the pause ends at 14:05.
  const RETRY_AFTER_SECONDS = 4 * 60 * 60 + 4 * 60;
  bitbucketSpy.mockImplementation(async () => json(429, {}, { "Retry-After": String(RETRY_AFTER_SECONDS) }));
  await vi.advanceTimersByTimeAsync(BITBUCKET_POLL_INTERVAL_MS);
  expect(shown(key).slice(-2)).toEqual(["Bitbucket", "until 14:05"]);
  expect(lastSvg(key)).not.toContain("<g opacity");
});

test("a GitHub key and a Bitbucket key of My PRs each count the pull requests of their own account", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  bitbucketPrs = [bitbucketRunning];
  await startPlugin();
  const github = appear("mine", { settings: { account: "github" } });
  const bitbucket = appear("mine", { settings: { account: "bitbucket" }, column: 1 });
  await settle();
  expect(shown(github)).toEqual(["My PRs", "2", "1", "0", "1"]);
  expect(shown(bitbucket)).toEqual(["My PRs", "1", "0", "0", "1"]);
});

test("a GitHub key has the GitHub mark, a Bitbucket key the blue cap, and a key for all accounts no cap", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  await startPlugin();
  const github = appear("mine", { settings: { account: "github" } });
  const bitbucket = appear("mine", { settings: { account: "bitbucket" }, column: 1 });
  const all = appear("mine", { column: 2 });
  await settle();
  expect(lastSvg(github)).toContain(GITHUB_MARK_START);
  expect(lastSvg(bitbucket)).toMatch(BITBUCKET_CAP);
  expect(lastSvg(all)).not.toContain('x="116"');
});

test("a press on a Bitbucket key saves its choice for the deck before it switches the profile", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  await startPlugin();
  const key = appear("mine", { settings: { account: "bitbucket" } });
  await settle();
  const rememberOpened = vi.spyOn(status, "rememberOpened");
  await press("mine", key);
  expect(rememberOpened).toHaveBeenCalledExactlyOnceWith("deck-1", "mine", "bitbucket");
  expect(rememberOpened.mock.invocationCallOrder[0]).toBeLessThan(switchToProfile.mock.invocationCallOrder[0]);
});

test("a settings change from all accounts to GitHub redraws the key with the GitHub count", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  bitbucketPrs = [bitbucketRunning];
  await startPlugin();
  const key = appear("mine");
  await settle();
  const settings: KeySettings = { account: "github" };
  summaries.mine.onDidReceiveSettings({ action: key, payload: { settings } } as unknown as DidReceiveSettingsEvent<KeySettings>);
  await settle();
  expect(shown(key)).toEqual(["My PRs", "2", "1", "0", "1"]);
});

test("a Bitbucket key whose token was removed asks for one, calls no Bitbucket API, and its press opens the token page", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  await startPlugin();
  const key = appear("mine", { settings: { account: "bitbucket" } });
  await settle();
  const [listener] = onDidReceiveGlobalSettings.mock.lastCall ?? [];
  listener({ settings: SETTINGS });
  bitbucketSpy.mockClear();
  await vi.advanceTimersByTimeAsync(BITBUCKET_POLL_INTERVAL_MS);
  expect(shown(key)).toEqual(["My PRs", "Add Bitbucket", "token"]);
  expect(bitbucketSpy).not.toHaveBeenCalled();
  await press("mine", key);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith(BITBUCKET_TOKEN_PAGE_URL);
  expect(switchToProfile).not.toHaveBeenCalled();
});

test("a summary key set to follow counts all accounts, whatever choice the deck saved for the list", async () => {
  stage.globalSettings = { ...BOTH_SETTINGS, openedAccounts: { "deck-1": { mine: "github" } } };
  bitbucketPrs = [bitbucketRunning];
  await startPlugin();
  const key = appear("mine", { settings: { account: "follow" } });
  await settle();
  expect(shown(key)).toEqual(["My PRs", "3", "1", "0", "2"]);
});

test("a Bitbucket key with a failing pull request blinks beside a calm GitHub key of the same action", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  pullRequests = [passed];
  bitbucketPrs = [bitbucketFailing];
  await startPlugin();
  appear("mine", { settings: { account: "github" } });
  const bitbucket = appear("mine", { settings: { account: "bitbucket" }, column: 1 });
  await settle();
  bitbucket.setImage.mockClear();
  await vi.advanceTimersByTimeAsync(2 * FRAME_MS);
  expect(bitbucket.setImage).toHaveBeenCalledTimes(2);
});

test("the shown choices are the accounts of the visible keys, each once", async () => {
  stage.globalSettings = BOTH_SETTINGS;
  await startPlugin();
  appear("mine", { settings: { account: "github" } });
  appear("mine", { settings: { account: "bitbucket" }, column: 1 });
  appear("mine", { settings: { account: "github" }, column: 2 });
  expect(summaries.mine.shownChoices()).toEqual(["github", "bitbucket"]);
});

test("after a long sleep, a Review key for both hosts counts the fresh GitHub requests and names the age of the Bitbucket list", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BOTH_SETTINGS;
  reviewRequests = [toReview];
  reviewsByRepo = { billing: [bitbucketToReview] };
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: new Promise<Response>(() => {}) };
  vi.setSystemTime(new Date(2026, 10, 25, 18, 0));
  wakeUp();
  await settle();
  expect(shown(key)).toEqual(["Review", "2", "to review", "2", "Bitbucket", "8h old"]);
  expect(lastSvg(key)).not.toContain("<g opacity");
});

test("a Bitbucket Review key that comes back within 5 minutes keeps its count without a new scan", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  disappear("review", key);
  await vi.advanceTimersByTimeAsync(2 * MINUTE_MS);
  const again = appear("review");
  await settle();
  expect(reviewListCalls()).toBe(1);
  expect(shown(again)).toEqual(["Review", "2", "to review", "1", "1"]);
  await vi.advanceTimersByTimeAsync(3 * MINUTE_MS);
  expect(reviewListCalls()).toBe(2);
});

test("one failed Bitbucket review scan keeps the last count without a notice, and the second in a row says it is offline", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BITBUCKET_SETTINGS;
  reviewsByRepo = { billing: [bitbucketToReview], shop: [bitbucketFailing] };
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: [], shop: json(500, { type: "error", error: { message: "Something broke" } }) };
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  expect(shown(key)).toEqual(["Review", "2", "to review", "1", "1"]);
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  expect(shown(key)).toEqual(["Review", "2", "to review", "1", "1", "Review", "offline 10m"]);
});

test("a good Bitbucket review scan between two failed ones starts the count again", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  const broken = () => json(500, { type: "error", error: { message: "Something broke" } });
  reviewsByRepo = { billing: broken() };
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  reviewsByRepo = { billing: [bitbucketToReview] };
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  reviewsByRepo = { billing: broken() };
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  expect(shown(key)).toEqual(["Review", "1", "to review", "1"]);
});

test("before any Bitbucket review count, one failed scan says there is no data", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  reviewsByRepo = { billing: json(500, { type: "error", error: { message: "Something broke" } }) };
  await startPlugin();
  const key = appear("review");
  await settle();
  expect(shown(key).at(-1)).toBe("offline");
});

test("after a long sleep, one failed Bitbucket review scan says offline at once", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: json(500, { type: "error", error: { message: "Something broke" } }) };
  vi.setSystemTime(new Date(2026, 10, 25, 18, 0));
  wakeUp();
  await settle();
  expect(shown(key).at(-1)).toBe("offline 8h");
});

test("a new Bitbucket token drops the review count of the old token", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  bitbucketSpy.mockImplementation(() => new Promise<Response>(() => {}));
  const [listener] = onDidReceiveGlobalSettings.mock.lastCall ?? [];
  listener({ settings: { bitbucketToken: "ATATT_other" } });
  await settle();
  expect(shown(key)).toEqual(["Review", "Loading"]);
});

test("a rate-limited Bitbucket review scan says until when it is paused", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: json(429, {}, { "Retry-After": String(4 * 60 * 60) }) };
  await vi.advanceTimersByTimeAsync(5 * MINUTE_MS);
  expect(shown(key).at(-1)).toBe("until 14:05");
});

test("after a long sleep, the Bitbucket Review key dims the old count and says how old it is until the new scan ends", async () => {
  vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
  stage.globalSettings = BITBUCKET_SETTINGS;
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: new Promise<Response>(() => {}) };
  vi.setSystemTime(new Date(2026, 10, 25, 18, 0));
  wakeUp();
  await settle();
  expect(shown(key)).toEqual(["Review", "2", "to review", "1", "1", "Review", "8h old"]);
  expect(lastSvg(key)).toContain('<g opacity="0.4">');
});

test("a Bitbucket review scan that a newer scan replaced never shows its count", async () => {
  stage.globalSettings = BITBUCKET_SETTINGS;
  const held = heldAnswer();
  reviewsByRepo = { billing: held.answer };
  await startPlugin();
  const key = appear("review");
  await settle();
  reviewsByRepo = { billing: [bitbucketToReview] };
  wakeUp();
  await settle();
  held.release(json(200, reviewListBody([bitbucketToReview, bitbucketFailing])));
  await settle();
  expect(shown(key)).toEqual(["Review", "1", "to review", "1"]);
});
