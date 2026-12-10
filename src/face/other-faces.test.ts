import { expect, test } from "vitest";
import { expectTextFitsKey, svgTexts } from "../test-support";
import {
  renderBack,
  renderEmptySlot,
  renderHostNotice,
  renderJiraWindow,
  renderNoData,
  renderNothingApproved,
  renderOverflow,
  renderTokenFace,
} from "./other-faces";

// The smallest text of the slot faces: "press to fix" on the token face.
const SLOT_MIN_TEXT = 13;

test("the overflow key counts the hidden pull requests and names their host", () => {
  expect(svgTexts(renderOverflow(7, "Bitbucket"))).toEqual(["+7", "more PRs", "on Bitbucket"]);
});

test("the overflow key of pull requests from two hosts names no host", () => {
  expect(svgTexts(renderOverflow(7, null))).toEqual(["+7", "more PRs"]);
});

test("the empty slot says there is no PR", () => {
  expect(svgTexts(renderEmptySlot())).toEqual(["No PR"]);
});

test("the nothing-approved face says so", () => {
  expect(svgTexts(renderNothingApproved())).toEqual(["Nothing", "approved yet"]);
});

test("the Back face names the list", () => {
  expect(svgTexts(renderBack("deploy"))).toEqual(["Back", "deploy"]);
  expect(svgTexts(renderBack(null))).toEqual(["Back"]);
});

test.each(["my PRs · Bitbucket", "deploy · Bitbucket", "review · Bitbucket"])("the Back face keeps a label with a host whole, inside the key: %s", (label) => {
  const face = renderBack(label);
  expect(svgTexts(face)).toEqual(["Back", label]);
  expectTextFitsKey(face, SLOT_MIN_TEXT);
});

test("the no-data face says there is no data and why", () => {
  expect(svgTexts(renderNoData("paused to 14:05"))).toEqual(["No data", "paused to 14:05"]);
});

test.each([
  ["missing", ["Add a", "token", "press to fix"]],
  ["expired", ["Token", "expired", "press to fix"]],
  ["sso", ["Token", "needs SSO", "press to fix"]],
  ["noAccess", ["Token", "no access", "press to fix"]],
] as const)("each token face names its problem: %s", (face, expected) => {
  expect(svgTexts(renderTokenFace(face, null))).toEqual(expected);
});

test.each([
  ["missing", "Bitbucket", ["Add Bitbucket", "token", "press to fix"]],
  ["expired", "Bitbucket", ["Bitbucket", "token expired", "press to fix"]],
  ["sso", "GitHub", ["GitHub", "needs SSO", "press to fix"]],
  ["noAccess", "Bitbucket", ["Bitbucket", "no access", "press to fix"]],
] as const)("a token face with a host name names the host on its first line: %s", (face, hostName, expected) => {
  expect(svgTexts(renderTokenFace(face, hostName))).toEqual(expected);
});

test.each(["expired", "sso", "noAccess"] as const)("a token problem shows an amber key: %s", (face) => {
  expect(renderTokenFace(face, null)).toContain('stroke="#ffb020"');
});

test("the notice key names the host and its state, and asks for a fix of a token", () => {
  expect(svgTexts(renderHostNotice("Bitbucket", "token expired", true))).toEqual(["Bitbucket", "token expired", "press to fix"]);
});

test("a notice key that nothing can fix only names the host and its state", () => {
  expect(svgTexts(renderHostNotice("Bitbucket", "loading", false))).toEqual(["Bitbucket", "loading"]);
});

test("a notice key without a host name shows the state alone", () => {
  expect(svgTexts(renderHostNotice(null, "offline", false))).toEqual(["offline"]);
});

test("the token faces with a host name and the notice key keep their longest texts whole, inside the key", () => {
  const longest = renderHostNotice("Bitbucket", "token needs SSO", true);
  expect(svgTexts(longest)).toEqual(["Bitbucket", "token needs SSO", "press to fix"]);
  const faces = [
    longest,
    renderHostNotice("Bitbucket", "paused to 14:05", false),
    ...(["missing", "expired", "sso", "noAccess"] as const).map((face) => renderTokenFace(face, "Bitbucket")),
  ];
  for (const face of faces) expectTextFitsKey(face, SLOT_MIN_TEXT);
});

test.each([
  ["ticket", 3, ["Press again", "to open JIRA", "3s"], "#1868db", "#c9dcff"],
  ["noTicket", 2, ["No JIRA", "ticket", "2s"], "#232325", "#8e8e93"],
  ["noSite", 1, ["Set the", "JIRA site", "1s"], "#232325", "#8e8e93"],
] as const)("the Jira window face says what a second press does and counts down: %s", (kind, secondsLeft, texts, background, countdownColor) => {
  const svg = renderJiraWindow(kind, secondsLeft);
  expect(svgTexts(svg)).toEqual(texts);
  expect(svg).toContain(`<rect x="0" y="0" width="144" height="144" fill="${background}"`);
  expect(svg).toContain(`y="122" text-anchor="middle" font-family="Arial" font-size="40" font-weight="700" fill="${countdownColor}">${secondsLeft}s<`);
});
