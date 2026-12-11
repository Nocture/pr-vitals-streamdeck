import type { TokenFace } from "../hosts/host-source";
import { cutToWidth } from "./fit-text";
import { DIM, JIRA_BLUE, NEUTRAL, OFF_WHITE, RUNNING_TEXT, SOFT, UNLIT, WHITE, ZERO_VALUE } from "./colors";
import { circle, keySvg, KEY_SIZE, path, rect, text } from "./svg";

const CENTER = KEY_SIZE / 2;
const NOTICE_WIDTH = 116;
const NOTICE_HEADING_BASELINE = 66;
const NOTICE_TEXT_BASELINE = 90;
const NOTICE_FIX_BASELINE = 114;
const FIX_TEXT = "press to fix";
const EMPTY_SLOT_BACKGROUND = "#141416";
const EMPTY_SLOT_BORDER = "#2c2c2f";
const NOTHING_TO_OPEN_BACKGROUND = "#232325";
const JIRA_COUNTDOWN = "#c9dcff";

function background(color: string): string {
  return rect(0, 0, KEY_SIZE, KEY_SIZE, color);
}

function centered(content: string, baseline: number, size: number, fill: string): string {
  return text(content, CENTER, baseline, size, fill, "middle");
}

const EMPTY_SLOT_FRAME =
  background(EMPTY_SLOT_BACKGROUND) +
  rect(10, 10, 124, 124, "none", { radius: 14, stroke: EMPTY_SLOT_BORDER, strokeWidth: 2, dash: "6 6" });

export function renderEmptySlot(): string {
  return keySvg(EMPTY_SLOT_FRAME + centered("No PR", 78, 17, UNLIT));
}

function noticeLines(heading: string | null, notice: string): string {
  const headingLine = heading === null ? "" : centered(heading, NOTICE_HEADING_BASELINE, 17, SOFT);
  return headingLine + centered(cutToWidth(notice, NOTICE_WIDTH, 14), NOTICE_TEXT_BASELINE, 14, RUNNING_TEXT);
}

// The notice says why there is no data, for example "offline" or "paused to 14:05".
export function renderNoData(notice: string): string {
  return keySvg(EMPTY_SLOT_FRAME + noticeLines("No data", notice));
}

// The last key of a slot group, for a host with a notice, for example "Bitbucket" and "loading".
export function renderHostNotice(hostName: string | null, text: string, canFix: boolean): string {
  const fixLine = canFix ? centered(FIX_TEXT, NOTICE_FIX_BASELINE, 13, DIM) : "";
  return keySvg(EMPTY_SLOT_FRAME + noticeLines(hostName, text) + fixLine);
}

function mergeIcon(cx: number, cy: number, color: string): string {
  const stroke = { stroke: color, strokeWidth: 2.5 };
  return (
    circle(cx - 6, cy - 7, 3, "none", stroke) +
    circle(cx - 6, cy + 7, 3, "none", stroke) +
    circle(cx + 6, cy + 1, 3, "none", stroke) +
    path(`M${cx - 6} ${cy - 4} V${cy + 4} M${cx - 6} ${cy - 4} Q${cx - 6} ${cy + 1} ${cx + 3} ${cy + 1}`, stroke)
  );
}

export function renderNothingApproved(): string {
  return keySvg(
    background(NEUTRAL) +
      mergeIcon(CENTER, 48, ZERO_VALUE) +
      centered("Nothing", 92, 19, SOFT) +
      centered("approved yet", 114, 16, DIM),
  );
}

export function renderNothingToReview(): string {
  return keySvg(
    background(NEUTRAL) + mergeIcon(CENTER, 48, ZERO_VALUE) + centered("Nothing", 92, 19, SOFT) + centered("to review", 114, 16, DIM),
  );
}

// hostName: the host of all the counted pull requests, or null when they come from two hosts.
export function renderOverflow(count: number, hostName: string | null): string {
  const hostLine = hostName === null ? "" : centered(`on ${hostName}`, 122, 15, DIM);
  return keySvg(background(NEUTRAL) + centered(`+${count}`, 72, 44, OFF_WHITE) + centered("more PRs", 100, 18, SOFT) + hostLine);
}

const BACK_CHEVRON = path("M83 38 L61 58 L83 78", { stroke: OFF_WHITE, strokeWidth: 8, isRound: true });

// The label names the list that the deck shows, for example "my PRs".
export function renderBack(label: string | null): string {
  const labelLine = label === null ? "" : centered(label, 126, 13, DIM);
  return keySvg(background(NEUTRAL) + BACK_CHEVRON + centered("Back", 106, 20, OFF_WHITE) + labelLine);
}

type TokenFaceLook = { keyColor: string; lines: [string, string]; hostLines: (hostName: string) => [string, string] };

export const TOKEN_FACES: Record<TokenFace, TokenFaceLook> = {
  missing: { keyColor: SOFT, lines: ["Add a", "token"], hostLines: (hostName) => [`Add ${hostName}`, "token"] },
  expired: { keyColor: RUNNING_TEXT, lines: ["Token", "expired"], hostLines: (hostName) => [hostName, "token expired"] },
  sso: { keyColor: RUNNING_TEXT, lines: ["Token", "needs SSO"], hostLines: (hostName) => [hostName, "needs SSO"] },
  noAccess: { keyColor: RUNNING_TEXT, lines: ["Token", "no access"], hostLines: (hostName) => [hostName, "no access"] },
};

export function tokenLines(face: TokenFace, hostName: string | null): [string, string] {
  const look = TOKEN_FACES[face];
  return hostName === null ? look.lines : look.hostLines(hostName);
}

export function renderTokenFace(face: TokenFace, hostName: string | null): string {
  const { keyColor } = TOKEN_FACES[face];
  const lines = tokenLines(face, hostName);
  const keyIcon =
    circle(52, 48, 13, "none", { stroke: keyColor, strokeWidth: 6 }) +
    `<path d="M65 48 H98 M88 48 V59 M97 48 V56" fill="none" stroke="${keyColor}" stroke-width="6" stroke-linecap="round"/>`;
  return keySvg(
    background(NEUTRAL) +
      keyIcon +
      centered(lines[0], 90, 20, OFF_WHITE) +
      centered(lines[1], 112, 20, OFF_WHITE) +
      centered(FIX_TEXT, 133, 13, DIM),
  );
}

export type JiraWindowKind = "ticket" | "noTicket" | "noSite";
type JiraWindowFace = { backgroundColor: string; textColor: string; countdownColor: string; lines: [string, string] };

const JIRA_WINDOW_FACES: Record<JiraWindowKind, JiraWindowFace> = {
  ticket: { backgroundColor: JIRA_BLUE, textColor: WHITE, countdownColor: JIRA_COUNTDOWN, lines: ["Press again", "to open JIRA"] },
  noTicket: { backgroundColor: NOTHING_TO_OPEN_BACKGROUND, textColor: OFF_WHITE, countdownColor: DIM, lines: ["No JIRA", "ticket"] },
  noSite: { backgroundColor: NOTHING_TO_OPEN_BACKGROUND, textColor: OFF_WHITE, countdownColor: DIM, lines: ["Set the", "JIRA site"] },
};

// The face of a key in its Jira window. See SlotAction.
export function renderJiraWindow(kind: JiraWindowKind, secondsLeft: number): string {
  const { backgroundColor, textColor, countdownColor, lines } = JIRA_WINDOW_FACES[kind];
  return keySvg(
    background(backgroundColor) +
      centered(lines[0], 50, 20, textColor) +
      centered(lines[1], 74, 20, textColor) +
      centered(`${secondsLeft}s`, 122, 40, countdownColor),
  );
}
