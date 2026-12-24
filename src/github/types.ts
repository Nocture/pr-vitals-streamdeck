import type { PullRequest } from "../prs/pull-request";

export type Viewer = { login: string; organizations: string[] };

/** A green pull request with commit statuses. Only such a pull request can have a hidden build. */
export type GreenPullRequest = { nodeId: string; pr: PullRequest };

// totalCount: the search's issueCount
export type MyPullRequests = { prs: PullRequest[]; totalCount: number; greenWithStatuses: GreenPullRequest[] };

/** The last commit of a pull request and the ids of its newest statuses. A new status always brings a new id. */
export type CommitStatusIds = { nodeId: string; commit: string; statusIds: string[] };

/** One entry of the status history of a commit. */
export type CommitStatus = { context: string; state: string; link: string; writtenMs: number };
