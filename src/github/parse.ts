import { GitHubRequestError } from "./errors";
import type { PullRequest } from "../prs/pull-request";
import type { CommitStatus, CommitStatusIds, MyPullRequests } from "./types";

const FINISHED_CHECK_STATES = ["SUCCESS", "NEUTRAL", "SKIPPED"] as const;

const HTTP_OK = 200;
const UNEXPECTED_RESPONSE = "Unexpected GitHub response";

const MERGE_STATES: readonly string[] = ["BEHIND", "DIRTY"];
const ROLLUP_STATES: Record<string, PullRequest["rollupState"]> = {
  SUCCESS: "SUCCESS",
  FAILURE: "FAILURE",
  ERROR: "FAILURE",
  PENDING: "PENDING",
  EXPECTED: "PENDING",
};

type StateCount = { state: string; count: number };

type Node = Record<string, any>;

export function parseMyPullRequests(body: unknown): MyPullRequests {
  const search = (body as { data?: { search?: Node } } | null)?.data?.search;
  if (!search || !Array.isArray(search.nodes) || typeof search.issueCount !== "number") {
    throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  }
  const nodes: (Node | null)[] = search.nodes;
  const found = nodes.filter((node): node is Node => typeof node?.number === "number").map((node) => ({ node, pr: toPullRequest(node) }));
  const greenWithStatuses = found
    .filter(({ node, pr }) => pr.rollupState === "SUCCESS" && sumCounts(node.statusCheckRollup.contexts?.statusContextCountsByState ?? []) > 0)
    .map(({ node, pr }) => ({ nodeId: node.id, pr }));
  return { prs: found.map(({ pr }) => pr), totalCount: search.issueCount, greenWithStatuses };
}

export function parseStatusIds(body: unknown): CommitStatusIds[] {
  const nodes = (body as { data?: { nodes?: (Node | null)[] } } | null)?.data?.nodes;
  if (!Array.isArray(nodes)) throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  return nodes.flatMap((node) => {
    const commit = node?.commits?.nodes?.[0]?.commit;
    if (typeof commit?.oid !== "string") return [];
    const contexts: { id: string }[] = commit.status?.contexts ?? [];
    return [{ nodeId: node?.id, commit: commit.oid, statusIds: contexts.map(({ id }) => id) }];
  });
}

export function parseCommitStatuses(body: unknown): CommitStatus[] {
  if (!Array.isArray(body)) throw new GitHubRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
  return body.map((status: Node) => ({
    context: status.context,
    state: status.state,
    link: status.target_url ?? "",
    writtenMs: Date.parse(status.created_at),
  }));
}

function toPullRequest(node: Node): PullRequest {
  const rollup = node.statusCheckRollup ?? null;
  const counts: StateCount[] = [
    ...(rollup?.contexts?.checkRunCountsByState ?? []),
    ...(rollup?.contexts?.statusContextCountsByState ?? []),
  ];
  return {
    host: "github",
    number: node.number,
    title: node.title,
    url: node.url,
    createdAt: node.createdAt,
    isDraft: node.isDraft,
    sourceBranch: node.headRefName,
    destinationBranch: node.baseRefName,
    reviewDecision: node.reviewDecision ?? "REVIEW_REQUIRED",
    mergeStateStatus: MERGE_STATES.includes(node.mergeStateStatus) ? node.mergeStateStatus : "CLEAN",
    repository: node.repository.name,
    owner: node.repository.owner.login,
    rollupState: rollup ? ROLLUP_STATES[rollup.state] ?? null : null,
    finishedChecks: sumCounts(counts.filter(({ state }) => (FINISHED_CHECK_STATES as readonly string[]).includes(state))),
    totalChecks: sumCounts(counts),
  };
}

function sumCounts(counts: StateCount[]): number {
  return counts.reduce((total, { count }) => total + count, 0);
}
