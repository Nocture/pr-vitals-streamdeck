import type { PullRequest } from "../prs/pull-request";

export type Viewer = { login: string; organizations: string[] };

// totalCount: the search's issueCount. greenWithStatuses: the green ones with commit statuses, which can hide a build.
export type MyPullRequests = { prs: PullRequest[]; totalCount: number; greenWithStatuses: PullRequest[] };

/** One entry of the status history of a commit. */
export type CommitStatus = { context: string; state: string; link: string; writtenMs: number };

export type StatusHistory = { etag: string | null; statuses: CommitStatus[] };
