import type { PullRequest } from "../prs/pull-request";
import { BitbucketRateLimitError, BitbucketRequestError } from "./errors";
import { bitbucketGet, bitbucketGetNext, callBitbucket } from "./http";
import type { MergeabilityCache } from "./mergeability-cache";
import {
  type ListedPullRequest,
  type Mergeability,
  nextPageOf,
  parseBuilds,
  parseMergeability,
  parsePullRequestPage,
  type PullRequestPage,
  repositorySlugsOf,
  toPullRequest,
  waitingForReview,
} from "./parse";

export const MAX_PULL_REQUESTS = 50;
const MAX_PARALLEL_PULL_REQUESTS = 4;
const LIST_FIELDS = [
  "values.id",
  "values.title",
  "values.draft",
  "values.created_on",
  "values.links.html.href",
  "values.source.branch.name",
  "values.source.commit.hash",
  "values.destination.branch.name",
  "values.destination.commit.hash",
  "values.destination.repository.full_name",
  "values.participants.state",
];
const LIST_QUERY = { state: "OPEN", pagelen: "50", sort: "-created_on", fields: ["size", ...LIST_FIELDS].join(",") };
const REVIEW_LIST_FIELDS = [...LIST_FIELDS, "values.participants.user.uuid"].join(",");
const REPOSITORIES_QUERY = { pagelen: "100", fields: "next,values.slug" };
const BUILDS_QUERY = { pagelen: "100", fields: "values.state" };
const HTTP_NOT_FOUND = 404;

// totalCount: the sum of the workspaces' sizes. callCount: the calls to Bitbucket that the read made.
export type MyPullRequests = { prs: PullRequest[]; totalCount: number; callCount: number };

type Get = (path: string, query?: Record<string, string>) => Promise<unknown>;

export type PullRequestSource = {
  token: string;
  viewerUuid: string;
  workspaces: string[];
  cache: MergeabilityCache;
  nowMs: number;
  warn: (message: string) => void;
};

/** The user's open pull requests in the shown workspaces. The newest MAX_PULL_REQUESTS get their builds and merge state. */
export async function fetchMyPullRequests(source: PullRequestSource): Promise<MyPullRequests> {
  let callCount = 0;
  const countCall = () => {
    callCount += 1;
  };
  const hooks = { warn: source.warn, beforeAttempt: countCall };
  const get: Get = (path, query) => callBitbucket(hooks, () => bitbucketGet(source.token, path, query));
  const pages = await Promise.all(source.workspaces.map((workspace) => fetchPage(get, source.viewerUuid, workspace)));
  const listed = pages
    .flatMap((page) => page.pullRequests)
    .sort((first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt))
    .slice(0, MAX_PULL_REQUESTS);
  const prs: PullRequest[] = [];
  for (let start = 0; start < listed.length; start += MAX_PARALLEL_PULL_REQUESTS) {
    const batch = listed.slice(start, start + MAX_PARALLEL_PULL_REQUESTS);
    prs.push(...(await Promise.all(batch.map((pullRequest) => complete(get, source, pullRequest)))));
  }
  source.cache.keepOnly(new Set(listed.map(identityOf)));
  return { prs, totalCount: pages.reduce((total, page) => total + page.size, 0), callCount };
}

// beforeCall runs before each try of a call, so that the caller can space the calls.
export type ReviewRequestSource = {
  token: string;
  viewerUuid: string;
  workspaces: string[];
  beforeCall: () => Promise<void>;
  warn: (message: string) => void;
};

/**
 * The open pull requests in the workspaces that wait for the user's review, with their builds. Bitbucket has no
 * call for them across a workspace, so this asks each repository, one call after the other.
 */
export async function fetchReviewRequests(source: ReviewRequestSource): Promise<PullRequest[]> {
  const hooks = { warn: source.warn, beforeAttempt: source.beforeCall };
  const get: Get = (path, query) => callBitbucket(hooks, () => bitbucketGet(source.token, path, query));
  const getNext = (url: string) => callBitbucket(hooks, () => bitbucketGetNext(source.token, url));
  const prs: PullRequest[] = [];
  for (const workspace of source.workspaces) {
    const repositoriesPath = `/repositories/${encodeURIComponent(workspace)}`;
    let page = await get(repositoriesPath, REPOSITORIES_QUERY);
    const slugs = repositorySlugsOf(page);
    for (let next = nextPageOf(page); next !== null; next = nextPageOf(page)) {
      page = await getNext(next);
      slugs.push(...repositorySlugsOf(page));
    }
    for (const slug of slugs) {
      for (const listed of await waitingIn(get, source, workspace, slug)) {
        prs.push(toPullRequest(listed, parseBuilds(await get(`${pathOf(listed)}/statuses`, BUILDS_QUERY)), null));
      }
    }
  }
  return prs;
}

// A repository that is gone since the repository list counts as one without pull requests.
async function waitingIn(get: Get, source: ReviewRequestSource, workspace: string, slug: string): Promise<ListedPullRequest[]> {
  const path = `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(slug)}/pullrequests`;
  const query = { state: "OPEN", q: `reviewers.uuid="${source.viewerUuid}"`, pagelen: "50", sort: "-created_on", fields: REVIEW_LIST_FIELDS };
  try {
    return waitingForReview(await get(path, query), source.viewerUuid);
  } catch (error) {
    if (!(error instanceof BitbucketRequestError && error.status === HTTP_NOT_FOUND)) throw error;
    source.warn(`The repository ${workspace}/${slug} is gone: ${error.message}`);
    return [];
  }
}

async function fetchPage(get: Get, viewerUuid: string, workspace: string): Promise<PullRequestPage> {
  const path = `/workspaces/${encodeURIComponent(workspace)}/pullrequests/${encodeURIComponent(viewerUuid)}`;
  return parsePullRequestPage(await get(path, LIST_QUERY));
}

async function complete(get: Get, source: PullRequestSource, listed: ListedPullRequest): Promise<PullRequest> {
  const [builds, mergeability] = await Promise.all([
    get(`${pathOf(listed)}/statuses`, BUILDS_QUERY).then(parseBuilds),
    listed.isDraft ? null : mergeabilityOf(get, source, listed),
  ]);
  return toPullRequest(listed, builds, mergeability);
}

// null: Bitbucket did not answer, or the endpoint is paused after a rate limit. A refused token is thrown.
// A failed answer is stored like a good one, so a lasting failure does not cost a call on every poll.
async function mergeabilityOf(get: Get, { cache, nowMs, warn }: PullRequestSource, listed: ListedPullRequest): Promise<Mergeability | null> {
  const identity = identityOf(listed);
  const signature = `${listed.sourceHash}:${listed.destinationHash}:${listed.approvals}:${listed.hasChangesRequested}`;
  const known = cache.get(identity, signature, nowMs);
  if (known !== undefined) return known;
  if (cache.isPaused(nowMs)) return null;
  try {
    const mergeability = parseMergeability(await get(`${pathOf(listed)}/mergeability/checks`));
    cache.set(identity, signature, mergeability, nowMs);
    return mergeability;
  } catch (error) {
    if (error instanceof BitbucketRateLimitError) cache.pauseUntil(error.resetMs);
    else if (error instanceof BitbucketRequestError) cache.set(identity, signature, null, nowMs);
    else throw error;
    warn(`The mergeability of ${identity} is unknown: ${error.message}`);
    return null;
  }
}

function pathOf({ workspace, repository, number }: ListedPullRequest): string {
  return `/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repository)}/pullrequests/${number}`;
}

function identityOf({ workspace, repository, number }: ListedPullRequest): string {
  return `${workspace}/${repository}#${number}`;
}
