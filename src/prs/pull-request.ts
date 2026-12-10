export type Host = "github" | "bitbucket";
export const HOSTS: readonly Host[] = ["github", "bitbucket"];
export const HOST_NAMES: Record<Host, string> = { github: "GitHub", bitbucket: "Bitbucket" };

/** A pull request of either host. The parser of each host fills the review, merge and checks fields. */
export type PullRequest = {
  host: Host;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  isDraft: boolean;
  sourceBranch: string;
  destinationBranch: string;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED";
  mergeStateStatus: "CLEAN" | "BEHIND" | "DIRTY";
  repository: string;
  owner: string; // the GitHub owner or the Bitbucket workspace
  rollupState: "SUCCESS" | "FAILURE" | "PENDING" | null; // null: no checks on the last commit
  finishedChecks: number;
  totalChecks: number;
};
