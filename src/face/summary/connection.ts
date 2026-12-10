import { NEUTRAL, RUNNING_TEXT, SOFT, STALE_STRIP, UNLIT, WHITE } from "../colors";
import { textWidth } from "../fit-text";
import type { TokenFace } from "../../hosts/host-source";
import type { Host } from "../../prs/pull-request";
import { TOKEN_FACES, tokenLines } from "../other-faces";
import { circle, group, keySvg, path, rect, text } from "../svg";
import { fitSize, headerBand } from "./parts";

export const SUMMARY_NAMES = { mine: "My PRs", deploy: "Deploy", review: "Review" };

// The state in the notice strip: a text, or the pause sign with the end of the pause.
export type StaleNotice = { kind: "text"; text: string } | { kind: "paused"; untilText: string };

const CENTER = 72;
const DOT_XS = [52, 72, 92];
const DOT_Y = 74;
const DOT_RADIUS = 7;
const LOADING_BASELINE = 118;
const KEY_ICON_CENTER_X = 70;
const KEY_ICON_CENTER_Y = 60;
const KEY_ICON_STROKE = 5.5;
const TOKEN_LINE_SIZE = 22;
const TOKEN_LINE_BASELINES = [104, 128];
const TOKEN_LINE_MAX_WIDTH = 136;
const NOTICE_SIZE = 18;
const STALE_OPACITY = 0.4;
const STALE_STRIP_TOP = 112;
const STALE_STRIP_HEIGHT = 32;
const NAMED_STRIP_TOP = 89;
const HOST_BASELINE = 112;
const STRIP_TEXT_MAX_WIDTH = 136;
const OFFLINE_BASELINE = 134;
const PAUSED_BASELINE = 135;
const PAUSE_BAR_TOP = 121;
const PAUSE_BAR_WIDTH = 5;
const PAUSE_BAR_HEIGHT = 16;
const PAUSE_BAR_GAP = 9;
const PAUSE_SIGN_WIDTH = 21;
const OPENING_SVG_TAG = /^<svg[^>]*>/;
const CLOSING_SVG_TAG = /<\/svg>$/;

function neutralFrame(name: string, cap: Host | null): string {
  return rect(0, 0, 144, 144, NEUTRAL) + headerBand(name, cap, "neutral", 0, 0);
}

function chaseDots(frame: number): string {
  return DOT_XS.map((x, index) => circle(x, DOT_Y, DOT_RADIUS, index === frame % DOT_XS.length ? WHITE : UNLIT)).join("");
}

function summaryKeyIcon(cx: number, cy: number, color: string): string {
  return (
    circle(cx - 17, cy, 11, "none", { stroke: color, strokeWidth: KEY_ICON_STROKE }) +
    path(`M${cx - 6} ${cy} H${cx + 22} M${cx + 14} ${cy} V${cy + 9} M${cx + 21} ${cy} V${cy + 7}`, {
      stroke: color,
      strokeWidth: KEY_ICON_STROKE,
      isRound: true,
    })
  );
}

export function renderSummaryLoading(name: string, frame: number, cap: Host | null): string {
  return keySvg(neutralFrame(name, cap) + chaseDots(frame) + text("Loading", CENTER, LOADING_BASELINE, 20, SOFT, "middle"));
}

// Both lines take the size at which the wider one fits. Only a line with a host name can be too wide.
export function renderSummaryToken(name: string, face: TokenFace, hostName: string | null, cap: Host | null): string {
  const lines = tokenLines(face, hostName);
  const size = Math.min(...lines.map((line) => fitSize(line, TOKEN_LINE_SIZE, TOKEN_LINE_MAX_WIDTH)));
  return keySvg(
    neutralFrame(name, cap) +
      summaryKeyIcon(KEY_ICON_CENTER_X, KEY_ICON_CENTER_Y, TOKEN_FACES[face].keyColor) +
      lines.map((line, index) => text(line, CENTER, TOKEN_LINE_BASELINES[index], size, WHITE, "middle")).join(""),
  );
}

function pausedNotice(content: string): string {
  const left = CENTER - (PAUSE_SIGN_WIDTH + textWidth(content, NOTICE_SIZE)) / 2;
  const bar = (x: number) => rect(x, PAUSE_BAR_TOP, PAUSE_BAR_WIDTH, PAUSE_BAR_HEIGHT, RUNNING_TEXT, { radius: 1 });
  return bar(left) + bar(left + PAUSE_BAR_GAP) + text(content, left + PAUSE_SIGN_WIDTH, PAUSED_BASELINE, NOTICE_SIZE, RUNNING_TEXT);
}

function stateLine(notice: StaleNotice): string {
  return notice.kind === "text" ? text(notice.text, CENTER, OFFLINE_BASELINE, NOTICE_SIZE, RUNNING_TEXT, "middle") : pausedNotice(notice.untilText);
}

// A state text that is too wide for the key gives its first words to the line of the host: "GitHub token", "needs SSO".
function hostAndState(hostName: string, notice: StaleNotice): [string, StaleNotice] {
  if (notice.kind === "paused") return [hostName, notice];
  const words = notice.text.split(" ");
  let hostLine = hostName;
  while (words.length > 1 && textWidth(words.join(" "), NOTICE_SIZE) > STRIP_TEXT_MAX_WIDTH) hostLine += ` ${words.shift()}`;
  return [hostLine, { kind: "text", text: words.join(" ") }];
}

// With a host name, the strip is taller: the host name is a line above the state.
function noticeStrip(notice: StaleNotice, hostName: string | null): string {
  if (hostName === null) return rect(0, STALE_STRIP_TOP, 144, STALE_STRIP_HEIGHT, STALE_STRIP) + stateLine(notice);
  const [hostLine, state] = hostAndState(hostName, notice);
  return (
    rect(0, NAMED_STRIP_TOP, 144, 144 - NAMED_STRIP_TOP, STALE_STRIP) +
    text(hostLine, CENTER, HOST_BASELINE, NOTICE_SIZE, SOFT, "middle") +
    stateLine(state)
  );
}

// A dimmed face gets a new band on top, so that its name stays bright.
export function renderSummaryNotice(
  face: string,
  name: string,
  notice: StaleNotice,
  hostName: string | null,
  isDimmed: boolean,
  cap: Host | null,
): string {
  const content = face.replace(OPENING_SVG_TAG, "").replace(CLOSING_SVG_TAG, "");
  const body = isDimmed ? group(content, STALE_OPACITY) + headerBand(name, cap, "neutral", 0, 0) : content;
  return keySvg(body + noticeStrip(notice, hostName));
}
