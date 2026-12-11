import type { Host } from "../prs/pull-request";
import type { DeploySummary, MySummary, ReviewSummary } from "../prs/summary";
import { renderBack, renderJiraWindow } from "./other-faces";
import { renderPrKey } from "./pr-face";
import { renderSummary, SUMMARY_STYLES } from "./summary/index";
import { keyImage } from "./svg";

// The example key faces of the guide cards on the settings pages. They use made-up data, so they look the same for
// every user. The settings pages refer to a face by its name.

const FRAME = 0;
const MINE: MySummary = { open: 6, ready: 1, drafts: 1, failing: 1, running: 1, passed: 2, noChecks: 0, conflicts: 1, runningShare: 0.5 };
const DEPLOY: DeploySummary = {
  approved: 3,
  ready: 2,
  conflicts: 0,
  failing: 0,
  behind: 1,
  running: 0,
  noChecks: 0,
  runningShare: 0,
  pipeline: "passed",
};
const REVIEW: ReviewSummary = { waiting: 3, failing: 1, running: 0, passed: 2, noChecks: 0, runningShare: 0, pipeline: "failing" };

/** Each face as an image address for an <img>. The summary faces have the cap of the user's account. */
export function guideFaces(cap: Host | null): Record<string, string> {
  const faces: Record<string, string> = {
    prKey: renderPrKey(
      {
        label: "SHOP-412",
        isTicketResolved: false,
        pipeline: "passed",
        finishedShare: 1,
        isPulsing: false,
        review: "approved",
        title: "Add gift card checkout",
        repo: "storefront",
        repoColor: "#4c9aff",
        problem: null,
        hostChip: null,
      },
      FRAME,
    ),
    jiraWindow: renderJiraWindow("ticket", 3),
    back: renderBack("my PRs"),
  };
  for (const style of SUMMARY_STYLES) {
    faces[`mine-${style}`] = renderSummary({ kind: "mine", summary: MINE }, style, FRAME, cap);
    faces[`deploy-${style}`] = renderSummary({ kind: "deploy", summary: DEPLOY }, style, FRAME, cap);
    faces[`review-${style}`] = renderSummary({ kind: "review", summary: REVIEW }, style, FRAME, cap);
  }
  return Object.fromEntries(Object.entries(faces).map(([name, svg]) => [name, keyImage(svg)]));
}
