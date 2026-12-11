import type { PullRequest } from "../prs/pull-request";
import { githubFetch, json, pullRequest, type SearchFetch, tenantInfoAnswer, VIEWER_EMAIL } from "../test-support";

const BITBUCKET_PULL_REQUEST_URL = "https://bitbucket.org/acme/billing/pull-requests/10342";

export function bitbucketPullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return pullRequest({ host: "bitbucket", url: BITBUCKET_PULL_REQUEST_URL, ...overrides });
}

export const VIEWER_UUID = "{11111111-2222-4333-8444-555555555555}";
const BITBUCKET_HOST = "api.bitbucket.org";
const ALL_SCOPES = "read:user:bitbucket, read:workspace:bitbucket, read:repository:bitbucket, read:pullrequest:bitbucket";
const USER_PATH = "/2.0/user";
const WORKSPACES_PATH = "/2.0/user/workspaces";
const EMAILS_PATH = "/2.0/user/emails";
const LIST_PATH = /^\/2\.0\/workspaces\/[^/]+\/pullrequests\/[^/]+$/;
const REVIEW_LIST_PATH = /^\/2\.0\/repositories\/[^/]+\/[^/]+\/pullrequests$/;
const REPOSITORY_LIST_PATH = /^\/2\.0\/repositories\/[^/]+$/;
const REPOSITORY_PATH = /^\/2\.0\/repositories\/[^/]+\/[^/]+$/;
const DETAIL_PATH = /^\/2\.0\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/(statuses|mergeability\/checks)$/;

const PARTICIPANTS: Record<PullRequest["reviewDecision"], object[]> = {
  APPROVED: [{ state: "approved" }],
  CHANGES_REQUESTED: [{ state: "changes_requested" }],
  REVIEW_REQUIRED: [],
};

// The answer of the list call. Each entry also carries its fixture, so that the fake can answer the other calls.
// The destination hash follows the merge state, because on Bitbucket the merge state changes only when a branch moves.
export function listBody(prs: PullRequest[], size = prs.length): object {
  return {
    size,
    values: prs.map((pr) => ({
      id: pr.number,
      title: pr.title,
      draft: pr.isDraft,
      created_on: pr.createdAt,
      links: { html: { href: pr.url } },
      source: { branch: { name: pr.sourceBranch }, commit: { hash: `source-${pr.number}` } },
      destination: {
        branch: { name: pr.destinationBranch },
        commit: { hash: `destination-${pr.mergeStateStatus}` },
        repository: { full_name: `${pr.owner}/${pr.repository}` },
      },
      participants: PARTICIPANTS[pr.reviewDecision],
      fixture: pr,
    })),
  };
}

// The answer of a repository's PR list with the reviewer query. The user is a reviewer of each pull request, without
// a review state.
export function reviewListBody(prs: PullRequest[]): object {
  const body = listBody(prs) as { values: { participants: object[] }[] };
  for (const value of body.values) value.participants = [{ user: { uuid: VIEWER_UUID }, role: "REVIEWER", state: null }];
  return body;
}

export function repositoriesBody(slugs: string[], next?: string): object {
  return { values: slugs.map((slug) => ({ slug })), ...(next === undefined ? {} : { next }) };
}

const UNFINISHED_BUILD_STATES: Record<NonNullable<PullRequest["rollupState"]>, string> = { SUCCESS: "SUCCESSFUL", FAILURE: "FAILED", PENDING: "INPROGRESS" };

function buildsBody(pr: PullRequest): object {
  const { rollupState } = pr;
  if (rollupState === null) return { values: [] };
  const unfinished = pr.totalChecks - pr.finishedChecks;
  if (rollupState !== "SUCCESS" && unfinished === 0) {
    throw new Error(`The fixture #${pr.number} is ${rollupState} but every check is finished. Set finishedChecks below totalChecks.`);
  }
  if (rollupState === "SUCCESS" && pr.totalChecks === 0) {
    throw new Error(`The fixture #${pr.number} is SUCCESS without checks. Set finishedChecks and totalChecks.`);
  }
  if (rollupState === "SUCCESS" && unfinished > 0) {
    throw new Error(`The fixture #${pr.number} is SUCCESS but has unfinished checks. Set finishedChecks to totalChecks.`);
  }
  const unfinishedState = UNFINISHED_BUILD_STATES[rollupState];
  const states = [...Array.from({ length: pr.finishedChecks }, () => "SUCCESSFUL"), ...Array.from({ length: unfinished }, () => unfinishedState)];
  return { values: states.map((state) => ({ state })) };
}

function mergeabilityBody(pr: PullRequest): object {
  const standardCheck = (kind: string, hasPassed: boolean) => ({
    type: "standard_merge_check",
    status: hasPassed ? "PASSED" : "FAILED",
    check: { type: "standard_merge_check_definition", kind },
  });
  const hasConflicts = pr.mergeStateStatus === "DIRTY";
  return {
    values: [
      { type: "pullrequest_state_check", status: "PASSED" },
      { type: "git_mergeability_check", status: hasConflicts ? "FAILED" : "PASSED", reason: hasConflicts ? "conflicts" : "clean" },
      standardCheck("minimum_approvals", pr.reviewDecision === "APPROVED"),
      ...(pr.mergeStateStatus === "BEHIND" ? [standardCheck("maximum_commits_behind", false)] : []),
    ],
  };
}

export function repositoryBody(mainBranch: string): object {
  return { mainbranch: { name: mainBranch } };
}

function bitbucketPathOf(url: string): string | null {
  const { host, pathname } = new URL(url);
  return host === BITBUCKET_HOST ? pathname : null;
}

export function isRepositoryUrl(url: string): boolean {
  return REPOSITORY_PATH.test(bitbucketPathOf(url) ?? "");
}

export function isRepositoryListUrl(url: string): boolean {
  return REPOSITORY_LIST_PATH.test(bitbucketPathOf(url) ?? "");
}

export function isReviewListUrl(url: string): boolean {
  return REVIEW_LIST_PATH.test(bitbucketPathOf(url) ?? "");
}

export type OtherFetch = (url: string, init: RequestInit) => Response | Promise<Response>;
// jiraSites: the cloud id of each Jira site, by host. Any other *.atlassian.net host is no Jira site.
export type FakeBitbucketOptions = { workspaces?: string[]; jiraSites?: Record<string, string>; override?: (url: string) => Response | undefined };

// A fake Bitbucket. It answers the user, the workspaces, the emails, and the builds and merge state of each listed
// pull request, from the user's list or from a repository's reviewer list. It also answers the tenant_info of the Jira
// sites. `other` answers the list calls, the repository calls and the calls to other hosts.
export function bitbucketFetch(other: OtherFetch, { workspaces = ["acme"], jiraSites = {}, override }: FakeBitbucketOptions = {}) {
  const listed = new Map<string, PullRequest>();
  return async (url: string, init: RequestInit): Promise<Response> => {
    const tenantInfo = tenantInfoAnswer(url, jiraSites);
    if (tenantInfo !== null) return tenantInfo;
    const path = bitbucketPathOf(url);
    if (path === null) return other(url, init);
    const overridden = override?.(url);
    if (overridden !== undefined) return overridden;
    if (path === USER_PATH) return json(200, { uuid: VIEWER_UUID, display_name: "Nocture" }, { "x-oauth-scopes": ALL_SCOPES });
    if (path === WORKSPACES_PATH) return json(200, { values: workspaces.map((slug) => ({ workspace: { slug } })) });
    if (path === EMAILS_PATH) return json(200, { values: [{ email: VIEWER_EMAIL, is_primary: true, is_confirmed: true }] });
    const detail = DETAIL_PATH.exec(path);
    if (detail !== null) {
      const [, workspace, repository, number, kind] = detail;
      const pr = listed.get(`${workspace}/${repository}/${number}`);
      if (pr === undefined) return json(404, { type: "error", error: { message: "The fake listed no such pull request" } });
      return json(200, kind === "statuses" ? buildsBody(pr) : mergeabilityBody(pr));
    }
    const response = await other(url, init);
    if ((LIST_PATH.test(path) || REVIEW_LIST_PATH.test(path)) && response.ok) {
      const page = (await response.clone().json().catch(() => ({}))) as { values?: { fixture?: PullRequest }[] };
      for (const { fixture } of page.values ?? []) {
        if (fixture) listed.set(`${fixture.owner}/${fixture.repository}/${fixture.number}`, fixture);
      }
    }
    return response;
  };
}

export type HostsOptions = { workspaces?: string[]; jiraSites?: Record<string, string> };

// One fake fetch for both hosts: an address of the Bitbucket API goes to the fake Bitbucket, every other one to the
// fake GitHub, which also answers the tenant_info of the Jira sites.
export function hostsFetch(github: SearchFetch, bitbucket: OtherFetch, { workspaces, jiraSites }: HostsOptions = {}): OtherFetch {
  const fakeGitHub = githubFetch(github, { jiraSites });
  const fakeBitbucket = bitbucketFetch(bitbucket, { workspaces });
  return (url, init) => (new URL(url).host === BITBUCKET_HOST ? fakeBitbucket(url, init) : fakeGitHub(url, init));
}
