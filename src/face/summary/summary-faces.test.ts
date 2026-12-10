import { describe, expect, test } from "vitest";
import type { PullRequest } from "../../prs/pull-request";
import { summarizeDeploy, summarizeMine, summarizeReview } from "../../prs/summary";
import { expectTextFitsKey, pullRequest, svgTexts } from "../../test-support";
import type { TokenFace } from "../../hosts/host-source";
import { TOKEN_FACES } from "../other-faces";
import { renderSummaryLoading, renderSummaryNotice, renderSummaryToken } from "./connection";
import { isSummaryAnimated, renderSummary, SUMMARY_STYLES, summaryStyleOf, type SummaryData } from "./index";
import { SUMMARY_MIN_TEXT } from "./parts";

function many(count: number, overrides: Partial<PullRequest> = {}): PullRequest[] {
  return Array.from({ length: count }, (_, index) => pullRequest({ number: index + 1, ...overrides }));
}

const failing = { rollupState: "FAILURE", mergeStateStatus: "CLEAN" } as const;
const passed = { rollupState: "SUCCESS", finishedChecks: 10, totalChecks: 10, mergeStateStatus: "CLEAN" } as const;
const busyPrs = [
  pullRequest(failing),
  ...many(3, { rollupState: "PENDING", finishedChecks: 2, totalChecks: 5 }),
  pullRequest({ rollupState: "PENDING", finishedChecks: 4, totalChecks: 5 }),
  ...many(7, passed),
  ...many(3, { ...passed, mergeStateStatus: "DIRTY" }),
  pullRequest({ rollupState: null, finishedChecks: 0, totalChecks: 0 }),
  ...many(18, { isDraft: true }),
];
const busy: SummaryData = { kind: "mine", summary: summarizeMine(busyPrs) };
const pending = { rollupState: "PENDING", finishedChecks: 4, totalChecks: 5, mergeStateStatus: "CLEAN" } as const;

function mine(prs: PullRequest[]): SummaryData {
  return { kind: "mine", summary: summarizeMine(prs) };
}

function deploy(prs: PullRequest[]): SummaryData {
  return { kind: "deploy", summary: summarizeDeploy(prs) };
}

function review(prs: PullRequest[]): SummaryData {
  return { kind: "review", summary: summarizeReview(prs) };
}

const waitingPrs = [pullRequest(failing), ...many(2, passed)];

function firstFill(svg: string): string {
  return /<rect [^>]*fill="(#[0-9a-f]{6})"/.exec(svg)![1];
}

describe("Signal My PRs", () => {
  test("takes the colour of the first problem and counts it", () => {
    const frame0 = renderSummary(busy,"signal", 0, "github");
    expect(firstFill(frame0)).toBe("#d0312a");
    expect(firstFill(renderSummary(busy,"signal", 1, "github"))).toBe("#8f1d16");
    expect(svgTexts(frame0)).toEqual(["My PRs", "34", "1", "failing", "3", "4"]);
  });

  test("is grey and says all green without problems", () => {
    const svg = renderSummary(mine(many(3, passed)), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#26262a");
    expect(svgTexts(svg)).toEqual(["My PRs", "3", "3", "all green"]);
    expect(svg).toContain('fill="#34c759">all green');
  });

  test("is black with only drafts", () => {
    const svg = renderSummary(mine(many(2, { isDraft: true })), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#131315");
    expect(svgTexts(svg)).toContain("drafts only");
  });

  test("is grey and says 0 no PRs without open PRs", () => {
    const svg = renderSummary(mine([]), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#26262a");
    expect(svgTexts(svg)).toEqual(["My PRs", "0", "0", "no PRs"]);
  });
});

describe("Signal Deploy", () => {
  test("is green with a ready PR and lists every problem in chips", () => {
    const prs = [...many(3, passed), pullRequest({ ...failing }), pullRequest({ ...passed, mergeStateStatus: "DIRTY" })];
    const svg = renderSummary(deploy(prs), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#1f8a42");
    expect(svgTexts(svg)).toEqual(["Deploy", "5", "3", "ready", "1", "1"]);
  });

  test("says 0 approved when nothing is approved", () => {
    const svg = renderSummary(deploy([]), "signal", 0, "github");
    expect(svgTexts(svg)).toEqual(["Deploy", "0", "approved"]);
  });

  test("takes a darker band shade when the band has the key's colour", () => {
    const svg = renderSummary(deploy(many(2, passed)), "signal", 0, "github");
    expect(svg).toContain('fill="#145c2c"');
  });

  test("takes the neutral band when the band and the key would both show no checks", () => {
    const svg = renderSummary(deploy(many(2, { rollupState: null, finishedChecks: 0, totalChecks: 0, mergeStateStatus: "CLEAN" })), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#4a4a50");
    expect(svg).toContain('<rect x="0" y="0" width="144" height="25" fill="#36363c"/>');
  });
});

describe("Review", () => {
  test("Signal is blue while PRs wait, counts them and chips the failing ones", () => {
    const svg = renderSummary(review(waitingPrs), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#0a6fb8");
    expect(svgTexts(svg)).toEqual(["Review", "3", "to review", "1"]);
  });

  test("Signal is grey and says 0 to review when nothing waits", () => {
    const svg = renderSummary(review([]), "signal", 0, "github");
    expect(firstFill(svg)).toBe("#26262a");
    expect(svgTexts(svg)).toEqual(["Review", "0", "to review"]);
  });

  test("Scoreboard lights the to review tile in blue, then failing, running and passed", () => {
    const svg = renderSummary(review(waitingPrs), "scoreboard", 0, "github");
    expect(svg).toContain('fill="#0a6fb8" rx="6"');
    expect(svgTexts(svg)).toEqual(["Review", "3", "1", "0", "2"]);
  });

  test("Scoreboard keeps the to review tile lit but not blue when nothing waits", () => {
    const svg = renderSummary(review([]), "scoreboard", 0, "github");
    expect(svg).not.toContain("#0a6fb8");
    expect(svgTexts(svg)).toEqual(["Review", "0", "0", "0", "0"]);
  });

  test("Ledger counts the waiting PRs in the band and lists their pipelines", () => {
    expect(svgTexts(renderSummary(review(waitingPrs), "ledger", 0, "github"))).toEqual(["Review", "3", "1", "failing", "2", "passed"]);
  });

  test("Ledger folds the rest into one other row", () => {
    const prs = [...waitingPrs, pullRequest(pending), pullRequest({ rollupState: null, finishedChecks: 0, totalChecks: 0 })];
    expect(svgTexts(renderSummary(review(prs), "ledger", 0, "github"))).toEqual(["Review", "5", "1", "failing", "1", "running", "3", "other"]);
  });

  test("Ledger shows one quiet row when nothing waits", () => {
    expect(svgTexts(renderSummary(review([]), "ledger", 0, "github"))).toEqual(["Review", "0", "to review"]);
  });
});

test.each(["scoreboard", "ledger"] as const)("the ready count sits on green, as a ready PR key does: %s", (style) => {
  const svg = renderSummary(deploy([...many(2, passed), pullRequest(failing)]), style, 0, "github");
  expect(svg).toContain('fill="#1f8a42"');
});

describe("connection faces", () => {
  test("the loading face lights one dot per frame", () => {
    for (const frame of [0, 1, 2, 3]) {
      const svg = renderSummaryLoading("Deploy", frame, "github");
      const lit = [...svg.matchAll(/<circle cx="(\d+)"[^>]*fill="#ffffff"/g)].map(([, x]) => x);
      expect(lit).toEqual([["52", "72", "92"][frame % 3]]);
    }
    expect(svgTexts(renderSummaryLoading("Deploy", 0, "github"))).toEqual(["Deploy", "Loading"]);
  });

  test.each([
    ["missing", ["Add a", "token"]],
    ["expired", ["Token", "expired"]],
    ["noAccess", ["Token", "no access"]],
    ["sso", ["Token", "needs SSO"]],
  ] as const)("the %s token face names its problem", (face, lines) => {
    expect(svgTexts(renderSummaryToken("My PRs", face, null, "github"))).toEqual(["My PRs", ...lines]);
  });

  test("a token face with a host name names the host on its first line", () => {
    expect(svgTexts(renderSummaryToken("My PRs", "expired", "Bitbucket", null))).toEqual(["My PRs", "Bitbucket", "token expired"]);
  });

  test("a dimmed face dims the last face and names the reason", () => {
    const last = renderSummary(busy,"signal", 0, "github");
    const offline = renderSummaryNotice(last, "My PRs", { kind: "text", text: "offline 4m" }, null, true, "github");
    expect(offline).toContain('<g opacity="0.4">');
    expect(offline.match(/<svg/g)).toHaveLength(1);
    expect(svgTexts(offline).slice(-1)).toEqual(["offline 4m"]);
    const paused = renderSummaryNotice(last, "My PRs", { kind: "paused", untilText: "until 14:05" }, null, true, "github");
    expect(svgTexts(paused).slice(-1)).toEqual(["until 14:05"]);
  });

  test("a notice with a host name names the host on a line above the state, over a face that is not dimmed", () => {
    const last = renderSummary(busy,"signal", 0, null);
    const loading = renderSummaryNotice(last, "My PRs", { kind: "text", text: "loading" }, "Bitbucket", false, null);
    expect(loading).not.toContain("<g opacity");
    expect(svgTexts(loading)).toEqual([...svgTexts(last), "Bitbucket", "loading"]);
    const paused = renderSummaryNotice(last, "My PRs", { kind: "paused", untilText: "until 14:05" }, "Bitbucket", false, null);
    expect(svgTexts(paused).slice(-2)).toEqual(["Bitbucket", "until 14:05"]);
  });

  test("a state that is too wide for the key moves its first word to the line of the host", () => {
    const last = renderSummary(busy,"signal", 0, null);
    const notice = renderSummaryNotice(last, "My PRs", { kind: "text", text: "token needs SSO" }, "GitHub", false, null);
    expect(svgTexts(notice).slice(-2)).toEqual(["GitHub token", "needs SSO"]);
  });
});

test("connection faces keep the approved text positions", () => {
  const baselineOf = (svg: string, content: string) => new RegExp(`y="([\\d.]+)"[^>]*>${content}<`).exec(svg)![1];
  const last = renderSummary(busy,"signal", 0, "github");
  const loading = renderSummaryLoading("My PRs", 0, "github");
  const token = renderSummaryToken("My PRs", "expired", null, "github");
  const offline = renderSummaryNotice(last, "My PRs", { kind: "text", text: "offline 4m" }, null, true, "github");
  const paused = renderSummaryNotice(last, "My PRs", { kind: "paused", untilText: "until 14:05" }, null, true, "github");
  expect(baselineOf(loading, "Loading")).toBe("118");
  expect([baselineOf(token, "Token"), baselineOf(token, "expired")]).toEqual(["104", "128"]);
  expect(baselineOf(offline, "offline 4m")).toBe("134");
  expect(baselineOf(paused, "until 14:05")).toBe("135");
});

test.each([
  ["busy", busy, true],
  ["all green", mine(many(3, passed)), false],
  ["drafts only", mine(many(2, { isDraft: true })), false],
  ["Deploy running", deploy(many(2, { rollupState: "PENDING", mergeStateStatus: "CLEAN" })), true],
  ["Deploy nothing approved", deploy([]), false],
  ["Review with a failing PR", review(waitingPrs), true],
  ["Review all passed", review(many(2, passed)), false],
])("animates only while something fails or runs: %s", (_name, data, expected) => {
  expect(isSummaryAnimated(data)).toBe(expected);
});

describe("Scoreboard", () => {
  test("My PRs lights only tiles above 0", () => {
    const svg = renderSummary(mine(many(3, passed)), "scoreboard", 0, "github");
    expect(svg.match(/<rect [^>]*fill="#1f8a42"/g)).toHaveLength(2);
    expect(svg.match(/fill="#232327" rx="6"/g)).toHaveLength(3);
    expect(svgTexts(svg)).toEqual(["My PRs", "3", "0", "0", "0"]);
  });

  test("Deploy shows the failing count in the pipeline tile, else the running count", () => {
    const failingAndRunning = deploy([
      ...many(2, failing),
      pullRequest({ rollupState: "PENDING", finishedChecks: 3, totalChecks: 10, mergeStateStatus: "CLEAN" }),
    ]);
    expect(svgTexts(renderSummary(failingAndRunning, "scoreboard", 0, "github"))).toEqual(["Deploy", "0", "0", "0", "2"]);
    const running = deploy(many(3, { rollupState: "PENDING", finishedChecks: 3, totalChecks: 10, mergeStateStatus: "CLEAN" }));
    expect(svgTexts(renderSummary(running, "scoreboard", 0, "github"))).toEqual(["Deploy", "0", "0", "0", "3"]);
  });
});

describe("Ledger", () => {
  test("My PRs lists the problems in rows", () => {
    expect(svgTexts(renderSummary(busy,"ledger", 0, "github"))).toEqual(["My PRs", "34", "1", "failing", "3", "conflicts", "4", "running"]);
  });

  test("My PRs without open PRs shows one quiet row", () => {
    const svg = renderSummary(mine([]), "ledger", 0, "github");
    expect(svgTexts(svg)).toEqual(["My PRs", "0", "0", "open"]);
    expect(svg).toContain('fill="#2c2c31" rx="6"');
  });

  test("My PRs without problems lists passed, no checks and drafts", () => {
    const prs = [...many(3, passed), pullRequest({ rollupState: null, finishedChecks: 0, totalChecks: 0 }), ...many(5, { isDraft: true })];
    expect(svgTexts(renderSummary(mine(prs), "ledger", 0, "github"))).toEqual(["My PRs", "9", "3", "passed", "1", "no checks", "5", "drafts"]);
  });

  test("Deploy folds the rest into one other row", () => {
    const prs = [
      pullRequest({ ...passed }),
      pullRequest({ ...failing }),
      pullRequest({ ...passed, mergeStateStatus: "BEHIND" }),
      pullRequest({ rollupState: "PENDING", finishedChecks: 3, totalChecks: 10, mergeStateStatus: "CLEAN" }),
    ];
    expect(svgTexts(renderSummary(deploy(prs), "ledger", 0, "github"))).toEqual(["Deploy", "4", "1", "ready", "1", "failing", "2", "other"]);
  });
});

const ALL_AT_120_MINE: SummaryData = {
  kind: "mine",
  summary: { open: 120, ready: 120, drafts: 120, failing: 120, running: 120, passed: 120, noChecks: 120, conflicts: 120, runningShare: 0.5 },
};
const ALL_AT_120_DEPLOY: SummaryData = {
  kind: "deploy",
  summary: {
    approved: 120,
    ready: 120,
    conflicts: 120,
    failing: 120,
    behind: 120,
    running: 120,
    noChecks: 120,
    runningShare: 0.5,
    pipeline: "failing",
  },
};
const ALL_AT_120_REVIEW: SummaryData = {
  kind: "review",
  summary: { waiting: 120, failing: 120, running: 120, passed: 120, noChecks: 120, runningShare: 0.5, pipeline: "failing" },
};
const summariesUnderTest: [string, SummaryData][] = [
  ["busy", busy],
  ["conflicts only", mine(many(2, { ...passed, mergeStateStatus: "DIRTY" }))],
  ["running", mine(many(2, pending))],
  ["all green", mine(many(3, passed))],
  ["only drafts", mine(many(2, { isDraft: true }))],
  ["no open PRs", mine([])],
  ["Deploy ready", deploy(many(2, passed))],
  ["Deploy one ready", deploy(many(1, passed))],
  ["Deploy approved and blocked", deploy([...many(2, { ...passed, mergeStateStatus: "BEHIND" }), pullRequest({ ...failing })])],
  ["Deploy approved and running", deploy(many(2, pending))],
  ["Deploy nothing approved", deploy([])],
  ["mine, every count at 120", ALL_AT_120_MINE],
  ["Deploy, every count at 120", ALL_AT_120_DEPLOY],
  ["Review waiting", review(waitingPrs)],
  ["Review nothing waits", review([])],
  ["Review, every count at 120", ALL_AT_120_REVIEW],
];

test.each(["scoreboard", "signal", "ledger"] as const)("every %s face keeps its text at 18 px or more and inside the key", (style) => {
  const faces = summariesUnderTest.flatMap(([, data]) => [0, 1].map((frame) => renderSummary(data, style, frame, "github")));
  for (const face of faces) expectTextFitsKey(face, SUMMARY_MIN_TEXT);
});

const BITBUCKET_CAP = '<rect x="116" y="0" width="28" height="25" fill="#0052cc"/>';

test("every face draws the cap of its host once, and no cap for two hosts", () => {
  for (const style of SUMMARY_STYLES) {
    for (const [name, data] of summariesUnderTest) {
      expect(renderSummary(data, style, 0, "bitbucket").split(BITBUCKET_CAP), `${style} ${name}`).toHaveLength(2);
      expect(renderSummary(data, style, 0, null), `${style} ${name}`).not.toContain('x="116"');
    }
  }
});

test("every connection face keeps its text at 18 px or more and inside the key", () => {
  const last = renderSummary(busy,"signal", 0, "github");
  const loading = renderSummaryLoading("My PRs", 0, "github");
  const tokenFaces = Object.keys(TOKEN_FACES) as TokenFace[];
  const faces = [
    loading,
    ...tokenFaces.map((face) => renderSummaryToken("Deploy", face, null, "github")),
    ...tokenFaces.map((face) => renderSummaryToken("Deploy", face, "Bitbucket", null)),
    renderSummaryNotice(last, "My PRs", { kind: "paused", untilText: "until 14:05" }, null, true, "github"),
    renderSummaryNotice(last, "My PRs", { kind: "text", text: "offline 59m" }, null, true, "github"),
    renderSummaryNotice(loading, "My PRs", { kind: "text", text: "offline" }, null, true, "github"),
    renderSummaryNotice(last, "My PRs", { kind: "text", text: "token needs SSO" }, "Bitbucket", false, null),
    renderSummaryNotice(last, "My PRs", { kind: "text", text: "token no access" }, "Bitbucket", false, null),
    renderSummaryNotice(last, "My PRs", { kind: "paused", untilText: "until 14:05" }, "Bitbucket", true, null),
  ];
  for (const face of faces) expectTextFitsKey(face, SUMMARY_MIN_TEXT);
});

test("unknown summary styles give the key's own default", () => {
  expect(summaryStyleOf("ledger", "mine")).toBe("ledger");
  expect(summaryStyleOf("neon", "deploy")).toBe("signal");
  expect(summaryStyleOf(undefined, "mine")).toBe("scoreboard");
  expect(summaryStyleOf(undefined, "review")).toBe("signal");
});
