export const MY_PRS_SEARCH = "is:pr is:open author:@me sort:created-desc";
// Only direct requests: a team request can stay after a teammate reviewed, so it does not mean "waiting for you".
export const REVIEW_SEARCH = "is:pr is:open user-review-requested:@me draft:false archived:false sort:created-desc";

export const MY_PRS_QUERY = `query ($search: String!) {
  search(query: $search, type: ISSUE, first: 100) {
    issueCount
    nodes { ... on PullRequest {
      id number title url createdAt isDraft headRefName baseRefName reviewDecision mergeStateStatus
      repository { name owner { login } }
      statusCheckRollup { state
        contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } } }
    } }
  }
}`;

// Not a part of MY_PRS_QUERY: a fine-grained token cannot read commits, and its refusal must not cost the list.
export const STATUS_IDS_QUERY = `query ($ids: [ID!]!) {
  nodes(ids: $ids) { ... on PullRequest {
    id commits(last: 1) { nodes { commit { oid status { contexts { id } } } } }
  } }
}`;

export const VIEWER_QUERY = "query { viewer { login organizations(first: 100) { nodes { login } } } }";
export const VIEWER_LOGIN_QUERY = "query { viewer { login } }";
