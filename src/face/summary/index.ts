import type { ListKind } from "../../profiles";
import type { DeploySummary, MySummary, ReviewSummary } from "../../prs/summary";
import { keySvg } from "../svg";
import { ledgerDeploy, ledgerMine, ledgerReview } from "./ledger";
import { scoreboardDeploy, scoreboardMine, scoreboardReview } from "./scoreboard";
import { signalDeploy, signalMine, signalReview } from "./signal";

export type SummaryStyle = "scoreboard" | "signal" | "ledger";
export const DEFAULT_SUMMARY_STYLES: Record<ListKind, SummaryStyle> = { mine: "scoreboard", deploy: "signal", review: "signal" };
export type SummaryData =
  | { kind: "mine"; summary: MySummary }
  | { kind: "deploy"; summary: DeploySummary }
  | { kind: "review"; summary: ReviewSummary };

export const SUMMARY_STYLES: SummaryStyle[] = ["scoreboard", "signal", "ledger"];

export function summaryStyleOf(value: unknown, kind: ListKind): SummaryStyle {
  return SUMMARY_STYLES.find((style) => style === value) ?? DEFAULT_SUMMARY_STYLES[kind];
}

const FACES = {
  scoreboard: { mine: scoreboardMine, deploy: scoreboardDeploy, review: scoreboardReview },
  signal: { mine: signalMine, deploy: signalDeploy, review: signalReview },
  ledger: { mine: ledgerMine, deploy: ledgerDeploy, review: ledgerReview },
};

export function renderSummary(data: SummaryData, style: SummaryStyle, frame: number): string {
  const faces = FACES[style];
  switch (data.kind) {
    case "mine":
      return keySvg(faces.mine(data.summary, frame));
    case "deploy":
      return keySvg(faces.deploy(data.summary, frame));
    case "review":
      return keySvg(faces.review(data.summary, frame));
  }
}

export function isSummaryAnimated(data: SummaryData): boolean {
  const { summary } = data;
  if (summary.failing > 0 || summary.running > 0) return true;
  return data.kind === "deploy" && (data.summary.pipeline === "failing" || data.summary.pipeline === "running");
}
