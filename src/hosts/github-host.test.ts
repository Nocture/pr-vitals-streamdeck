import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import { APPROVED_PRS_URL } from "../github/pages";
import { REVIEW_SEARCH } from "../github/query";
import { SSO_PAGE_URL } from "../github/token-pages";
import { githubFetch, json, prNode, pullRequest, searchBody, type SearchFetch } from "../test-support";
import { GitHubHost } from "./github-host";
import { POLL_INTERVAL_MS } from "./github-poller";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const TOKEN = "ghp_secret";
const REPOSITORY_URL_PREFIX = "https://api.github.com/repos/";

let fetchSpy: Mock<SearchFetch>;
let host: GitHubHost;

function reviewSearchCount(): number {
  return fetchSpy.mock.calls.filter(([, init]) => JSON.parse(String(init.body)).variables.search.startsWith(REVIEW_SEARCH)).length;
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchSpy = vi.fn<SearchFetch>(async (url) =>
    url.startsWith(REPOSITORY_URL_PREFIX) ? json(200, { default_branch: "master" }) : json(200, searchBody([prNode()])),
  );
  vi.stubGlobal("fetch", githubFetch(fetchSpy));
  host = new GitHubHost(() => {});
});

afterEach(() => {
  host.setVisible(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the Deploy list opens the page of the approved pull requests", () => {
  expect(host.listUrl("deploy")).toBe(APPROVED_PRS_URL);
});

test("a token that needs SSO opens the list of tokens", () => {
  expect(host.tokenPageOf("sso")).toBe(SSO_PAGE_URL);
});

test("without a token there is no source to show", () => {
  host.setToken(null);
  expect(host.sourceOptions()).toEqual([]);
});

test("the review search joins the polls while a Review key is visible, and leaves them after", async () => {
  host.setVisible(true);
  host.setReviewVisible(true);
  host.setToken(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(reviewSearchCount()).toBe(1);
  host.setReviewVisible(false);
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
  expect(reviewSearchCount()).toBe(1);
});

test("the default branch of a repo is known only after it loaded", async () => {
  const pr = pullRequest();
  host.setToken(TOKEN);
  expect(host.defaultBranchOf(pr)).toBeUndefined();
  expect(await host.loadDefaultBranches([pr], 0)).toBe(true);
  expect(host.defaultBranchOf(pr)).toBe("master");
});
