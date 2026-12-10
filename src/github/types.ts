import type { PullRequest } from "../prs/pull-request";

export type Viewer = { login: string; organizations: string[] };

export type MyPullRequests = { prs: PullRequest[]; totalCount: number }; // totalCount: the search's issueCount
