import type { PollIssue, PrSnapshot, ReviewIssue, ReviewSnapshot, TokenFace } from "../hosts/host-source";
import type { ListKind } from "../profiles";
import { HOSTS, type Host, type PullRequest } from "./pull-request";

export type AccountChoice = "all" | Host;

export type HostList =
  | { kind: "noToken" }
  | { kind: "tokenProblem"; problem: Exclude<TokenFace, "missing"> }
  | { kind: "waiting"; issue: PollIssue | null }
  | { kind: "ready"; prs: PullRequest[]; totalCount: number; updatedMs: number; issue: ReviewIssue | null };

export type HostNotice = { host: Host } & (
  | { kind: "loading" }
  | { kind: "token"; face: TokenFace }
  | { kind: "offline"; updatedMs: number | null } // null: the host has no data
  | { kind: "paused"; untilMs: number; updatedMs: number | null }
  | { kind: "outdated"; updatedMs: number }
);

export type ListState =
  | { kind: "token"; host: Host | null; face: TokenFace } // host null: no account is set up
  | { kind: "waiting"; notice: HostNotice | null }
  | { kind: "ready"; prs: PullRequest[]; totalCount: number; notices: HostNotice[] };

type HostEntry = { host: Host; list: HostList };
type WaitingOrTokenEntry = { host: Host; list: Exclude<HostList, { kind: "ready" }> };

export function hostListOf(
  snapshot: PrSnapshot,
  review: ReviewSnapshot,
  list: ListKind,
  deployOf: (prs: PullRequest[]) => PullRequest[],
): HostList {
  if (snapshot.kind === "noToken") return { kind: "noToken" };
  if (snapshot.kind === "tokenProblem") return { kind: "tokenProblem", problem: snapshot.problem };
  if (list === "review") {
    return review.kind === "ready"
      ? { kind: "ready", prs: review.prs, totalCount: review.prs.length, updatedMs: review.updatedMs, issue: review.issue }
      : { kind: "waiting", issue: review.issue };
  }
  if (snapshot.kind === "waiting") return { kind: "waiting", issue: snapshot.issue };
  const prs = list === "deploy" ? deployOf(snapshot.prs) : snapshot.prs;
  const totalCount = list === "deploy" ? prs.length : snapshot.totalCount;
  return { kind: "ready", prs, totalCount, updatedMs: snapshot.updatedMs, issue: snapshot.issue };
}

export function hasNoData(notice: HostNotice): boolean {
  switch (notice.kind) {
    case "loading":
    case "token":
      return true;
    case "offline":
    case "paused":
      return notice.updatedMs === null;
    case "outdated":
      return false;
  }
}

/**
 * Whether a ready list shows only old data: each of its hosts with data has an old-data notice. A host has at most one
 * notice, and a host without data always has one. So this holds when each host has a notice.
 */
export function hasOnlyOldData(notices: HostNotice[], hosts: Host[]): boolean {
  return hosts.every((host) => notices.some((notice) => notice.host === host));
}

function hostOrder(first: { host: Host }, second: { host: Host }): number {
  return HOSTS.indexOf(first.host) - HOSTS.indexOf(second.host);
}

function noticeOfEntry(entry: WaitingOrTokenEntry): HostNotice {
  const { host, list } = entry;
  switch (list.kind) {
    case "noToken":
      return { host, kind: "token", face: "missing" };
    case "tokenProblem":
      return { host, kind: "token", face: list.problem };
    case "waiting":
      return noticeOfIssue(host, list.issue, null) ?? { host, kind: "loading" };
  }
}

function noticeOfIssue(host: Host, issue: ReviewIssue | null, updatedMs: number | null): HostNotice | null {
  if (issue === null) return null;
  if (issue.kind === "offline") return { host, kind: "offline", updatedMs };
  if (issue.kind === "rateLimited") return { host, kind: "paused", untilMs: issue.untilMs, updatedMs };
  return updatedMs === null ? null : { host, kind: "outdated", updatedMs };
}

function mergeReady(entries: HostEntry[], order: (prs: PullRequest[]) => PullRequest[]): ListState {
  const readyEntries: { host: Host; list: Extract<HostList, { kind: "ready" }> }[] = [];
  const others: WaitingOrTokenEntry[] = [];
  for (const entry of entries) {
    if (entry.list.kind === "ready") readyEntries.push({ host: entry.host, list: entry.list });
    else others.push({ host: entry.host, list: entry.list });
  }
  const notices = [
    ...others.map(noticeOfEntry),
    ...readyEntries.flatMap(({ host, list }) => noticeOfIssue(host, list.issue, list.updatedMs) ?? []),
  ];
  return {
    kind: "ready",
    prs: order(readyEntries.flatMap(({ list }) => list.prs)),
    totalCount: readyEntries.reduce((sum, { list }) => sum + list.totalCount, 0),
    notices: [...notices.filter(hasNoData).sort(hostOrder), ...notices.filter((notice) => !hasNoData(notice)).sort(hostOrder)],
  };
}

// A lower rank wins: a token state, then a wait with an issue, then a wait without one.
function stateRank(notice: HostNotice): number {
  if (notice.kind === "token") return 0;
  return notice.kind === "loading" ? 2 : 1;
}

export function mergeLists(entries: HostEntry[], order: (prs: PullRequest[]) => PullRequest[]): ListState {
  if (entries.length === 0) return { kind: "token", host: null, face: "missing" };
  if (entries.some((entry) => entry.list.kind === "ready")) return mergeReady(entries, order);
  const [winner] = entries
    .map((entry) => noticeOfEntry(entry as WaitingOrTokenEntry))
    .sort((first, second) => stateRank(first) - stateRank(second) || hostOrder(first, second));
  if (winner.kind === "token") return { kind: "token", host: winner.host, face: winner.face };
  return { kind: "waiting", notice: winner.kind === "loading" ? null : winner };
}
