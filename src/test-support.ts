import { expect, vi } from "vitest";
import { textWidth } from "./face/fit-text";
import { KEY_SIZE } from "./face/svg";
import { VIEWER_LOGIN_QUERY, VIEWER_QUERY } from "./github/query";
import type { PullRequest } from "./prs/pull-request";

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

export function prNode(overrides: object = {}): object {
  return {
    id: "PR_10342",
    number: 10342,
    title: "ABC-20415 Profile page: avatar upload",
    url: "https://github.com/acme/billing/pull/10342",
    createdAt: "2026-11-11T10:00:00Z",
    isDraft: false,
    headRefName: "ABC-20415-Avatar-upload-design",
    baseRefName: "main",
    reviewDecision: "REVIEW_REQUIRED",
    mergeStateStatus: "BEHIND",
    repository: { name: "billing", owner: { login: "acme" } },
    statusCheckRollup: {
      state: "PENDING",
      contexts: {
        checkRunCountsByState: [
          { state: "SUCCESS", count: 9 },
          { state: "IN_PROGRESS", count: 1 },
        ],
        statusContextCountsByState: [],
      },
    },
    ...overrides,
  };
}

export function pullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    host: "github",
    number: 10342,
    title: "ABC-20415 Profile page: avatar upload",
    url: "https://github.com/acme/billing/pull/10342",
    createdAt: "2026-11-11T10:00:00Z",
    isDraft: false,
    sourceBranch: "ABC-20415-Avatar-upload-design",
    destinationBranch: "main",
    reviewDecision: "REVIEW_REQUIRED",
    mergeStateStatus: "BEHIND",
    repository: "billing",
    owner: "acme",
    rollupState: "PENDING",
    finishedChecks: 9,
    totalChecks: 10,
    ...overrides,
  };
}

export function searchBody(nodes: object[], issueCount = nodes.length): object {
  return { data: { search: { issueCount, nodes } } };
}

export function viewerBody(login = "Nocture", organizations: string[] = ["acme"]): object {
  return { data: { viewer: { login, organizations: { nodes: organizations.map((name) => ({ login: name })) } } } };
}

export const VIEWER_EMAIL = "nocture@example.com";
const EMAILS_URL = "https://api.github.com/user/emails?per_page=100";
const TENANT_INFO_PATH = "/_edge/tenant_info";
const ATLASSIAN_SITE_SUFFIX = ".atlassian.net";

// The cloud id that tenant_info gives, without a login, for the site of a host. null: the host is no Jira site.
export function tenantInfoAnswer(url: string, jiraSites: Record<string, string>): Response | null {
  const { host, pathname } = new URL(url);
  if (!host.endsWith(ATLASSIAN_SITE_SUFFIX) || pathname !== TENANT_INFO_PATH) return null;
  return Object.hasOwn(jiraSites, host) ? json(200, { cloudId: jiraSites[host] }) : json(404, {});
}

// Answers the viewer queries, the emails and the tenant_info of the Jira sites itself, and hands every other request
// to `search`. jiraSites: the cloud id of each Jira site, by host. Any other *.atlassian.net host is no Jira site.
export type SearchFetch = (url: string, init: RequestInit) => Response | Promise<Response>;

export function githubFetch(search: SearchFetch, { jiraSites = {} }: { jiraSites?: Record<string, string> } = {}) {
  return async (url: string, init: RequestInit) => {
    const tenantInfo = tenantInfoAnswer(url, jiraSites);
    if (tenantInfo !== null) return tenantInfo;
    if (url === EMAILS_URL) return json(200, [{ email: VIEWER_EMAIL, primary: true, verified: true }]);
    const query = init.body === undefined ? undefined : JSON.parse(String(init.body)).query;
    return query === VIEWER_QUERY || query === VIEWER_LOGIN_QUERY ? json(200, viewerBody()) : search(url, init);
  };
}

export function svgTexts(svg: string): string[] {
  return [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(([, content]) =>
    content.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
  );
}

const TEXT_ELEMENT = /<text x="([\d.-]+)" y="[\d.-]+" text-anchor="(\w+)" font-family="Arial" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g;

// Each text of the face is at least minSize and lies inside the key.
export function expectTextFitsKey(face: string, minSize: number): void {
  for (const [, x, anchor, size, content] of face.matchAll(TEXT_ELEMENT)) {
    const width = textWidth(content, Number(size));
    const left = anchor === "middle" ? Number(x) - width / 2 : anchor === "end" ? Number(x) - width : Number(x);
    expect(Number(size), content).toBeGreaterThanOrEqual(minSize);
    expect(left, content).toBeGreaterThanOrEqual(0);
    expect(left + width, content).toBeLessThanOrEqual(KEY_SIZE);
  }
}

const PR_SLOT_MANIFEST_ID = "com.nocture.prvitals.pr-slot";
// A key in a multi-action has no position. Its device does not matter for the slots.
const MULTI_ACTION_DEVICE_ID = "deck-multi-action";

// The mock does not load the SDK, so it brings the DeviceType members that the plugin uses, with the SDK's values.
const DEVICE_TYPES = { StreamDeckMini: 1, StreamDeckXL: 2, StreamDeckMobile: 3 };

export type KeyPosition = { deviceId: string; row: number; column: number };
type KeyOptions = { manifestId?: string; deviceType?: number; settings?: object };

// `name` tells two keys apart. A key in a multi-action has the position null.
export function createKey(
  position: KeyPosition | null,
  name: string,
  { manifestId = PR_SLOT_MANIFEST_ID, deviceType = DEVICE_TYPES.StreamDeckXL, settings = {} }: KeyOptions = {},
) {
  return {
    id: "key-" + name,
    manifestId,
    settings,
    device: { id: position?.deviceId ?? MULTI_ACTION_DEVICE_ID, type: deviceType },
    coordinates: position === null ? undefined : { row: position.row, column: position.column },
    isKey: () => true,
    isInMultiAction: () => position === null,
    setImage: vi.fn(async (_image?: string) => {}),
  };
}

export type FakeKey = ReturnType<typeof createKey>;

// Sends the event that the SDK sends when the key appears.
export function appear(action: { onWillAppear?: Function }, key: FakeKey): void {
  void action.onWillAppear?.({ action: key, payload: { settings: key.settings } });
}

// The keys on screen and the Stream Deck global settings.
export const stage = { globalSettings: {} as object, keys: [] as FakeKey[] };

// The parts of @elgato/streamdeck that the plugin uses. Each action sees the keys of its own manifest id.
export const streamDeckMock = {
  default: {
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    settings: {
      getGlobalSettings: vi.fn(async () => stage.globalSettings),
      setGlobalSettings: vi.fn(async (settings: object) => {
        stage.globalSettings = settings;
      }),
      onDidReceiveGlobalSettings: vi.fn(),
    },
    ui: { sendToPropertyInspector: vi.fn(async (_payload: object) => {}) },
    system: { openUrl: vi.fn(async (_url: string) => {}), onSystemDidWakeUp: vi.fn() },
    profiles: { switchToProfile: vi.fn(async (_deviceId: string, _profile?: string) => {}) },
  },
  DeviceType: DEVICE_TYPES,
  action: ({ UUID }: { UUID: string }) => (target: { prototype: object }) => {
    Object.assign(target.prototype, { manifestId: UUID });
    return target;
  },
  SingletonAction: class {
    get actions() {
      const manifestId = (this as { manifestId?: string }).manifestId;
      return stage.keys.filter((key) => key.manifestId === manifestId);
    }
  },
};
