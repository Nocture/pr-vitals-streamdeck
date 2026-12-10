import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { json, streamDeckMock } from "../test-support";
import { JIRA_INTERVAL_MS, JIRA_NEW_TICKET_WAIT_MS, JIRA_STALE_MS, JiraStatuses } from "./statuses";
import type { JiraAccess, JiraCredentials } from "./types";

vi.mock("@elgato/streamdeck", async () => (await import("../test-support")).streamDeckMock);

const ACCESS: JiraAccess = { cloudId: "cloud-1", credentials: { email: "me@example.com", token: "jira-secret" } };
const NEW_TOKEN_ACCESS: JiraAccess = { ...ACCESS, credentials: { ...ACCESS.credentials, token: "new-secret" } };
const DONE = { name: "Done", isResolved: true };
const NOW = 1_700_000_000_000;
const warn = streamDeckMock.default.logger.warn;

type Bulkfetch = (tickets: string[]) => Response | Promise<Response>;

function allDone(tickets: string[]): Response {
  return json(200, { issues: tickets.map((key) => ({ key, fields: { status: { name: "Done", statusCategory: { key: "done" } } } })) });
}

// Each bulk call takes the next answer. The last answer repeats.
function stubJira(...answers: Bulkfetch[]) {
  let bulkCallCount = 0;
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const answer = answers[Math.min(bulkCallCount++, answers.length - 1)];
    return answer(JSON.parse(String(init.body)).issueIdsOrKeys);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

type FetchMock = ReturnType<typeof stubJira>;

function bulkCalls(fetchMock: FetchMock): RequestInit[] {
  return fetchMock.mock.calls.map(([, init]) => init);
}

function askedTickets(fetchMock: FetchMock): string[][] {
  return bulkCalls(fetchMock).map((init) => JSON.parse(String(init.body)).issueIdsOrKeys);
}

function basicAuthorization({ email, token }: JiraCredentials): string {
  return "Basic " + Buffer.from(`${email}:${token}`).toString("base64");
}

let statuses: JiraStatuses;

beforeEach(() => {
  warn.mockClear();
  statuses = new JiraStatuses();
  statuses.configure(ACCESS);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("asks Jira at once, then every 5 minutes", async () => {
  const fetchMock = stubJira(allDone);

  expect(await statuses.refresh(["ABC-1"], NOW)).toBe(true);
  expect(statuses.statusOf("ABC-1")).toEqual(DONE);
  await statuses.refresh(["ABC-1"], NOW + JIRA_INTERVAL_MS - 1);
  await statuses.refresh(["ABC-1"], NOW + JIRA_INTERVAL_MS);

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"], ["ABC-1"]]);
  expect(statuses.updatedMs).toBe(NOW + JIRA_INTERVAL_MS);
});

test("asks again within a minute for a new ticket", async () => {
  const fetchMock = stubJira(allDone);
  await statuses.refresh(["ABC-1"], NOW);

  await statuses.refresh(["ABC-1", "ABC-2"], NOW + JIRA_NEW_TICKET_WAIT_MS - 1);
  expect(await statuses.refresh(["ABC-1", "ABC-2"], NOW + JIRA_NEW_TICKET_WAIT_MS)).toBe(true);

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"], ["ABC-1", "ABC-2"]]);
  expect(statuses.statusOf("ABC-2")).toEqual(DONE);
});

test("without an access it never calls Jira", async () => {
  const fetchMock = stubJira(allDone);
  statuses.configure(null);

  expect(await statuses.refresh(["ABC-1"], NOW)).toBe(false);

  expect(fetchMock).not.toHaveBeenCalled();
});

test("a refused Jira token forgets every status and says that Jira refused it", async () => {
  stubJira(allDone, () => json(401, { errorMessages: ["Unauthorized"] }));
  await statuses.refresh(["ABC-1"], NOW);
  expect(statuses.isRefused).toBe(false);

  expect(await statuses.refresh(["ABC-1"], NOW + JIRA_INTERVAL_MS)).toBe(true);

  expect(statuses.statusOf("ABC-1")).toBeNull();
  expect(statuses.isRefused).toBe(true);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith("Jira poll failed: Jira refused the credentials");
});

test("a failed Jira call is tried again within a minute", async () => {
  const fetchMock = stubJira(() => json(502, {}), allDone);
  await statuses.refresh(["ABC-1"], NOW);

  await statuses.refresh(["ABC-1"], NOW + JIRA_NEW_TICKET_WAIT_MS - 1);
  expect(await statuses.refresh(["ABC-1"], NOW + JIRA_NEW_TICKET_WAIT_MS)).toBe(true);

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"], ["ABC-1"]]);
});

test("a refused Jira token is asked again only after 5 minutes", async () => {
  const fetchMock = stubJira(() => json(401, {}));
  await statuses.refresh(["ABC-1"], NOW);

  await statuses.refresh(["ABC-1"], NOW + JIRA_INTERVAL_MS - 1);
  await statuses.refresh(["ABC-1"], NOW + JIRA_INTERVAL_MS);

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"], ["ABC-1"]]);
});

test.each([
  ["refused", 401, NOW + JIRA_INTERVAL_MS],
  ["stale", 502, NOW + JIRA_STALE_MS],
])("statuses that are cleared as %s have no answer time", async (_reason, failedStatus, failedCallMs) => {
  stubJira(allDone, () => json(failedStatus, {}));
  await statuses.refresh(["ABC-1"], NOW);

  await statuses.refresh(["ABC-1"], failedCallMs);

  expect(statuses.updatedMs).toBeNull();
});

test("another failure keeps the statuses until 15 minutes after the last answer", async () => {
  stubJira(allDone, () => json(502, {}));
  await statuses.refresh(["ABC-1"], NOW);

  expect(await statuses.refresh(["ABC-1"], NOW + JIRA_STALE_MS - 1)).toBe(false);
  expect(statuses.statusOf("ABC-1")).toEqual(DONE);
  expect(await statuses.refresh(["ABC-1"], NOW + JIRA_STALE_MS - 1 + JIRA_INTERVAL_MS)).toBe(true);
  expect(statuses.statusOf("ABC-1")).toBeNull();
});

test("the same access keeps the statuses, and a changed token forgets them and asks at once", async () => {
  const fetchMock = stubJira(allDone);
  await statuses.refresh(["ABC-1"], NOW);

  statuses.configure({ ...ACCESS, credentials: { ...ACCESS.credentials } });
  expect(statuses.statusOf("ABC-1")).toEqual(DONE);
  statuses.configure(NEW_TOKEN_ACCESS);
  expect(statuses.statusOf("ABC-1")).toBeNull();
  await statuses.refresh(["ABC-1"], NOW + 1);

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"], ["ABC-1"]]);
});

test("a refresh while Jira has not answered yet asks nothing", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const fetchMock = stubJira(async (tickets) => {
    await answered;
    return allDone(tickets);
  });

  const first = statuses.refresh(["ABC-1"], NOW);
  expect(await statuses.refresh(["ABC-1", "ABC-2"], NOW + JIRA_INTERVAL_MS)).toBe(false);
  answer();
  await first;

  expect(askedTickets(fetchMock)).toEqual([["ABC-1"]]);
});

test("an access change during a call drops its answer and asks with the new access at once", async () => {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const fetchMock = stubJira(
    async (tickets) => {
      await answered;
      return allDone(tickets);
    },
    () => json(502, {}),
  );

  const first = statuses.refresh(["ABC-1"], NOW);
  statuses.configure(NEW_TOKEN_ACCESS);
  answer();
  await first;

  expect(statuses.statusOf("ABC-1")).toBeNull();
  const authorizations = bulkCalls(fetchMock).map((init) => (init.headers as Record<string, string>).Authorization);
  expect(authorizations).toEqual([basicAuthorization(ACCESS.credentials), basicAuthorization(NEW_TOKEN_ACCESS.credentials)]);
});

test("another Jira site forgets the statuses and asks that site at once", async () => {
  const fetchMock = stubJira(allDone);
  await statuses.refresh(["ABC-1"], NOW);

  statuses.configure({ ...ACCESS, cloudId: "cloud-2" });
  expect(statuses.statusOf("ABC-1")).toBeNull();
  await statuses.refresh(["ABC-1"], NOW + 1);

  expect(fetchMock.mock.calls.map(([url]) => url.split("/")[5])).toEqual(["cloud-1", "cloud-2"]);
});
