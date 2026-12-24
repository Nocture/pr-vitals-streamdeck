import { beforeEach, expect, test, vi } from "vitest";
import { BUILD_LABEL } from "./build";
import { SVG_DATA_PREFIX } from "./face/svg";
import type { TokenFace } from "./hosts/host-source";
import { type AccountView, answerPropertyInspector, type PropertyInspectorHost, type PropertyInspectorRequest } from "./property-inspector";
import type { Host } from "./prs/pull-request";
import { streamDeckMock } from "./test-support";

vi.mock("@elgato/streamdeck", async () => (await import("./test-support")).streamDeckMock);

const sendToPropertyInspector = streamDeckMock.default.ui.sendToPropertyInspector;
const openUrl = streamDeckMock.default.system.openUrl;

const ACCOUNT_VIEW: AccountView = {
  hosts: [
    {
      host: "github",
      name: "GitHub",
      token: { kind: "connected", name: "Jane Doe", email: "jane@example.com" },
      sources: [{ id: "Nocture", label: "Nocture (your own repos)", isShown: false }],
      updatedMs: 1_700_000_000_000,
      pollIntervalMs: 60_000,
    },
    { host: "bitbucket", name: "Bitbucket", token: { kind: "noToken" }, sources: [], updatedMs: null, pollIntervalMs: 60_000 },
  ],
  hasSourceChoice: true,
  jira: { kind: "connected", host: "acme.atlassian.net", isTyped: false },
  jiraProjectCount: 3,
  jiraUpdatedMs: 1_700_000_100_000,
};

const status = {
  activateAccount: vi.fn(),
  accountView: () => ACCOUNT_VIEW,
  setRepoColor: vi.fn(async () => {}),
  setSourceShown: vi.fn(async () => {}),
  tokenPageOf: vi.fn((host: Host | null, face: TokenFace) => `https://example.com/tokens/${host}/${face}`),
  capFor: () => "bitbucket" as const,
} satisfies PropertyInspectorHost;

beforeEach(() => {
  vi.clearAllMocks();
});

test("the token link of a host opens the page for a new token of that host", async () => {
  await answerPropertyInspector({ event: "openTokenPage", host: "bitbucket" }, status);
  expect(openUrl).toHaveBeenCalledExactlyOnceWith("https://example.com/tokens/bitbucket/missing");
});

test("the build reply carries the build label", async () => {
  await answerPropertyInspector({ event: "getBuild" }, status);
  expect(sendToPropertyInspector).toHaveBeenCalledWith({ event: "build", label: BUILD_LABEL });
});

test("a request for the account starts the account check and answers the account view", async () => {
  await answerPropertyInspector({ event: "getAccount" }, status);
  expect(status.activateAccount).toHaveBeenCalledOnce();
  expect(sendToPropertyInspector).toHaveBeenCalledExactlyOnceWith({ event: "account", ...ACCOUNT_VIEW });
});

test("answers an image for each guide face that the page names, and the default styles", async () => {
  await answerPropertyInspector({ event: "getGuideFaces" }, status);
  const [reply] = sendToPropertyInspector.mock.lastCall as [{ faces: Record<string, string>; defaultStyles: object }];
  const names = ["prKey", "jiraWindow", "back", ...["mine", "deploy", "review"].flatMap((list) => ["scoreboard", "signal", "ledger"].map((style) => `${list}-${style}`))];
  expect(Object.keys(reply.faces).sort()).toEqual(names.sort());
  expect(Object.values(reply.faces).every((face) => face.startsWith(SVG_DATA_PREFIX))).toBe(true);
  expect(reply.defaultStyles).toEqual({ mine: "scoreboard", deploy: "signal", review: "signal" });
});

test("the guide faces of the summary keys have the cap of the account", async () => {
  await answerPropertyInspector({ event: "getGuideFaces" }, status);
  const [reply] = sendToPropertyInspector.mock.lastCall as [{ faces: Record<string, string> }];
  const mineFace = decodeURIComponent(reply.faces["mine-scoreboard"].slice(SVG_DATA_PREFIX.length));
  expect(mineFace).toMatch(/<rect x="116"[^>]*fill="#0052cc"/);
});

test("passes a colour choice to the host", async () => {
  await answerPropertyInspector({ event: "setRepoColor", repo: "billing", color: "#38bdf8" }, status);
  expect(status.setRepoColor).toHaveBeenCalledWith("billing", "#38bdf8");
});

test("passes a choice of Show PRs from to the host with its host and id", async () => {
  await answerPropertyInspector({ event: "setSourceShown", host: "github", id: "acme", isShown: false }, status);
  expect(status.setSourceShown).toHaveBeenCalledWith("github", "acme", false);
});

test.each([
  { event: "openTokenPage", host: "gitlab" },
  { event: "setSourceShown", host: "gitlab", id: "acme", isShown: false },
])("a request that names an unknown host calls nothing: $event", async (request) => {
  await answerPropertyInspector(request as unknown as PropertyInspectorRequest, status);
  expect(status.tokenPageOf).not.toHaveBeenCalled();
  expect(openUrl).not.toHaveBeenCalled();
  expect(status.setSourceShown).not.toHaveBeenCalled();
});
