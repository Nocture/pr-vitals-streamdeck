import type { PullRequest } from "../prs/pull-request";
import { unexpectedResponseError } from "./http";

const APPROVED_STATE = "approved";
const CHANGES_REQUESTED_STATE = "changes_requested";
const SUCCESSFUL_BUILD_STATE = "SUCCESSFUL";
const FAILED_BUILD_STATES = ["FAILED", "STOPPED"];
const GIT_CHECK_TYPE = "git_mergeability_check";
const CLEAN_GIT_REASON = "clean";
const STANDARD_CHECK_TYPE = "standard_merge_check";
const APPROVAL_KIND_SUFFIX = "_approvals";
const COMMITS_BEHIND_KIND = "maximum_commits_behind";
const PASSED_STATUS = "PASSED";
const FAILED_STATUS = "FAILED";
const REVIEWED_STATES: unknown[] = [APPROVED_STATE, CHANGES_REQUESTED_STATE];

export type Node = Record<string, any>;

/** One pull request as the list call gives it. The builds and the merge state come from other calls. */
export type ListedPullRequest = {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  isDraft: boolean;
  sourceBranch: string;
  destinationBranch: string;
  sourceHash: string;
  destinationHash: string;
  workspace: string;
  repository: string;
  approvals: number;
  hasChangesRequested: boolean;
};

export type PullRequestPage = { pullRequests: ListedPullRequest[]; size: number };

export type Builds = { rollupState: PullRequest["rollupState"]; finished: number; total: number };

export type Mergeability = { hasConflicts: boolean; isBehind: boolean; approvalChecks: "passed" | "failed" | "none" };

export function parsePullRequestPage(body: unknown): PullRequestPage {
  const pullRequests = valuesOf(body)
    .filter((value): value is Node => typeof value?.id === "number")
    .map(toListedPullRequest);
  const size = (body as Node).size;
  return { pullRequests, size: typeof size === "number" ? size : pullRequests.length };
}

/** The open pull requests of a reviewer list that wait for the user: not drafts, and the user has no review state. */
export function waitingForReview(body: unknown, viewerUuid: string): ListedPullRequest[] {
  return valuesOf(body)
    .filter((value): value is Node => typeof value?.id === "number" && value.draft !== true && !hasReviewed(value, viewerUuid))
    .map(toListedPullRequest);
}

export function repositorySlugsOf(body: unknown): string[] {
  return valuesOf(body)
    .map((value) => value?.slug)
    .filter((slug): slug is string => typeof slug === "string");
}

/** The address of the next page, or null on the last page. */
export function nextPageOf(body: unknown): string | null {
  const next = (body as Node | null)?.next;
  return typeof next === "string" ? next : null;
}

export function parseBuilds(body: unknown): Builds {
  const states = valuesOf(body).map((status) => status?.state);
  const finished = states.filter((state) => state === SUCCESSFUL_BUILD_STATE).length;
  return { rollupState: rollupStateOf(states, finished), finished, total: states.length };
}

export function parseMergeability(body: unknown): Mergeability {
  const checks = valuesOf(body);
  const gitReason = checks.find((check) => check?.type === GIT_CHECK_TYPE)?.reason;
  const standardChecks = checks.filter((check) => check?.type === STANDARD_CHECK_TYPE);
  return {
    hasConflicts: typeof gitReason === "string" && gitReason !== CLEAN_GIT_REASON,
    isBehind: standardChecks.some((check) => kindOf(check) === COMMITS_BEHIND_KIND && check.status === FAILED_STATUS),
    approvalChecks: approvalChecksOf(standardChecks.filter((check) => kindOf(check).endsWith(APPROVAL_KIND_SUFFIX))),
  };
}

/** mergeability is null for a draft, and when Bitbucket did not answer. */
export function toPullRequest(listed: ListedPullRequest, builds: Builds, mergeability: Mergeability | null): PullRequest {
  return {
    host: "bitbucket",
    number: listed.number,
    title: listed.title,
    url: listed.url,
    createdAt: listed.createdAt,
    isDraft: listed.isDraft,
    sourceBranch: listed.sourceBranch,
    destinationBranch: listed.destinationBranch,
    reviewDecision: reviewDecisionOf(listed, mergeability),
    mergeStateStatus: mergeStateOf(mergeability),
    repository: listed.repository,
    owner: listed.workspace,
    rollupState: builds.rollupState,
    finishedChecks: builds.finished,
    totalChecks: builds.total,
  };
}

/** The `values` list of a Bitbucket page. */
export function valuesOf(body: unknown): Node[] {
  const values = (body as Node | null)?.values;
  if (!Array.isArray(values)) throw unexpectedResponseError();
  return values;
}

function toListedPullRequest(value: Node): ListedPullRequest {
  const [workspace, ...repositoryParts] = String(value.destination?.repository?.full_name ?? "").split("/");
  const participants: Node[] = Array.isArray(value.participants) ? value.participants : [];
  const states = participants.map((participant) => participant?.state);
  return {
    number: value.id,
    title: value.title ?? "",
    url: value.links?.html?.href ?? "",
    createdAt: value.created_on ?? "",
    isDraft: value.draft === true,
    sourceBranch: value.source?.branch?.name ?? "",
    destinationBranch: value.destination?.branch?.name ?? "",
    sourceHash: value.source?.commit?.hash ?? "",
    destinationHash: value.destination?.commit?.hash ?? "",
    workspace,
    repository: repositoryParts.join("/"),
    approvals: states.filter((state) => state === APPROVED_STATE).length,
    hasChangesRequested: states.includes(CHANGES_REQUESTED_STATE),
  };
}

function hasReviewed(value: Node, viewerUuid: string): boolean {
  const participants: Node[] = Array.isArray(value.participants) ? value.participants : [];
  return participants.some((participant) => participant?.user?.uuid === viewerUuid && REVIEWED_STATES.includes(participant.state));
}

function rollupStateOf(states: unknown[], finished: number): Builds["rollupState"] {
  if (states.length === 0) return null;
  if (states.some((state) => FAILED_BUILD_STATES.includes(state as string))) return "FAILURE";
  return finished === states.length ? "SUCCESS" : "PENDING";
}

function kindOf(check: Node): string {
  const kind = check.check?.kind;
  return typeof kind === "string" ? kind : "";
}

// A check fails unless its status is PASSED. A repo that shows "2 approvals" only as a warning still means it.
function approvalChecksOf(approvalChecks: Node[]): Mergeability["approvalChecks"] {
  if (approvalChecks.length === 0) return "none";
  return approvalChecks.every((check) => check.status === PASSED_STATUS) ? "passed" : "failed";
}

function reviewDecisionOf({ approvals, hasChangesRequested }: ListedPullRequest, mergeability: Mergeability | null): PullRequest["reviewDecision"] {
  if (hasChangesRequested) return "CHANGES_REQUESTED";
  const isAllowedByRepo = mergeability?.approvalChecks !== "failed";
  return approvals > 0 && isAllowedByRepo ? "APPROVED" : "REVIEW_REQUIRED";
}

function mergeStateOf(mergeability: Mergeability | null): PullRequest["mergeStateStatus"] {
  if (mergeability?.hasConflicts) return "DIRTY";
  if (mergeability?.isBehind) return "BEHIND";
  return "CLEAN";
}
