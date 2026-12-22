import type { PullRequest } from "./pull-request";

export type Pipeline = "passed" | "running" | "failed" | "none";
export type Review = "approved" | "behind" | "conflicts" | "changes" | "review" | "draft";
type Lead = { ticket: string | null; title: string };

export const CONFLICTS_PROBLEM = "conflicts";
export const BEHIND_PROBLEM_PREFIX = "behind ";

const TITLE_TICKET = /^\s*(?:\[([A-Z][A-Z0-9]+-\d+)\]|([A-Z][A-Z0-9]+-\d+)\b)[\s:–-]*/;
// A ticket starts the branch name or follows a folder, as in "feature/ABC-123-avatar".
const BRANCH_TICKETS = /(?<=^|\/)[A-Za-z][A-Za-z0-9]+-\d+(?!\d)/g;
// Only an upper-case key teaches a project, so that a branch such as "release-2026" teaches none.
const BRANCH_PROJECTS = /(?<=^|\/)[A-Z][A-Z0-9]+(?=-\d)/g;

export function pipelineOf(pr: PullRequest): Pipeline {
  switch (pr.rollupState) {
    case "SUCCESS":
      return "passed";
    case "FAILURE":
      return "failed";
    case "PENDING":
      return "running";
    default:
      return "none";
  }
}

export function reviewOf(pr: PullRequest): Review {
  if (pr.isDraft) return "draft";
  if (pr.reviewDecision === "CHANGES_REQUESTED") return "changes";
  if (pr.reviewDecision === "APPROVED") {
    if (pr.mergeStateStatus === "BEHIND") return "behind";
    if (pr.mergeStateStatus === "DIRTY") return "conflicts";
    return "approved";
  }
  return "review";
}

// Ready to deploy: approved, up to date, without conflicts, and every check passed.
export function isReadyState(review: Review, pipeline: Pipeline): boolean {
  return review === "approved" && pipeline === "passed";
}

export function finishedShareOf(pr: PullRequest): number {
  return pr.totalChecks === 0 ? 0 : pr.finishedChecks / pr.totalChecks;
}

/** The projects of the tickets in the branch names. They count as tickets while Jira gives no project list. */
export function branchProjects(prs: PullRequest[]): string[] {
  const projects = prs.flatMap((pr) => pr.sourceBranch.match(BRANCH_PROJECTS) ?? []);
  return [...new Set(projects)];
}

function projectOf(ticket: string): string {
  return ticket.slice(0, ticket.lastIndexOf("-"));
}

export function leadOf(pr: PullRequest, ticketProjects: string[]): Lead {
  const isKnown = (ticket: string) => ticketProjects.includes(projectOf(ticket));
  const fromTitle = TITLE_TICKET.exec(pr.title);
  const titleTicket = fromTitle?.[1] ?? fromTitle?.[2];
  if (fromTitle && titleTicket !== undefined && isKnown(titleTicket)) {
    const rest = pr.title.slice(fromTitle[0].length);
    return { ticket: titleTicket, title: rest === "" ? pr.title : rest };
  }
  const branchTickets = (pr.sourceBranch.match(BRANCH_TICKETS) ?? []).map((ticket) => ticket.toUpperCase());
  return { ticket: branchTickets.find(isKnown) ?? null, title: pr.title };
}

export function problemOf(pr: PullRequest): string | null {
  const review = reviewOf(pr);
  if (review === "behind") return `${BEHIND_PROBLEM_PREFIX}${pr.destinationBranch}`;
  if (review === "conflicts") return CONFLICTS_PROBLEM;
  if (review === "changes") return "changes asked";
  if (!pr.isDraft && pr.mergeStateStatus === "DIRTY") return CONFLICTS_PROBLEM;
  return null;
}

export function compareCodeUnits(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

export function sortMyPrs(prs: PullRequest[]): PullRequest[] {
  return [...prs].sort(
    (a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      compareCodeUnits(a.repository, b.repository) ||
      a.number - b.number,
  );
}

export function prIdentity(pr: PullRequest): string {
  return `${pr.host}:${pr.owner}/${pr.repository}#${pr.number}`;
}
