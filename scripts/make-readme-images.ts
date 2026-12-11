import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  renderBack,
  renderEmptySlot,
  renderHostNotice,
  type JiraWindowKind,
  renderJiraWindow,
  renderNoData,
  renderNothingApproved,
  renderOverflow,
  renderTokenFace,
} from "../src/face/other-faces";
import { type PrKeyView, renderPrKey } from "../src/face/pr-face";
import { DEFAULT_SUMMARY_STYLES, renderSummary, type SummaryData, type SummaryStyle } from "../src/face/summary/index";
import { SUMMARY_ACTION_UUIDS } from "../src/profiles";
import { BITBUCKET_BLUE, NEUTRAL_BAND, WHITE } from "../src/face/colors";
import { KEY_SIZE } from "../src/face/svg";
import { FRAME_MS } from "../src/frame-timer";
import { HOST_NAMES, type Host, type PullRequest } from "../src/prs/pull-request";
import { deployList } from "../src/prs/deploy";
import { finishedShareOf, leadOf, type Pipeline, pipelineOf, problemOf, type Review, reviewOf } from "../src/prs/derive";
import { type SlotContent, slotContents } from "../src/prs/slots";
import { summarizeDeploy, summarizeMine, summarizeReview } from "../src/prs/summary";

const OUTPUT_DIRECTORY = fileURLToPath(new URL("../docs/images/", import.meta.url));
const FRAME = 0;
// The images show the keys of a user with a GitHub account.
const README_CAP: Host = "github";
const README_HOST_NAME = HOST_NAMES[README_CAP];
const FONT = "Segoe UI, Helvetica, Arial, sans-serif";
const DECK_COLOR = "#0c0c0d";
const CAPTION_COLOR = "#c4c4ca";
const HEADING_COLOR = "#f2f2f4";
const LINE_COLOR = "#ffb020";
const QUIET_COLOR = "#74747e";
const KEY_CLIP = "key-clip";
const KEY_RADIUS = 10;
const DOCUMENT_RADIUS = 18;

// Image pixels. The images draw a 144 px key face at KEY_PIXELS.
const KEY_PIXELS = 96;
const DECK_GAP = 12;
const DECK_MARGIN = 24;
const HEADING_BASELINE = 14;
// From the middle of a 14 or 15 px label to its baseline.
const MIDDLE_TO_BASELINE = 5;
const CAPTION_LINE_HEIGHT = 15;

const SHEET_MARGIN = 28;
const SHEET_PITCH = 136;
const SHEET_ROW_HEIGHT = 190;
const SHEET_ROW_GAP = 40;
const HEADING_TO_KEYS = 28;
const KEYS_TO_CAPTION = 20;

const FRAMES_PER_SECOND = 1000 / FRAME_MS;
const STATE_CHECKS = 10;
// The running key of the faces sheet finishes its checks in these steps. The stripes repeat every 16 frames,
// so the steps must take 16 frames together. With another length the stripes jump when the loop starts again.
// The first step has a band with stripes, because a viewer that does not animate shows the first frame only.
const FINISHED_CHECKS_STEPS = [6, 9, 2, 4];
const CHECKS_STEP_FRAMES = 4;
// A pulse, a flash and the dot of a draft take two frames.
const BLINK_FRAMES = 2;
const JIRA_WINDOW_SECONDS = [3, 2, 1];

const ANATOMY_KEY_PIXELS = 288;
const ANATOMY_KEY_LEFT = 300;
const ANATOMY_KEY_TOP = 36;
const ANATOMY_WIDTH = 920;
const ANATOMY_CHECKS = 10;
const STEP_NAME_WIDTH = 104;
// From the bottom of the key to the baseline of the step names, and the room that the names take.
const KEY_TO_STEP_NAMES = 34;
const STEP_NAMES_ROOM = 48;
const CALLOUT_REACH = 40;
const CALLOUT_TEXT_GAP = 10;
const CALLOUT_DOT_RADIUS = 4;
const CALLOUT_LINE_WIDTH = 2;

const OVERVIEW_KEY_PIXELS = 80;
const OVERVIEW_KEY_GAP = 10;
const OVERVIEW_DECK_SPACE = 40;
// From the bottom of the summary keys to the baseline of the deck headings.
const SUMMARY_TO_DECK_HEADING = 56;
const DECK_HEADING_TO_KEYS = 14;
const ARROW_LINE_WIDTH = 3;
const ARROW_HEAD = 14;
const ARROW_START_GAP = 8;
const ARROW_TO_DECK_HEADING = 20;

const TOUR_KEY_PIXELS = 120;
const TOUR_KEY_GAP = 14;
const BLANK_KEY_COLOR = "#18181b";
// The mark of a finger on a pressed key. The place and the sizes are shares of the key.
const FINGER_COLOR = "#ffffff";
const FINGER_CENTER: Point = [0.6, 0.62];
const FINGER_RADIUS = 0.21;
const FINGER_RING_RADIUS = 0.36;
const FINGER_LINE_WIDTH = 3;
// The browser card of the tour, in image pixels from its top left corner.
const CARD_WIDTH = 336;
const CARD_HEIGHT = 92;
const CARD_INSET = 10;
const CARD_RADIUS = 10;
const CARD_PADDING = 16;
const CARD_SHADOW_SHIFT: Point = [5, 6];
const CARD_DOT_LEFT = 17;
const CARD_DOT_MIDDLE = 17;
const CARD_DOT_PITCH = 12;
const CARD_DOT_RADIUS = 4;
const CARD_BAR_LEFT = 54;
const CARD_BAR_RIGHT = 12;
const CARD_BAR_TOP = 7;
const CARD_BAR_HEIGHT = 20;
const CARD_ADDRESS_BASELINE = 21;
const CARD_TITLE_BASELINE = 53;
const CARD_NOTE_BASELINE = 74;
const CARD_COLOR = "#f4f5f7";
const CARD_BAR_COLOR = "#e2e5ea";
const CARD_DOT_COLOR = "#c5c9d1";
const CARD_SHADOW_COLOR = "#000000";

const SUMMARY_PITCH = 144;
const SUMMARY_ROW_PITCH = 116;
const SUMMARY_KEYS_TOP = 92;
const STYLE_LABEL_WIDTH = 112;
const STYLE_NOTE_GAP = 18;
const STATE_GROUP_GAP = 32;
const STATE_NAME_BASELINE = 42;
const STATE_CAPTION_TOP = 60;

const DECK_PAIR_GAP = 56;

type Point = [number, number];
type Anchor = "start" | "middle" | "end";
type TextStyle = { size: number; fill: string; weight: number };

const HEADING: TextStyle = { size: 15, fill: HEADING_COLOR, weight: 600 };
const CAPTION: TextStyle = { size: 12, fill: CAPTION_COLOR, weight: 400 };
const MARKED_CALLOUT: TextStyle = { ...HEADING, fill: LINE_COLOR };
const STEP_NAME: TextStyle = { size: 14, fill: QUIET_COLOR, weight: 500 };
const CURRENT_STEP_NAME: TextStyle = { size: 14, fill: LINE_COLOR, weight: 700 };
const STEP_ARROW: TextStyle = { size: 16, fill: QUIET_COLOR, weight: 400 };
const CARD_ADDRESS: TextStyle = { size: 11.5, fill: "#454b55", weight: 400 };
const CARD_TITLE: TextStyle = { size: 14, fill: "#16191d", weight: 600 };
const CARD_NOTE: TextStyle = { size: 12.5, fill: "#5b6470", weight: 400 };

type Deck = { columns: number; rows: number };

const MK2: Deck = { columns: 5, rows: 3 };
const NEO: Deck = { columns: 4, rows: 2 };
// The labels of the Back key in the list profiles of My PRs and Deploy.
const MY_PRS_BACK = "my PRs";
const DEPLOY_BACK = "deploy";

const REPO_COLORS: Record<string, string> = {
  "web-shop": "#4cc9f0",
  "billing-api": "#f4a261",
  "mobile-app": "#80ed99",
  "docs-site": "#d6a4ff",
  billing: "#f4a261",
  webshop: "#4cc9f0",
};
const PROBLEMS: Partial<Record<Review, string>> = { behind: "behind main", conflicts: "conflicts", changes: "changes asked" };

// A notice replaces the review problem. A host gives the key the chip of a list of all accounts.
type Sample = {
  ticket?: string;
  number?: number;
  title: string;
  repo: string;
  pipeline: Pipeline;
  review: Review;
  share?: number;
  isTicketResolved?: boolean;
  isPulsing?: boolean;
  notice?: string;
  host?: Host;
};

function prKeyAt(sample: Sample, frame: number): string {
  const { ticket, number, title, repo, pipeline, review, share = 0.5, isTicketResolved = false, isPulsing = false, notice, host } = sample;
  const view: PrKeyView = {
    label: ticket ?? `#${number}`,
    isTicketResolved,
    pipeline,
    finishedShare: share,
    isPulsing,
    review,
    title,
    repo,
    repoColor: REPO_COLORS[repo],
    problem: notice ?? PROBLEMS[review] ?? null,
    hostChip: host ?? null,
  };
  return renderPrKey(view, frame);
}

function prKey(sample: Sample): string {
  return prKeyAt(sample, FRAME);
}

// A pull request of the sample board. Its title starts with the ticket, as on GitHub.
type BoardPr = { title: string; repo: string; number: number; pipeline: Pipeline; review: Review; finishedChecks?: number };

const JIRA_PROJECTS = ["SHOP", "BILL", "APP"];
const RESOLVED_TICKETS = ["BILL-377", "APP-199"];
const JIRA_SITE = "example.atlassian.net";
// The newest pull request is first.
const BOARD: BoardPr[] = [
  { title: "SHOP-1482 Add gift card balance check", repo: "web-shop", number: 1904, pipeline: "running", review: "review", finishedChecks: 5 },
  { title: "BILL-377 Fix rounding on refund totals", repo: "billing-api", number: 642, pipeline: "passed", review: "approved" },
  { title: "Dark mode for the settings screen", repo: "mobile-app", number: 912, pipeline: "failed", review: "review" },
  { title: "SHOP-1479 Cache product search results", repo: "web-shop", number: 1899, pipeline: "passed", review: "changes" },
  { title: "BILL-374 Invoice PDF export", repo: "billing-api", number: 638, pipeline: "running", review: "draft", finishedChecks: 5 },
  { title: "APP-208 Upgrade the push library", repo: "mobile-app", number: 909, pipeline: "passed", review: "behind" },
  { title: "Describe the release process", repo: "docs-site", number: 88, pipeline: "none", review: "review" },
  { title: "SHOP-1471 Remove the old checkout flow", repo: "web-shop", number: 1885, pipeline: "failed", review: "conflicts" },
  { title: "BILL-370 Retry failed webhook calls", repo: "billing-api", number: 631, pipeline: "passed", review: "approved" },
  { title: "APP-205 Fix crash on empty cart", repo: "mobile-app", number: 907, pipeline: "running", review: "review", finishedChecks: 8 },
  { title: "SHOP-1466 Show delivery date on the cart", repo: "web-shop", number: 1878, pipeline: "passed", review: "review" },
  { title: "Offline mode for order history", repo: "mobile-app", number: 905, pipeline: "failed", review: "draft" },
  { title: "BILL-366 Add tax rate for Norway", repo: "billing-api", number: 625, pipeline: "running", review: "approved", finishedChecks: 7 },
  { title: "Fix broken links in the guide", repo: "docs-site", number: 85, pipeline: "passed", review: "review" },
  { title: "SHOP-1459 Speed up image loading", repo: "web-shop", number: 1866, pipeline: "running", review: "changes", finishedChecks: 3 },
  { title: "APP-199 Translate onboarding to German", repo: "mobile-app", number: 898, pipeline: "passed", review: "approved" },
];

function escapeXml(content: string): string {
  return content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function label(content: string, [x, y]: Point, { size, fill, weight }: TextStyle, anchor: Anchor = "start"): string {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(content)}</text>`;
}

// A "|" in the content starts a new line.
function caption(content: string, [x, top]: Point, anchor: Anchor = "middle"): string {
  return content
    .split("|")
    .map((line, index) => label(line, [x, top + index * CAPTION_LINE_HEIGHT], CAPTION, anchor))
    .join("");
}

function placeKey(keyMarkup: string, [x, y]: Point, size = KEY_PIXELS): string {
  const inner = keyMarkup.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 ${KEY_SIZE} ${KEY_SIZE}"><g clip-path="url(#${KEY_CLIP})">${inner}</g></svg>`;
}

function document(width: number, height: number, content: string): string {
  const radius = (KEY_RADIUS * KEY_SIZE) / KEY_PIXELS;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><clipPath id="${KEY_CLIP}"><rect width="${KEY_SIZE}" height="${KEY_SIZE}" rx="${radius}"/></clipPath></defs>` +
    `<rect width="${width}" height="${height}" rx="${DOCUMENT_RADIUS}" fill="${DECK_COLOR}"/>${content}</svg>\n`
  );
}

function write(name: string, content: string): void {
  writeFileSync(`${OUTPUT_DIRECTORY}${name}`, content);
}

// The width or height of a run of keys with gaps between them.
function spanOf(count: number, size = KEY_PIXELS, gap = DECK_GAP): number {
  return count * size + (count - 1) * gap;
}

// Places the keys row by row, as a deck does.
function deckKeys(keys: string[], columns: number, [left, top]: Point, size = KEY_PIXELS, gap = DECK_GAP): string {
  const pitch = size + gap;
  return keys
    .map((key, index) => placeKey(key, [left + (index % columns) * pitch, top + Math.floor(index / columns) * pitch], size))
    .join("");
}

type AnatomyPart = "ticket" | "title" | "repo" | "tick" | "band" | "background";
// Target is a point on the key face, in key pixels.
type Callout = { side: "left" | "right"; labelY: number; target: Point };
// One state of the anatomy key. changed: the part that differs from the step before.
type AnatomyStep = {
  name: string;
  frames: number;
  changed: AnatomyPart;
  pipeline: Pipeline;
  finishedChecks?: number;
  review: Review;
  isTicketResolved?: boolean;
};

const ANATOMY_CALLOUTS: Record<AnatomyPart, Callout> = {
  ticket: { side: "left", labelY: 60, target: [4, 12] },
  title: { side: "left", labelY: 180, target: [4, 72] },
  repo: { side: "left", labelY: 300, target: [6, 130] },
  tick: { side: "right", labelY: 40, target: [130, 12] },
  band: { side: "right", labelY: 110, target: [100, 20] },
  background: { side: "right", labelY: 250, target: [136, 60] },
};
const ANATOMY_SAMPLE = { ticket: "BILL-377", title: "Fix rounding on refund totals", repo: "billing-api" };
// The loop starts with the complete key, so a viewer that does not animate shows every part.
const ANATOMY_STEPS: AnatomyStep[] = [
  { name: "Resolved", frames: 5, changed: "tick", pipeline: "passed", review: "approved", isTicketResolved: true },
  { name: "Running", frames: 2, changed: "band", pipeline: "running", finishedChecks: 2, review: "review" },
  { name: "Running", frames: 2, changed: "band", pipeline: "running", finishedChecks: 6, review: "review" },
  { name: "Running", frames: 2, changed: "band", pipeline: "running", finishedChecks: 9, review: "review" },
  { name: "Passed", frames: 3, changed: "band", pipeline: "passed", review: "review" },
  { name: "Approved", frames: 4, changed: "background", pipeline: "passed", review: "approved" },
];
// The step names under the key, in the order of the life of a pull request.
const ANATOMY_STEP_NAMES = ["Running", "Passed", "Approved", "Resolved"];

// A null part has no callout in this step.
function calloutTexts({ pipeline, finishedChecks, review, isTicketResolved }: AnatomyStep): Record<AnatomyPart, string | null> {
  return {
    ticket: "Ticket from the title or branch",
    title: "Title",
    repo: "Repo chip, in the repo colour",
    tick: isTicketResolved ? "Tick: the Jira ticket is resolved" : null,
    band: pipeline === "running" ? `Pipeline band: ${finishedChecks} of ${ANATOMY_CHECKS} checks done` : "Pipeline band: all checks passed",
    background: review === "approved" ? "Green background: ready to deploy" : "Dark background: in review",
  };
}

function callout({ side, labelY, target }: Callout, content: string, style: TextStyle): string {
  const scale = ANATOMY_KEY_PIXELS / KEY_SIZE;
  const targetX = ANATOMY_KEY_LEFT + target[0] * scale;
  const targetY = ANATOMY_KEY_TOP + target[1] * scale;
  const isLeft = side === "left";
  const lineEnd = isLeft ? ANATOMY_KEY_LEFT - CALLOUT_REACH : ANATOMY_KEY_LEFT + ANATOMY_KEY_PIXELS + CALLOUT_REACH;
  const textX = isLeft ? lineEnd - CALLOUT_TEXT_GAP : lineEnd + CALLOUT_TEXT_GAP;
  return (
    `<polyline points="${lineEnd},${labelY} ${targetX},${targetY}" fill="none" stroke="${LINE_COLOR}" stroke-width="${CALLOUT_LINE_WIDTH}"/>` +
    `<circle cx="${targetX}" cy="${targetY}" r="${CALLOUT_DOT_RADIUS}" fill="${LINE_COLOR}"/>` +
    label(content, [textX, labelY + MIDDLE_TO_BASELINE], style, isLeft ? "end" : "start")
  );
}

function stepNames(currentName: string): string {
  const left = ANATOMY_KEY_LEFT + ANATOMY_KEY_PIXELS / 2 - (ANATOMY_STEP_NAMES.length * STEP_NAME_WIDTH) / 2;
  const baseline = ANATOMY_KEY_TOP + ANATOMY_KEY_PIXELS + KEY_TO_STEP_NAMES;
  return ANATOMY_STEP_NAMES.map((name, index) => {
    const x = left + index * STEP_NAME_WIDTH;
    const arrow = index === 0 ? "" : label("›", [x, baseline], STEP_ARROW, "middle");
    return arrow + label(name, [x + STEP_NAME_WIDTH / 2, baseline], name === currentName ? CURRENT_STEP_NAME : STEP_NAME, "middle");
  }).join("");
}

// One key through its life. In each step one part changes, and the callout of that part is marked.
function anatomyImage(): string {
  const frames: AnimationFrame[] = [];
  for (const step of ANATOMY_STEPS) {
    const texts = calloutTexts(step);
    const share = (step.finishedChecks ?? ANATOMY_CHECKS) / ANATOMY_CHECKS;
    const sample: Sample = { ...ANATOMY_SAMPLE, pipeline: step.pipeline, review: step.review, share, isTicketResolved: step.isTicketResolved };
    for (let count = 0; count < step.frames; count++) {
      const frame: AnimationFrame = new Map();
      frame.set("key", placeKey(prKeyAt(sample, frames.length), [ANATOMY_KEY_LEFT, ANATOMY_KEY_TOP], ANATOMY_KEY_PIXELS));
      for (const part of Object.keys(ANATOMY_CALLOUTS) as AnatomyPart[]) {
        const content = texts[part];
        const style = part === step.changed ? MARKED_CALLOUT : HEADING;
        frame.set(`callout-${part}`, content === null ? "" : callout(ANATOMY_CALLOUTS[part], content, style));
      }
      frame.set("step-names", stepNames(step.name));
      frames.push(frame);
    }
  }
  return flipbook(ANATOMY_WIDTH, ANATOMY_KEY_TOP * 2 + ANATOMY_KEY_PIXELS + STEP_NAMES_ROOM, frames);
}

// faces: one face, or the faces of a key that moves, one for each frame of its loop.
type CaptionedKey = [faces: string | string[], caption: string];
type SheetRow = { heading: string; keys: CaptionedKey[] };

// Rows of keys, each row with a heading and each key with a caption. Each key that moves has its own loop.
function sheet(rows: SheetRow[]): string {
  const columns = Math.max(...rows.map((row) => row.keys.length));
  const width = SHEET_MARGIN * 2 + (columns - 1) * SHEET_PITCH + KEY_PIXELS;
  const rules: AnimationRules = new Map();
  const content = rows
    .map((row, rowIndex) => {
      const top = SHEET_MARGIN + rowIndex * SHEET_ROW_HEIGHT;
      const keysTop = top + HEADING_TO_KEYS;
      const keys = row.keys
        .map(([faces, text], index) => {
          const x = SHEET_MARGIN + index * SHEET_PITCH;
          const frames = [faces].flat().map((face) => placeKey(face, [x, keysTop]));
          return loopMarkup(frames, rules) + caption(text, [x + KEY_PIXELS / 2, keysTop + KEY_PIXELS + KEYS_TO_CAPTION]);
        })
        .join("");
      return label(row.heading, [SHEET_MARGIN, top + HEADING_BASELINE], HEADING) + keys;
    })
    .join("");
  return document(width, SHEET_MARGIN * 2 + rows.length * SHEET_ROW_HEIGHT - SHEET_ROW_GAP, animationStyle(rules) + content);
}

const STATE_SAMPLE = { repo: "web-shop", title: "Add gift card balance check", ticket: "SHOP-1482" };

function facesOf(frameCount: number, faceAt: (frame: number) => string): string[] {
  return Array.from({ length: frameCount }, (_, frame) => faceAt(frame));
}

function blinkingKey(sample: Sample): string[] {
  return facesOf(BLINK_FRAMES, (frame) => prKeyAt(sample, frame));
}

// The stripes run, and the band grows as the checks finish.
function runningKey(sample: Sample): string[] {
  return facesOf(FINISHED_CHECKS_STEPS.length * CHECKS_STEP_FRAMES, (frame) => {
    const finishedChecks = FINISHED_CHECKS_STEPS[Math.floor(frame / CHECKS_STEP_FRAMES)];
    return prKeyAt({ ...sample, share: finishedChecks / STATE_CHECKS }, frame);
  });
}

function jiraCountdown(kind: JiraWindowKind): string[] {
  return facesOf(JIRA_WINDOW_SECONDS.length * FRAMES_PER_SECOND, (frame) =>
    renderJiraWindow(kind, JIRA_WINDOW_SECONDS[Math.floor(frame / FRAMES_PER_SECOND)]),
  );
}

// Every face of a pull request key. A face that moves on a deck moves here too.
function statesImage(): string {
  const withoutTicket = { ...STATE_SAMPLE, ticket: undefined, number: 4521 };
  const pipeline = (state: Pipeline): Sample => ({ ...STATE_SAMPLE, pipeline: state, review: "review" });
  const review = (state: Review): Sample => ({ ...STATE_SAMPLE, pipeline: "passed", review: state });
  return sheet([
    {
      heading: "Pipeline (the band at the top)",
      keys: [
        [prKey(pipeline("passed")), "Passed"],
        [runningKey(pipeline("running")), "Running|fills as checks finish"],
        [blinkingKey({ ...pipeline("failed"), isPulsing: true }), "Failed|pulses for 5 minutes"],
        [prKey({ ...withoutTicket, pipeline: "none", review: "review" }), "No checks"],
      ],
    },
    {
      heading: "Review (the background)",
      keys: [
        [prKey(review("approved")), "Ready|to deploy"],
        [blinkingKey(review("behind")), "Approved|but behind main"],
        [blinkingKey(review("conflicts")), "Approved|with conflicts"],
        [prKey(review("changes")), "Changes asked"],
        [prKey(review("review")), "In review"],
        [blinkingKey({ ...STATE_SAMPLE, pipeline: "running", review: "draft" }), "Draft|no band, dot = pipeline"],
      ],
    },
    {
      heading: "Jira (the tick and the second press)",
      keys: [
        [prKey(review("review")), "Ticket open|no tick"],
        [prKey({ ...review("approved"), isTicketResolved: true }), "Ticket resolved|white tick"],
        [prKey({ ...withoutTicket, pipeline: "passed", review: "review" }), "No ticket|shows the PR number"],
        [jiraCountdown("ticket"), "Press again|for JIRA"],
        [jiraCountdown("noTicket"), "No ticket"],
        [jiraCountdown("noSite"), "No Jira site"],
      ],
    },
  ]);
}

function problemsImage(): string {
  const withNotice = (notice: string): string => prKey({ ...STATE_SAMPLE, pipeline: "passed", review: "review", notice });
  return sheet([
    {
      heading: "Connection problems",
      keys: [
        [withNotice("offline 4m"), "Offline|data is 4 minutes old"],
        [withNotice("paused to 14:05"), "Rate limited|paused until 14:05"],
        [renderNoData("offline"), "No data yet|first key, offline"],
      ],
    },
    {
      heading: "Token problems (the first key)",
      keys: [
        [renderTokenFace("missing", null), "No token|press to make one"],
        [renderTokenFace("expired", null), "Token expired|press to make a new one"],
        [renderTokenFace("sso", null), "Token needs SSO|press to authorise it"],
        [renderTokenFace("noAccess", null), "Token has no access|press to make a new one"],
      ],
    },
  ]);
}

const SAMPLE_PR: PullRequest = {
  host: "github",
  number: 1,
  title: "Sample pull request",
  url: "https://github.com/example/web-shop/pull/1",
  createdAt: "2026-11-24T10:00:00Z",
  isDraft: false,
  sourceBranch: "sample",
  destinationBranch: "main",
  reviewDecision: "REVIEW_REQUIRED",
  mergeStateStatus: "CLEAN",
  repository: "web-shop",
  owner: "example",
  rollupState: "SUCCESS",
  finishedChecks: 10,
  totalChecks: 10,
};
const PASSED_CHECKS: Partial<PullRequest> = { rollupState: "SUCCESS", finishedChecks: 10, totalChecks: 10 };
const FAILED_CHECKS: Partial<PullRequest> = { rollupState: "FAILURE", finishedChecks: 8, totalChecks: 10 };
const RUNNING_CHECKS: Partial<PullRequest> = { rollupState: "PENDING", finishedChecks: 6, totalChecks: 10 };
const NO_CHECKS: Partial<PullRequest> = { rollupState: null, finishedChecks: 0, totalChecks: 0 };
const WITH_CONFLICTS: Partial<PullRequest> = { mergeStateStatus: "DIRTY" };
const BEHIND_BASE: Partial<PullRequest> = { mergeStateStatus: "BEHIND" };
const APPROVED: Partial<PullRequest> = { reviewDecision: "APPROVED" };
const DRAFT: Partial<PullRequest> = { isDraft: true };

function samplePrs(count: number, facts: Partial<PullRequest>): PullRequest[] {
  return Array.from({ length: count }, (_, index) => ({ ...SAMPLE_PR, number: index + 1, ...facts }));
}

const DRAFTS = [...samplePrs(14, { ...PASSED_CHECKS, ...DRAFT }), ...samplePrs(4, { ...PASSED_CHECKS, ...DRAFT, ...WITH_CONFLICTS })];

function mine(prs: PullRequest[]): SummaryData {
  return { kind: "mine", summary: summarizeMine(prs) };
}

function deploy(approved: PullRequest[]): SummaryData {
  return { kind: "deploy", summary: summarizeDeploy(approved) };
}

function review(waiting: PullRequest[]): SummaryData {
  return { kind: "review", summary: summarizeReview(waiting) };
}

type SummaryState = { name: string; caption: string; data: SummaryData; isInReadme?: boolean };
type SummaryGroup = { name: string; states: SummaryState[] };

const SUMMARY_STYLE_ROWS: { style: SummaryStyle; name: string; note?: string }[] = [
  { style: "scoreboard", name: "Scoreboard", note: "default for My PRs" },
  { style: "signal", name: "Signal", note: "default for Deploy|and Review" },
  { style: "ledger", name: "Ledger" },
];

const SUMMARY_GROUPS: SummaryGroup[] = [
  {
    name: "My PRs",
    states: [
      {
        name: "Busy",
        isInReadme: true,
        caption: "1 failing, 3 conflicts,|4 running, 18 drafts",
        data: mine([
          ...samplePrs(1, FAILED_CHECKS),
          ...samplePrs(4, RUNNING_CHECKS),
          ...samplePrs(7, PASSED_CHECKS),
          ...samplePrs(3, { ...PASSED_CHECKS, ...WITH_CONFLICTS }),
          ...samplePrs(1, NO_CHECKS),
          ...DRAFTS,
        ]),
      },
      {
        name: "Conflicts only",
        caption: "all passed, but 2|have conflicts",
        data: mine([...samplePrs(13, PASSED_CHECKS), ...samplePrs(2, { ...PASSED_CHECKS, ...WITH_CONFLICTS }), ...samplePrs(1, NO_CHECKS), ...DRAFTS]),
      },
      {
        name: "Running",
        caption: "2 running,|no problems",
        data: mine([...samplePrs(2, RUNNING_CHECKS), ...samplePrs(13, PASSED_CHECKS), ...samplePrs(1, NO_CHECKS), ...DRAFTS]),
      },
      {
        name: "All green",
        isInReadme: true,
        caption: "no problems,|nothing runs",
        data: mine([...samplePrs(15, PASSED_CHECKS), ...samplePrs(1, NO_CHECKS), ...DRAFTS]),
      },
      { name: "Only drafts", caption: "18 drafts,|nothing else", data: mine(DRAFTS) },
    ],
  },
  {
    name: "Deploy",
    states: [
      {
        name: "Ready",
        isInReadme: true,
        caption: "3 ready; 1 failing,|1 behind, 1 running",
        data: deploy([
          ...samplePrs(3, { ...APPROVED, ...PASSED_CHECKS }),
          ...samplePrs(1, { ...APPROVED, ...FAILED_CHECKS }),
          ...samplePrs(1, { ...APPROVED, ...PASSED_CHECKS, ...BEHIND_BASE }),
          ...samplePrs(1, { ...APPROVED, ...RUNNING_CHECKS }),
        ]),
      },
      {
        name: "Approved, blocked",
        caption: "1 behind main,|1 with conflicts",
        data: deploy([
          ...samplePrs(1, { ...APPROVED, ...PASSED_CHECKS, ...BEHIND_BASE }),
          ...samplePrs(1, { ...APPROVED, ...PASSED_CHECKS, ...WITH_CONFLICTS }),
        ]),
      },
      { name: "Nothing approved", isInReadme: true, caption: "0 approved", data: deploy([]) },
    ],
  },
  {
    name: "Review",
    states: [
      {
        name: "Waiting",
        isInReadme: true,
        caption: "3 wait for you,|1 of them failing",
        data: review([...samplePrs(1, FAILED_CHECKS), ...samplePrs(2, PASSED_CHECKS)]),
      },
      { name: "Nothing waits", isInReadme: true, caption: "0 to review", data: review([]) },
    ],
  },
];

const README_SUMMARY_GROUPS: SummaryGroup[] = SUMMARY_GROUPS.map((group) => ({
  ...group,
  states: group.states.filter((state) => state.isInReadme),
}));

// One row per style, one column per state. Each group of states has a heading.
function summaryImage(groups: SummaryGroup[]): string {
  const keysTop = SHEET_MARGIN + SUMMARY_KEYS_TOP;
  const rowTop = (row: number): number => keysTop + row * SUMMARY_ROW_PITCH;
  let content = SUMMARY_STYLE_ROWS.map(({ name, note }, row) => {
    const baseline = rowTop(row) + KEY_PIXELS / 2 + MIDDLE_TO_BASELINE;
    return label(name, [SHEET_MARGIN, baseline], HEADING) + (note ? caption(note, [SHEET_MARGIN, baseline + STYLE_NOTE_GAP], "start") : "");
  }).join("");
  let left = SHEET_MARGIN + STYLE_LABEL_WIDTH;
  for (const group of groups) {
    content += label(group.name, [left, SHEET_MARGIN + HEADING_BASELINE], HEADING);
    group.states.forEach((state, index) => {
      const x = left + index * SUMMARY_PITCH;
      const center = x + KEY_PIXELS / 2;
      content +=
        label(state.name, [center, SHEET_MARGIN + STATE_NAME_BASELINE], HEADING, "middle") +
        caption(state.caption, [center, SHEET_MARGIN + STATE_CAPTION_TOP]) +
        SUMMARY_STYLE_ROWS.map(({ style }, row) => placeKey(renderSummary(state.data, style, FRAME, README_CAP), [x, rowTop(row)])).join("");
    });
    left += group.states.length * SUMMARY_PITCH + STATE_GROUP_GAP;
  }
  const width = left - STATE_GROUP_GAP - (SUMMARY_PITCH - KEY_PIXELS) + SHEET_MARGIN;
  const height = rowTop(SUMMARY_STYLE_ROWS.length - 1) + KEY_PIXELS + SHEET_MARGIN;
  return document(width, height, content);
}

const APPROVED_SAMPLES: Sample[] = [
  { ticket: "BILL-377", title: "Fix rounding on refund totals", repo: "billing-api", pipeline: "passed", review: "approved", isTicketResolved: true },
  { ticket: "SHOP-1447", title: "Fix the wish list counter", repo: "web-shop", pipeline: "passed", review: "approved" },
  { ticket: "APP-208", title: "Upgrade the push library", repo: "mobile-app", pipeline: "passed", review: "behind" },
  { ticket: "SHOP-1471", title: "Remove the old checkout flow", repo: "web-shop", pipeline: "passed", review: "conflicts" },
  { ticket: "BILL-358", title: "Log the payment provider errors", repo: "billing-api", pipeline: "failed", review: "approved" },
  { number: 88, title: "Describe the release process", repo: "docs-site", pipeline: "running", review: "approved", share: 0.6 },
];
const MORE_APPROVED_PRS = 2;

// The pull requests of a list of all accounts, with the names of the test fixtures.
const MIXED_SAMPLES: Sample[] = [
  { host: "github", ticket: "ABC-20415", title: "Profile page: avatar upload", repo: "billing", pipeline: "passed", review: "approved" },
  { host: "bitbucket", ticket: "XYZ-77", title: "Saved cards in the checkout", repo: "webshop", pipeline: "running", review: "review", share: 0.6 },
  { host: "bitbucket", ticket: "XYZ-417", title: "Search result sorting", repo: "webshop", pipeline: "passed", review: "conflicts" },
];

// The marks of the host: the cap of a summary key, and the chip of a pull request key in a list of all accounts.
function accountsImage(): string {
  const githubPrs = mine([...samplePrs(1, FAILED_CHECKS), ...samplePrs(2, RUNNING_CHECKS), ...samplePrs(4, PASSED_CHECKS)]);
  const bitbucketPrs = mine([...samplePrs(3, PASSED_CHECKS), ...samplePrs(1, { ...PASSED_CHECKS, ...WITH_CONFLICTS })]);
  const approvedPrs = deploy([...samplePrs(2, { ...APPROVED, ...PASSED_CHECKS }), ...samplePrs(1, { ...APPROVED, ...PASSED_CHECKS, ...BEHIND_BASE })]);
  const [githubReady, bitbucketRunning, bitbucketConflicts] = MIXED_SAMPLES;
  return sheet([
    {
      heading: "Summary keys (the cap names the account)",
      keys: [
        [renderSummary(githubPrs, DEFAULT_SUMMARY_STYLES.mine, FRAME, "github"), "My PRs on GitHub|GitHub mark"],
        [renderSummary(bitbucketPrs, DEFAULT_SUMMARY_STYLES.mine, FRAME, "bitbucket"), "My PRs on Bitbucket|blue cap"],
        [renderSummary(approvedPrs, DEFAULT_SUMMARY_STYLES.deploy, FRAME, null), "Deploy, all accounts|no cap"],
      ],
    },
    {
      heading: "A list of all accounts (a chip names the host)",
      keys: [
        [prKey(githubReady), "GitHub PR|GH chip"],
        [prKey(bitbucketRunning), "Bitbucket PR|BB chip"],
        [blinkingKey(bitbucketConflicts), "With a problem|the chip stays"],
        [renderHostNotice("Bitbucket", "token expired", true), "A host problem|on the last key"],
      ],
    },
  ]);
}

type CaptionedDeck = { heading: string; keys: string[]; caption: string };

// The list profile of Deploy on a Stream Deck Neo: with approved PRs, and with none.
function deployKeysImage(): string {
  const nothingApproved = [renderBack(DEPLOY_BACK), renderNothingApproved()];
  const freeSlots = NEO.columns * NEO.rows - nothingApproved.length;
  const decks: CaptionedDeck[] = [
    {
      heading: "Approved PRs",
      keys: [renderBack(DEPLOY_BACK), ...APPROVED_SAMPLES.map(prKey), renderOverflow(MORE_APPROVED_PRS, README_HOST_NAME)],
      caption: "Ready PRs come first.|Then the blocked ones.",
    },
    {
      heading: "Nothing approved",
      keys: [...nothingApproved, ...Array.from({ length: freeSlots }, renderEmptySlot)],
      caption: "The first key opens your approved PRs on GitHub.|The other keys stay free.",
    },
  ];
  const deckWidth = spanOf(NEO.columns);
  const keysTop = SHEET_MARGIN + HEADING_TO_KEYS;
  const captionTop = keysTop + spanOf(NEO.rows) + KEYS_TO_CAPTION;
  const content = decks
    .map(({ heading, keys, caption: text }, index) => {
      const left = SHEET_MARGIN + index * (deckWidth + DECK_PAIR_GAP);
      return (
        label(heading, [left, SHEET_MARGIN + HEADING_BASELINE], HEADING) +
        deckKeys(keys, NEO.columns, [left, keysTop]) +
        caption(text, [left, captionTop], "start")
      );
    })
    .join("");
  const width = SHEET_MARGIN * 2 + spanOf(decks.length, deckWidth, DECK_PAIR_GAP);
  return document(width, captionTop + CAPTION_LINE_HEIGHT + SHEET_MARGIN, content);
}

const PIPELINE_FACTS: Record<Pipeline, Partial<PullRequest>> = {
  passed: PASSED_CHECKS,
  failed: FAILED_CHECKS,
  running: RUNNING_CHECKS,
  none: NO_CHECKS,
};
const REVIEW_FACTS: Record<Review, Partial<PullRequest>> = {
  approved: APPROVED,
  behind: { ...APPROVED, ...BEHIND_BASE },
  conflicts: { ...APPROVED, ...WITH_CONFLICTS },
  changes: { reviewDecision: "CHANGES_REQUESTED" },
  review: {},
  draft: DRAFT,
};

function pullRequestOf({ title, repo, number, pipeline, review, finishedChecks }: BoardPr): PullRequest {
  const pullRequest = { ...SAMPLE_PR, number, title, repository: repo, ...PIPELINE_FACTS[pipeline], ...REVIEW_FACTS[review] };
  return finishedChecks === undefined ? pullRequest : { ...pullRequest, finishedChecks };
}

const BOARD_PRS = BOARD.map(pullRequestOf);
const BOARD_DEPLOY_PRS = deployList(BOARD_PRS, () => SAMPLE_PR.destinationBranch);

// The same steps as PrStatus.viewOf. A key and the counts come from the same pull request, so they agree.
function boardKey(pr: PullRequest, frame: number): string {
  const { ticket, title } = leadOf(pr, JIRA_PROJECTS);
  const view: PrKeyView = {
    label: ticket ?? `#${pr.number}`,
    isTicketResolved: ticket !== null && RESOLVED_TICKETS.includes(ticket),
    pipeline: pipelineOf(pr),
    finishedShare: finishedShareOf(pr),
    isPulsing: false,
    review: reviewOf(pr),
    title,
    repo: pr.repository,
    repoColor: REPO_COLORS[pr.repository],
    problem: problemOf(pr),
    hostChip: null,
  };
  return renderPrKey(view, frame);
}

function slotFace(content: SlotContent, frame: number): string {
  if (content.kind === "pr") return boardKey(content.pr, frame);
  if (content.kind === "overflow") return renderOverflow(content.count, README_HOST_NAME);
  return renderEmptySlot();
}

// A deck with a bundled profile: Back on the first key, slots on the other keys.
function profileKeys(backLabel: string, prs: PullRequest[], deck: Deck, frame: number): string[] {
  const slots = slotContents(prs, deck.columns * deck.rows - 1, prs.length);
  return [renderBack(backLabel), ...slots.map((slot) => slotFace(slot, frame))];
}

// A line from the start, sideways to the x of the tip, then down. The arrow head is at the tip.
function arrowDown([startX, startY]: Point, [tipX, tipY]: Point): string {
  const headTop = tipY - ARROW_HEAD;
  const halfHead = ARROW_HEAD / 2;
  return (
    `<polyline points="${startX},${startY} ${tipX},${startY} ${tipX},${headTop}" fill="none" stroke="${LINE_COLOR}" stroke-width="${ARROW_LINE_WIDTH}" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<polygon points="${tipX},${tipY} ${tipX - halfHead},${headTop} ${tipX + halfHead},${headTop}" fill="${LINE_COLOR}"/>`
  );
}

// The two summary keys, each with an arrow to the deck that it opens. The board feeds every key.
function overviewImage(): string {
  const deckSpan = (count: number): number => spanOf(count, OVERVIEW_KEY_PIXELS, OVERVIEW_KEY_GAP);
  const deployLeft = DECK_MARGIN;
  const mineLeft = deployLeft + deckSpan(NEO.columns) + OVERVIEW_DECK_SPACE;
  const deployCenter = deployLeft + deckSpan(NEO.columns) / 2;
  const mineCenter = mineLeft + deckSpan(MK2.columns) / 2;
  const summaryKeys = [
    renderSummary(deploy(BOARD_DEPLOY_PRS), DEFAULT_SUMMARY_STYLES.deploy, FRAME, README_CAP),
    renderSummary(mine(BOARD_PRS), DEFAULT_SUMMARY_STYLES.mine, FRAME, README_CAP),
  ];
  const summaryWidth = spanOf(summaryKeys.length);
  const summaryLeft = Math.round((deployCenter + mineCenter - summaryWidth) / 2);
  const summaryTop = DECK_MARGIN + HEADING_TO_KEYS;
  const summaryMiddle = summaryTop + KEY_PIXELS / 2;
  const headingBaseline = summaryTop + KEY_PIXELS + SUMMARY_TO_DECK_HEADING;
  const decksTop = headingBaseline + DECK_HEADING_TO_KEYS;
  const arrowTip = headingBaseline - ARROW_TO_DECK_HEADING;
  const deck = (keys: string[], { columns }: Deck, left: number): string =>
    deckKeys(keys, columns, [left, decksTop], OVERVIEW_KEY_PIXELS, OVERVIEW_KEY_GAP);
  const content =
    label("On your own profile", [summaryLeft + summaryWidth / 2, DECK_MARGIN + HEADING_BASELINE], HEADING, "middle") +
    deckKeys(summaryKeys, summaryKeys.length, [summaryLeft, summaryTop]) +
    arrowDown([summaryLeft - ARROW_START_GAP, summaryMiddle], [deployCenter, arrowTip]) +
    arrowDown([summaryLeft + summaryWidth + ARROW_START_GAP, summaryMiddle], [mineCenter, arrowTip]) +
    label("Deploy: your approved PRs", [deployCenter, headingBaseline], HEADING, "middle") +
    label("My PRs: all your open PRs", [mineCenter, headingBaseline], HEADING, "middle") +
    deck(profileKeys(DEPLOY_BACK, BOARD_DEPLOY_PRS, NEO, FRAME), NEO, deployLeft) +
    deck(profileKeys(MY_PRS_BACK, BOARD_PRS, MK2, FRAME), MK2, mineLeft) +
    caption("Back returns you|to your own profile.", [deployLeft, decksTop + deckSpan(NEO.rows) + KEYS_TO_CAPTION], "start");
  const width = mineLeft + deckSpan(MK2.columns) + DECK_MARGIN;
  return document(width, decksTop + deckSpan(MK2.rows) + DECK_MARGIN, content);
}

type TourView = "profile" | "mine" | "deploy";
type BrowserPage = "github" | "jira";
// frames: how long the step shows. The plugin draws one frame every FRAME_MS.
type TourStep = { view: TourView; frames: number; pressedKey?: number; jiraSeconds?: number; page?: BrowserPage };
type BrowserCard = { address: string; title: string; note: string };
type AnimationFrame = Map<string, string>;

const TOUR_HEADINGS: Record<TourView, string> = {
  profile: "Your own profile",
  mine: "The PR Vitals - My PRs profile",
  deploy: "The PR Vitals - Deploy profile",
};
const BACK_KEY = 0;
// The key of the second pull request of the board. That pull request has a ticket.
const TOUR_PR_KEY = 2;
const MY_PRS_KEY = 6;
const DEPLOY_KEY = 7;
const TOUR_STEPS: TourStep[] = [
  { view: "profile", frames: 5 },
  { view: "profile", frames: 3, pressedKey: MY_PRS_KEY },
  { view: "mine", frames: 8 },
  { view: "mine", frames: 3, pressedKey: TOUR_PR_KEY },
  { view: "mine", frames: 3, jiraSeconds: 3, page: "github" },
  { view: "mine", frames: 3, jiraSeconds: 2, pressedKey: TOUR_PR_KEY, page: "github" },
  { view: "mine", frames: 5, page: "jira" },
  { view: "mine", frames: 3, pressedKey: BACK_KEY },
  { view: "profile", frames: 2 },
  { view: "profile", frames: 3, pressedKey: DEPLOY_KEY },
  { view: "deploy", frames: 8 },
  { view: "deploy", frames: 3, pressedKey: BACK_KEY },
];
const TOUR_DECK_TOP = DECK_MARGIN + HEADING_TO_KEYS;
const TOUR_DECK_WIDTH = spanOf(MK2.columns, TOUR_KEY_PIXELS, TOUR_KEY_GAP);
const TOUR_DECK_HEIGHT = spanOf(MK2.rows, TOUR_KEY_PIXELS, TOUR_KEY_GAP);

function tourPoint(index: number): Point {
  const pitch = TOUR_KEY_PIXELS + TOUR_KEY_GAP;
  return [DECK_MARGIN + (index % MK2.columns) * pitch, TOUR_DECK_TOP + Math.floor(index / MK2.columns) * pitch];
}

function blankKey(): string {
  return `<svg><rect width="${KEY_SIZE}" height="${KEY_SIZE}" fill="${BLANK_KEY_COLOR}"/></svg>`;
}

function tourKeys({ view, jiraSeconds }: TourStep, frame: number): string[] {
  if (view === "profile") {
    const keys = Array.from({ length: MK2.columns * MK2.rows }, blankKey);
    keys[MY_PRS_KEY] = renderSummary(mine(BOARD_PRS), DEFAULT_SUMMARY_STYLES.mine, frame, README_CAP);
    keys[DEPLOY_KEY] = renderSummary(deploy(BOARD_DEPLOY_PRS), DEFAULT_SUMMARY_STYLES.deploy, frame, README_CAP);
    return keys;
  }
  const keys =
    view === "mine" ? profileKeys(MY_PRS_BACK, BOARD_PRS, MK2, frame) : profileKeys(DEPLOY_BACK, BOARD_DEPLOY_PRS, MK2, frame);
  if (jiraSeconds !== undefined) keys[TOUR_PR_KEY] = renderJiraWindow("ticket", jiraSeconds);
  return keys;
}

const tenth = (value: number): number => Math.round(value * 10) / 10;

// After the first frame of a press, a ring around the finger shows the press.
function fingerMark(index: number, pressFrame: number): string {
  const [x, y] = tourPoint(index);
  const center = `cx="${tenth(x + TOUR_KEY_PIXELS * FINGER_CENTER[0])}" cy="${tenth(y + TOUR_KEY_PIXELS * FINGER_CENTER[1])}"`;
  const line = `stroke="${FINGER_COLOR}" stroke-width="${FINGER_LINE_WIDTH}"`;
  const ring =
    pressFrame === 0 ? "" : `<circle ${center} r="${tenth(TOUR_KEY_PIXELS * FINGER_RING_RADIUS)}" fill="none" ${line} stroke-opacity="0.45"/>`;
  return `${ring}<circle ${center} r="${tenth(TOUR_KEY_PIXELS * FINGER_RADIUS)}" fill="${FINGER_COLOR}" fill-opacity="0.3" ${line} stroke-opacity="0.9"/>`;
}

// What the two presses on the tour key open.
function browserCards(): Record<BrowserPage, BrowserCard> {
  const pr = BOARD_PRS[TOUR_PR_KEY - 1];
  const { ticket, title } = leadOf(pr, JIRA_PROJECTS);
  return {
    github: { address: `github.com/${pr.owner}/${pr.repository}/pull/${pr.number}`, title, note: `Pull request #${pr.number} on GitHub` },
    jira: { address: `${JIRA_SITE}/browse/${ticket}`, title: `${ticket} ${title}`, note: "The ticket in Jira" },
  };
}

// A small browser window over the last keys of the deck.
function browserCard({ address, title, note }: BrowserCard): string {
  const x = DECK_MARGIN + TOUR_DECK_WIDTH - CARD_WIDTH - CARD_INSET;
  const y = TOUR_DECK_TOP + TOUR_DECK_HEIGHT - CARD_HEIGHT - CARD_INSET;
  const shape = `width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="${CARD_RADIUS}"`;
  const dots = [0, 1, 2]
    .map((dot) => `<circle cx="${x + CARD_DOT_LEFT + dot * CARD_DOT_PITCH}" cy="${y + CARD_DOT_MIDDLE}" r="${CARD_DOT_RADIUS}" fill="${CARD_DOT_COLOR}"/>`)
    .join("");
  const barWidth = CARD_WIDTH - CARD_BAR_LEFT - CARD_BAR_RIGHT;
  return (
    `<rect x="${x + CARD_SHADOW_SHIFT[0]}" y="${y + CARD_SHADOW_SHIFT[1]}" ${shape} fill="${CARD_SHADOW_COLOR}" fill-opacity="0.5"/>` +
    `<rect x="${x}" y="${y}" ${shape} fill="${CARD_COLOR}"/>${dots}` +
    `<rect x="${x + CARD_BAR_LEFT}" y="${y + CARD_BAR_TOP}" width="${barWidth}" height="${CARD_BAR_HEIGHT}" rx="${CARD_BAR_HEIGHT / 2}" fill="${CARD_BAR_COLOR}"/>` +
    label(address, [x + CARD_BAR_LEFT + CARD_BAR_HEIGHT / 2, y + CARD_ADDRESS_BASELINE], CARD_ADDRESS) +
    label(title, [x + CARD_PADDING, y + CARD_TITLE_BASELINE], CARD_TITLE) +
    label(note, [x + CARD_PADDING, y + CARD_NOTE_BASELINE], CARD_NOTE)
  );
}

type Run = { start: number; end: number; markup: string };

// The runs of equal neighbours. A run goes from start to the frame before end.
function runsOf(markups: string[]): Run[] {
  const runs: Run[] = [];
  let start = 0;
  for (let index = 1; index <= markups.length; index++) {
    if (index < markups.length && markups[index] === markups[start]) continue;
    runs.push({ start, end: index, markup: markups[start] });
    start = index;
  }
  return runs;
}

// The place of a frame in a loop of frameCount frames, as a CSS keyframe selector.
function percentOf(frame: number, frameCount: number): string {
  return `${Number(((frame / frameCount) * 100).toFixed(4))}%`;
}

// The CSS that shows a run during its frames and hides it during the others. The loop has frameCount frames.
function runRule(name: string, { start, end }: Run, frameCount: number): string {
  const at = (frame: number, state: string): string => `${percentOf(frame, frameCount)}{visibility:${state}}`;
  const steps = [at(0, start === 0 ? "visible" : "hidden")];
  if (start > 0) steps.push(at(start, "visible"));
  if (end < frameCount) steps.push(at(end, "hidden"));
  steps.push(at(frameCount, end < frameCount ? "hidden" : "visible"));
  const seconds = (frameCount * FRAME_MS) / 1000;
  return `@keyframes ${name}{${steps.join("")}}.${name}{animation-name:${name};animation-duration:${seconds}s}`;
}

// The CSS rules of the moving parts of one image, by class name.
type AnimationRules = Map<string, string>;

// A part of an image that loops over its frames, one frame every FRAME_MS. A part that is the same in every
// frame is drawn once. A part that changes is drawn once per run of equal frames, and a CSS animation shows
// each run in its frames. Without the animation, for example with "reduce motion", the part shows its first frame.
function loopMarkup(frames: string[], rules: AnimationRules): string {
  const runs = runsOf(frames);
  if (runs.length === 1) return runs[0].markup;
  return runs
    .filter((run) => run.markup !== "")
    .map((run) => {
      const name = `run-${frames.length}-${run.start}-${run.end}`;
      rules.set(name, runRule(name, run, frames.length));
      return `<g class="run ${name}"${run.start === 0 ? "" : ' visibility="hidden"'}>${run.markup}</g>`;
    })
    .join("");
}

// gliders: the class names of the parts that glide. Without the animation they are hidden.
function animationStyle(rules: AnimationRules, gliders: string[] = []): string {
  if (rules.size === 0) return "";
  const hidden = gliders.map((name) => `.${name}{animation:none;visibility:hidden}`).join("");
  return (
    `<style>.run{animation-timing-function:step-end;animation-iteration-count:infinite}` +
    `${[...rules.values()].join("")}@media (prefers-reduced-motion:reduce){.run{animation:none}${hidden}}</style>`
  );
}

// Each frame maps a part name to its markup. All the parts share one loop.
function flipbookParts(frames: AnimationFrame[], rules: AnimationRules): string {
  const names = [...new Set(frames.flatMap((frame) => [...frame.keys()]))];
  return names.map((name) => loopMarkup(frames.map((frame) => frame.get(name) ?? ""), rules)).join("");
}

function flipbook(width: number, height: number, frames: AnimationFrame[]): string {
  const rules: AnimationRules = new Map();
  const content = flipbookParts(frames, rules);
  return document(width, height, animationStyle(rules) + content);
}

// A point of a glide: at this frame, the part is at this point.
type Waypoint = [frame: number, point: Point];

// The CSS that moves a part from waypoint to waypoint, with an ease, in a loop of frameCount frames.
function glideRule(name: string, waypoints: Waypoint[], frameCount: number): string {
  const steps = waypoints.map(
    ([frame, [x, y]]) => `${percentOf(frame, frameCount)}{transform:translate(${tenth(x)}px,${tenth(y)}px);animation-timing-function:ease-in-out}`,
  );
  return `@keyframes ${name}{${steps.join("")}}.${name}{animation:${name} ${(frameCount * FRAME_MS) / 1000}s infinite}`;
}

// One deck, press by press: My PRs, a pull request, its Jira ticket, Back, Deploy.
function tourImage(): string {
  const cards = browserCards();
  const frames: AnimationFrame[] = [];
  for (const step of TOUR_STEPS) {
    for (let pressFrame = 0; pressFrame < step.frames; pressFrame++) {
      const frame: AnimationFrame = new Map();
      frame.set("heading", label(TOUR_HEADINGS[step.view], [DECK_MARGIN, DECK_MARGIN + HEADING_BASELINE], HEADING));
      tourKeys(step, frames.length).forEach((key, index) => frame.set(`key-${index}`, placeKey(key, tourPoint(index), TOUR_KEY_PIXELS)));
      frame.set("finger", step.pressedKey === undefined ? "" : fingerMark(step.pressedKey, pressFrame));
      frame.set("card", step.page === undefined ? "" : browserCard(cards[step.page]));
      frames.push(frame);
    }
  }
  return flipbook(DECK_MARGIN * 2 + TOUR_DECK_WIDTH, TOUR_DECK_TOP + TOUR_DECK_HEIGHT + DECK_MARGIN, frames);
}

// The account setup: a sketch of the Stream Deck window, with the deck, the actions of the plugin and the This key
// tab. The keys are the example of the README: My PRs once for each account, Deploy and Review for both.
const PLUGIN_FOLDER = new URL("../com.nocture.prvitals.sdPlugin/", import.meta.url);
type ManifestAction = { Name: string; UUID: string; Icon: string };
type Manifest = { Category: string; CategoryIcon: string; Actions: ManifestAction[] };
const MANIFEST: Manifest = JSON.parse(readFileSync(new URL("manifest.json", PLUGIN_FOLDER), "utf8"));
const ICON_PIXELS = 20;

const SETUP_WIDTH = 832;
const SETUP_DECK = MK2;
const SETUP_KEY_PIXELS = 84;
const SETUP_KEY_GAP = 10;
const PANE_PADDING = 16;
const PANE_RADIUS = 10;
const PANES_TOP = 60;
const PANE_GAP = 20;
const SETTINGS_GAP = 14;
const PANE_COLOR = "#1c1c1f";
const DECK_PANE_COLOR = "#141416";
const PANE_LINE_COLOR = "#2c2c31";
const HOVER_COLOR = "#3a3a3f";
const SELECTION_COLOR = "#5aa2ff";
const SELECTION_SPACE = 4;
const SELECTION_LINE_WIDTH = 2.5;

// The This key tab, in the colours of sdpi-components (see ui/settings.css).
const SETTINGS_COLOR = "#2d2d2d";
const SETTINGS_LINE_COLOR = "#3d3d3d";
const ACTIVE_TAB_COLOR = "#5a5a5a";
const SETTINGS_LABEL: TextStyle = { size: 10, fill: "#969696", weight: 400 };
const TAB: TextStyle = { size: 11, fill: "#c4c4c4", weight: 400 };
const ACTIVE_TAB: TextStyle = { ...TAB, fill: WHITE };
const RADIO: TextStyle = { size: 13, fill: "#c4c4c4", weight: 400 };
const CHECKED_RADIO: TextStyle = { size: 13, fill: WHITE, weight: 600 };
const TAB_NAMES = ["This key", "All keys", "Account"];
const TABS_TOP = 14;
const TABS_HEIGHT = 26;
const TAB_INSET = 2;
const TAB_BASELINE = 17;
const SECTION_BASELINE = 56;
const RADIO_FIRST = 76;
const SETTINGS_HEIGHT = 160;
const RADIO_PITCH = 26;
const RADIO_LEFT = 22;
const RADIO_RADIUS = 7;
const RADIO_DOT_RADIUS = 3.2;
const RADIO_TEXT_GAP = 16;
const SETTINGS_ICON_PIXELS = 16;

const ACTION_ICON_PIXELS = 18;
const ACTIONS_HEADING_BASELINE = 28;
const ACTIONS_RULE = 40;
const FIRST_ACTION = 50;
const ACTION_PITCH = 34;
const ACTION_ROW_HEIGHT = 28;
const ACTION_TEXT_LEFT = 48;
const ACTION_POINTER_LEFT = 40;
const ACTION_HINT_ROOM = 40;
const ACTION: TextStyle = { size: 13, fill: "#d0d0d4", weight: 400 };
const HOVERED_ACTION: TextStyle = { size: 13, fill: WHITE, weight: 600 };
const ACTIONS_HEADING: TextStyle = { size: 13, fill: HEADING_COLOR, weight: 700 };
const QUIET: TextStyle = { size: 12, fill: QUIET_COLOR, weight: 500 };

// The account of each key, on the settings pane of the finished setup.
const TABLE_FIRST_ROW = 48;
const TABLE_PITCH = 26;
const TABLE_NAME_LEFT = 24;
const TABLE_PILL_LEFT = 150;
const PILL_WIDTH = 100;
const PILL_HEIGHT = 20;
const PILL: TextStyle = { size: 11.5, fill: WHITE, weight: 600 };

const POINTER_CLASS = "pointer";
const POINTER =
  '<path d="M0 0 L0 19 L4.6 14.6 L8 22 L11 20.7 L7.7 13.6 L14 13.6 Z" fill="#ffffff" stroke="#111111" stroke-width="1.4" stroke-linejoin="round"/>';
// The tip of the pointer rests a little below and right of the point that it clicks.
const POINTER_REST = 3;
const CLICK_RADIUS = 13;
const CLICK_LINE_WIDTH = 2.5;
const GHOST_PIXELS = 52;
const GHOST_ICON_PIXELS = 24;
const GHOST_RADIUS = 8;

const SETUP_DECK_WIDTH = spanOf(SETUP_DECK.columns, SETUP_KEY_PIXELS, SETUP_KEY_GAP) + PANE_PADDING * 2;
const SETUP_DECK_HEIGHT = spanOf(SETUP_DECK.rows, SETUP_KEY_PIXELS, SETUP_KEY_GAP) + PANE_PADDING * 2;
const SETTINGS_TOP = PANES_TOP + SETUP_DECK_HEIGHT + SETTINGS_GAP;
const ACTIONS_LEFT = DECK_MARGIN + SETUP_DECK_WIDTH + PANE_GAP;
const ACTIONS_WIDTH = SETUP_WIDTH - DECK_MARGIN - ACTIONS_LEFT;
const SETUP_HEIGHT = SETTINGS_TOP + SETTINGS_HEIGHT + DECK_MARGIN;
// Outside the image: where the pointer waits, and where it is for a viewer without animation.
const POINTER_PARK: Point = [SETUP_WIDTH + 40, SETUP_HEIGHT - 60];
const POINTER_HIDDEN: Point = [-GHOST_PIXELS, -GHOST_PIXELS];

type AccountChoice = "all" | Host;
const ACCOUNT_CHOICES: AccountChoice[] = ["all", "github", "bitbucket"];
const ACCOUNT_NAMES: Record<AccountChoice, string> = { all: "All accounts", ...HOST_NAMES };
// The pill of each account looks like the cap of a key: the GitHub mark is white, Bitbucket is blue.
const PILL_COLORS: Record<AccountChoice, { fill: string; text: string }> = {
  all: { fill: NEUTRAL_BAND, text: CAPTION_COLOR },
  github: { fill: HEADING_COLOR, text: DECK_COLOR },
  bitbucket: { fill: BITBUCKET_BLUE, text: WHITE },
};

const BITBUCKET: Partial<PullRequest> = { host: "bitbucket" };
const BITBUCKET_PRS = [
  ...samplePrs(1, { ...FAILED_CHECKS, ...BITBUCKET }),
  ...samplePrs(1, { ...RUNNING_CHECKS, ...BITBUCKET }),
  ...samplePrs(3, { ...PASSED_CHECKS, ...BITBUCKET }),
  ...samplePrs(1, { ...PASSED_CHECKS, ...WITH_CONFLICTS, ...BITBUCKET }),
  ...samplePrs(2, { ...APPROVED, ...PASSED_CHECKS, ...BITBUCKET }),
];
const BOTH_HOSTS_PRS = [...BOARD_PRS, ...BITBUCKET_PRS];
const REVIEW_REQUESTS = [...samplePrs(1, FAILED_CHECKS), ...samplePrs(1, { ...PASSED_CHECKS, ...BITBUCKET }), ...samplePrs(1, PASSED_CHECKS)];

function manifestAction(uuid: string): ManifestAction {
  const found = MANIFEST.Actions.find((action) => action.UUID === uuid);
  if (found === undefined) throw new Error(`The manifest has no action ${uuid}`);
  return found;
}

// The content of an icon of the plugin, without its <svg> element. Each icon is ICON_PIXELS wide and white.
function iconContent(path: string): string {
  const file = readFileSync(new URL(`${path}.svg`, PLUGIN_FOLDER), "utf8");
  return file.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/\s*\n\s*/g, "");
}

function icon(path: string, [x, y]: Point, size: number): string {
  return `<g transform="translate(${x},${y}) scale(${size / ICON_PIXELS})">${iconContent(path)}</g>`;
}

function pane([x, y]: Point, width: number, height: number, fill = PANE_COLOR): string {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${PANE_RADIUS}" fill="${fill}" stroke="${PANE_LINE_COLOR}"/>`;
}

function setupKeyPoint(index: number): Point {
  const pitch = SETUP_KEY_PIXELS + SETUP_KEY_GAP;
  return [DECK_MARGIN + PANE_PADDING + (index % SETUP_DECK.columns) * pitch, PANES_TOP + PANE_PADDING + Math.floor(index / SETUP_DECK.columns) * pitch];
}

function keyCenter(index: number): Point {
  const [x, y] = setupKeyPoint(index);
  return [x + SETUP_KEY_PIXELS / 2, y + SETUP_KEY_PIXELS / 2];
}

// Where the pointer rests after a drop: off the face, at the bottom right corner of the key.
function besideKey(index: number): Point {
  const [x, y] = setupKeyPoint(index);
  return [x + SETUP_KEY_PIXELS, y + SETUP_KEY_PIXELS];
}

function actionPoint(action: ManifestAction): Point {
  return [ACTIONS_LEFT + ACTION_POINTER_LEFT, PANES_TOP + FIRST_ACTION + MANIFEST.Actions.indexOf(action) * ACTION_PITCH];
}

function radioPoint(choice: AccountChoice): Point {
  return [DECK_MARGIN + RADIO_LEFT, SETTINGS_TOP + RADIO_FIRST + ACCOUNT_CHOICES.indexOf(choice) * RADIO_PITCH];
}

function resting([x, y]: Point): Point {
  return [x + POINTER_REST, y + POINTER_REST];
}

// The plugin's category, as in the action list of Stream Deck. hovered: the action under the pointer.
function actionList(hovered: ManifestAction | undefined): string {
  const height = SETUP_HEIGHT - DECK_MARGIN - PANES_TOP;
  const rows = MANIFEST.Actions.map((action) => {
    const [, middle] = actionPoint(action);
    const isHovered = action === hovered;
    const highlight = isHovered
      ? `<rect x="${ACTIONS_LEFT + PANE_PADDING / 2}" y="${middle - ACTION_ROW_HEIGHT / 2}" width="${ACTIONS_WIDTH - PANE_PADDING}" height="${ACTION_ROW_HEIGHT}" rx="6" fill="${HOVER_COLOR}"/>`
      : "";
    return (
      highlight +
      icon(action.Icon, [ACTIONS_LEFT + PANE_PADDING + 4, middle - ACTION_ICON_PIXELS / 2], ACTION_ICON_PIXELS) +
      label(action.Name, [ACTIONS_LEFT + ACTION_TEXT_LEFT, middle + MIDDLE_TO_BASELINE], isHovered ? HOVERED_ACTION : ACTION)
    );
  }).join("");
  return (
    pane([ACTIONS_LEFT, PANES_TOP], ACTIONS_WIDTH, height) +
    icon(MANIFEST.CategoryIcon, [ACTIONS_LEFT + PANE_PADDING + 4, PANES_TOP + TABS_TOP], ACTION_ICON_PIXELS) +
    label(MANIFEST.Category, [ACTIONS_LEFT + ACTION_TEXT_LEFT, PANES_TOP + ACTIONS_HEADING_BASELINE], ACTIONS_HEADING) +
    `<path d="M${ACTIONS_LEFT + PANE_PADDING} ${PANES_TOP + ACTIONS_RULE} h${ACTIONS_WIDTH - PANE_PADDING * 2}" stroke="${PANE_LINE_COLOR}"/>` +
    rows +
    caption("Drag an action|onto a key.", [ACTIONS_LEFT + ACTIONS_WIDTH / 2, PANES_TOP + height - ACTION_HINT_ROOM], "middle")
  );
}

// The This key tab of a summary key, with its Account setting.
function settingsPane(action: ManifestAction, checked: AccountChoice): string {
  const tabWidth = (SETUP_DECK_WIDTH - PANE_PADDING * 2 - TAB_INSET * 2) / TAB_NAMES.length;
  const tabsLeft = DECK_MARGIN + PANE_PADDING;
  const tabs = TAB_NAMES.map((name, index) => {
    const left = tabsLeft + TAB_INSET + index * tabWidth;
    const isActive = index === 0;
    const active = isActive
      ? `<rect x="${left}" y="${SETTINGS_TOP + TABS_TOP + TAB_INSET}" width="${tabWidth}" height="${TABS_HEIGHT - TAB_INSET * 2}" rx="4" fill="${ACTIVE_TAB_COLOR}"/>`
      : "";
    return active + label(name, [left + tabWidth / 2, SETTINGS_TOP + TABS_TOP + TAB_BASELINE], isActive ? ACTIVE_TAB : TAB, "middle");
  }).join("");
  const radios = ACCOUNT_CHOICES.map((choice) => {
    const [x, y] = radioPoint(choice);
    const isChecked = choice === checked;
    const ring = `<circle cx="${x}" cy="${y}" r="${RADIO_RADIUS}" fill="${isChecked ? WHITE : "none"}" stroke="${isChecked ? WHITE : SETTINGS_LABEL.fill}" stroke-width="1.5"/>`;
    const dot = isChecked ? `<circle cx="${x}" cy="${y}" r="${RADIO_DOT_RADIUS}" fill="${SETTINGS_COLOR}"/>` : "";
    return ring + dot + label(ACCOUNT_NAMES[choice], [x + RADIO_TEXT_GAP, y + MIDDLE_TO_BASELINE], isChecked ? CHECKED_RADIO : RADIO);
  }).join("");
  const right = DECK_MARGIN + SETUP_DECK_WIDTH - PANE_PADDING;
  const sectionBaseline = SETTINGS_TOP + SECTION_BASELINE;
  return (
    pane([DECK_MARGIN, SETTINGS_TOP], SETUP_DECK_WIDTH, SETTINGS_HEIGHT, SETTINGS_COLOR) +
    `<rect x="${tabsLeft}" y="${SETTINGS_TOP + TABS_TOP}" width="${SETUP_DECK_WIDTH - PANE_PADDING * 2}" height="${TABS_HEIGHT}" rx="5" fill="${SETTINGS_LINE_COLOR}"/>` +
    tabs +
    label("ACCOUNT", [tabsLeft, sectionBaseline], SETTINGS_LABEL) +
    icon(action.Icon, [right - SETTINGS_ICON_PIXELS, sectionBaseline - SETTINGS_ICON_PIXELS + 4], SETTINGS_ICON_PIXELS) +
    label(action.Name, [right - SETTINGS_ICON_PIXELS - 6, sectionBaseline], SETTINGS_LABEL, "end") +
    radios
  );
}

function pill(choice: AccountChoice, [left, top]: Point): string {
  const { fill, text } = PILL_COLORS[choice];
  return (
    `<rect x="${left}" y="${top}" width="${PILL_WIDTH}" height="${PILL_HEIGHT}" rx="${PILL_HEIGHT / 2}" fill="${fill}"/>` +
    label(ACCOUNT_NAMES[choice], [left + PILL_WIDTH / 2, top + PILL_HEIGHT / 2 + 4], { ...PILL, fill: text }, "middle")
  );
}

type SetupKey = { index: number; face: string; action: ManifestAction; account: AccountChoice };

// The settings pane of the finished setup: the account of each key.
function accountTable(keys: SetupKey[]): string {
  const left = DECK_MARGIN + PANE_PADDING;
  const rows = keys
    .map(({ action, account }, index) => {
      const middle = SETTINGS_TOP + TABLE_FIRST_ROW + index * TABLE_PITCH;
      return (
        icon(action.Icon, [left, middle - SETTINGS_ICON_PIXELS / 2], SETTINGS_ICON_PIXELS) +
        label(action.Name, [left + TABLE_NAME_LEFT, middle + MIDDLE_TO_BASELINE], { ...RADIO, fill: CAPTION_COLOR, weight: 600 }) +
        pill(account, [left + TABLE_PILL_LEFT, middle - PILL_HEIGHT / 2])
      );
    })
    .join("");
  return (
    pane([DECK_MARGIN, SETTINGS_TOP], SETUP_DECK_WIDTH, SETTINGS_HEIGHT) +
    label("THE ACCOUNT OF EACH KEY", [left, SETTINGS_TOP + TABS_TOP + TAB_BASELINE], SETTINGS_LABEL) +
    rows
  );
}

function emptySettings(): string {
  return (
    pane([DECK_MARGIN, SETTINGS_TOP], SETUP_DECK_WIDTH, SETTINGS_HEIGHT) +
    label("Select a key to see its settings", [DECK_MARGIN + SETUP_DECK_WIDTH / 2, SETTINGS_TOP + SETTINGS_HEIGHT / 2 + MIDDLE_TO_BASELINE], QUIET, "middle")
  );
}

// The action that the pointer drags, centred on the tip of the pointer.
function ghost(action: ManifestAction): string {
  const half = GHOST_PIXELS / 2;
  return (
    `<rect x="${-half}" y="${-half}" width="${GHOST_PIXELS}" height="${GHOST_PIXELS}" rx="${GHOST_RADIUS}" fill="${PANE_COLOR}" fill-opacity="0.92" stroke="${SELECTION_COLOR}" stroke-width="2"/>` +
    icon(action.Icon, [-GHOST_ICON_PIXELS / 2, -GHOST_ICON_PIXELS / 2], GHOST_ICON_PIXELS)
  );
}

function selection(index: number): string {
  const [x, y] = setupKeyPoint(index);
  const size = SETUP_KEY_PIXELS + SELECTION_SPACE * 2;
  return `<rect x="${x - SELECTION_SPACE}" y="${y - SELECTION_SPACE}" width="${size}" height="${size}" rx="13" fill="none" stroke="${SELECTION_COLOR}" stroke-width="${SELECTION_LINE_WIDTH}"/>`;
}

function clickRing([x, y]: Point): string {
  return `<circle cx="${x}" cy="${y}" r="${CLICK_RADIUS}" fill="none" stroke="${LINE_COLOR}" stroke-width="${CLICK_LINE_WIDTH}"/>`;
}

// One step of the setup. pointer: where the pointer is at the end of the step; it glides there during the step.
type SetupStep = {
  frames: number;
  isFinished?: boolean;
  heading: string;
  keys: SetupKey[];
  selected?: SetupKey;
  hovered?: ManifestAction;
  isDragging?: boolean;
  isClicked?: boolean;
  pointer: Point;
};

// The positions of the keys on the deck: the layout of the screenshot in the README.
const SETUP_POSITIONS = { review: 1, deploy: 6, githubMine: 11, bitbucketMine: 12 };

function setupSteps(): SetupStep[] {
  const mineAction = manifestAction(SUMMARY_ACTION_UUIDS.mine);
  const deployAction = manifestAction(SUMMARY_ACTION_UUIDS.deploy);
  const reviewAction = manifestAction(SUMMARY_ACTION_UUIDS.review);
  const mineFace = (prs: PullRequest[], cap: Host | null): string => renderSummary(mine(prs), DEFAULT_SUMMARY_STYLES.mine, FRAME, cap);
  const bothMine = mineFace(BOTH_HOSTS_PRS, null);
  const githubMine: SetupKey = { index: SETUP_POSITIONS.githubMine, face: mineFace(BOARD_PRS, "github"), action: mineAction, account: "github" };
  const bitbucketMine: SetupKey = { index: SETUP_POSITIONS.bitbucketMine, face: mineFace(BITBUCKET_PRS, "bitbucket"), action: mineAction, account: "bitbucket" };
  const deployKey: SetupKey = {
    index: SETUP_POSITIONS.deploy,
    face: renderSummary(deploy(deployList(BOTH_HOSTS_PRS, () => SAMPLE_PR.destinationBranch)), DEFAULT_SUMMARY_STYLES.deploy, FRAME, null),
    action: deployAction,
    account: "all",
  };
  const reviewKey: SetupKey = {
    index: SETUP_POSITIONS.review,
    face: renderSummary(review(REVIEW_REQUESTS), DEFAULT_SUMMARY_STYLES.review, FRAME, null),
    action: reviewAction,
    account: "all",
  };
  // A key that was just dropped counts all accounts.
  const dropped = (key: SetupKey): SetupKey => ({ ...key, face: bothMine, account: "all" });
  const finished = [githubMine, bitbucketMine, deployKey, reviewKey];
  const addMine = "1. Drag My PRs onto a key";
  const addSecond = "3. Add a second My PRs";
  const addDeploy = "4. Add Deploy and Review";
  const keepAll = "Keep All accounts: one key counts both";
  return [
    { frames: 9, isFinished: true, heading: "My PRs for each account. Deploy and Review for both.", keys: finished, pointer: POINTER_PARK },
    { frames: 2, heading: addMine, keys: [], hovered: mineAction, pointer: actionPoint(mineAction) },
    { frames: 3, heading: addMine, keys: [], hovered: mineAction, isDragging: true, pointer: keyCenter(githubMine.index) },
    { frames: 3, heading: "2. Pick its account on the This key tab", keys: [dropped(githubMine)], selected: dropped(githubMine), pointer: resting(radioPoint("github")) },
    { frames: 4, heading: "GitHub: the key counts your GitHub PRs", keys: [githubMine], selected: githubMine, isClicked: true, pointer: resting(radioPoint("github")) },
    { frames: 2, heading: addSecond, keys: [githubMine], hovered: mineAction, pointer: actionPoint(mineAction) },
    { frames: 3, heading: addSecond, keys: [githubMine], hovered: mineAction, isDragging: true, pointer: keyCenter(bitbucketMine.index) },
    { frames: 3, heading: addSecond, keys: [githubMine, dropped(bitbucketMine)], selected: dropped(bitbucketMine), pointer: resting(radioPoint("bitbucket")) },
    { frames: 4, heading: "Bitbucket: the blue cap marks it", keys: [githubMine, bitbucketMine], selected: bitbucketMine, isClicked: true, pointer: resting(radioPoint("bitbucket")) },
    { frames: 2, heading: addDeploy, keys: [githubMine, bitbucketMine], hovered: deployAction, pointer: actionPoint(deployAction) },
    { frames: 3, heading: addDeploy, keys: [githubMine, bitbucketMine], hovered: deployAction, isDragging: true, pointer: keyCenter(deployKey.index) },
    { frames: 3, heading: keepAll, keys: [githubMine, bitbucketMine, deployKey], selected: deployKey, pointer: besideKey(deployKey.index) },
    { frames: 2, heading: keepAll, keys: [githubMine, bitbucketMine, deployKey], hovered: reviewAction, pointer: actionPoint(reviewAction) },
    { frames: 3, heading: keepAll, keys: [githubMine, bitbucketMine, deployKey], hovered: reviewAction, isDragging: true, pointer: keyCenter(reviewKey.index) },
    { frames: 4, heading: keepAll, keys: finished, selected: reviewKey, pointer: besideKey(reviewKey.index) },
  ];
}

// The README example, built key by key. The loop starts with the finished setup, so a viewer that does not
// animate sees every key and its account.
function accountSetupImage(): string {
  const steps = setupSteps();
  const frames: AnimationFrame[] = [];
  const waypoints: Waypoint[] = [];
  let pointer = steps[0].pointer;
  for (const step of steps) {
    waypoints.push([frames.length, pointer], [frames.length + step.frames, step.pointer]);
    pointer = step.pointer;
    for (let stepFrame = 0; stepFrame < step.frames; stepFrame++) {
      const frame: AnimationFrame = new Map();
      frame.set("heading", label(step.heading, [DECK_MARGIN, DECK_MARGIN + HEADING_BASELINE], step.isFinished ? HEADING : MARKED_CALLOUT));
      frame.set("deck", pane([DECK_MARGIN, PANES_TOP], SETUP_DECK_WIDTH, SETUP_DECK_HEIGHT, DECK_PANE_COLOR));
      for (let index = 0; index < SETUP_DECK.columns * SETUP_DECK.rows; index++) {
        const key = step.keys.find((placed) => placed.index === index);
        frame.set(`key-${index}`, placeKey(key?.face ?? blankKey(), setupKeyPoint(index), SETUP_KEY_PIXELS));
      }
      frame.set("selection", step.selected === undefined ? "" : selection(step.selected.index));
      const settings =
        step.selected !== undefined ? settingsPane(step.selected.action, step.selected.account) : step.isFinished ? accountTable(step.keys) : emptySettings();
      frame.set("settings", settings);
      frame.set("actions", actionList(step.hovered));
      frame.set("click", step.isClicked && stepFrame === 0 && step.selected ? clickRing(radioPoint(step.selected.account)) : "");
      frame.set("ghost", step.isDragging && step.hovered ? ghost(step.hovered) : "");
      frames.push(frame);
    }
  }
  const rules: AnimationRules = new Map();
  const ghostMarkup = loopMarkup(frames.map((frame) => frame.get("ghost") ?? ""), rules);
  frames.forEach((frame) => frame.delete("ghost"));
  rules.set(POINTER_CLASS, glideRule(POINTER_CLASS, waypoints, frames.length));
  const [hiddenX, hiddenY] = POINTER_HIDDEN;
  const content =
    flipbookParts(frames, rules) + `<g class="${POINTER_CLASS}" transform="translate(${hiddenX},${hiddenY})">${ghostMarkup}${POINTER}</g>`;
  return document(SETUP_WIDTH, SETUP_HEIGHT, animationStyle(rules, [POINTER_CLASS]) + content);
}

mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
write("tour.svg", tourImage());
write("overview.svg", overviewImage());
write("key-anatomy.svg", anatomyImage());
write("states.svg", statesImage());
write("problems.svg", problemsImage());
write("summary-styles.svg", summaryImage(README_SUMMARY_GROUPS));
write("summary-states.svg", summaryImage(SUMMARY_GROUPS));
write("deploy-keys.svg", deployKeysImage());
write("accounts.svg", accountsImage());
write("account-setup.svg", accountSetupImage());
