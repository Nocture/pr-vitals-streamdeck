import { afterEach, expect, test, vi } from "vitest";
import { GitHubUnauthorizedError } from "./errors";
import { fetchCommitStatuses, fetchDefaultBranch, fetchEmails } from "./rest";
import { json } from "../test-support";

afterEach(() => vi.unstubAllGlobals());

test("reads the default branch of a repo", async () => {
  const fetchStub = vi.fn(async (_url: string, _init: RequestInit) => json(200, { default_branch: "master" }));
  vi.stubGlobal("fetch", fetchStub);
  expect(await fetchDefaultBranch(" ghp_secret ", "acme", "billing")).toBe("master");
  const [url, init] = fetchStub.mock.calls[0];
  expect(url).toBe("https://api.github.com/repos/acme/billing");
  expect(init.headers).toEqual({
    Authorization: "bearer ghp_secret",
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "pr-vitals",
  });
});

test("a 401 is an unauthorized error", async () => {
  vi.stubGlobal("fetch", async () => json(401, { message: "Bad credentials" }));
  await expect(fetchDefaultBranch("ghp_secret", "owner", "repo")).rejects.toBeInstanceOf(GitHubUnauthorizedError);
});

test("reads the verified emails, the primary one first", async () => {
  const emails = [
    { email: "old@example.com", primary: false, verified: true },
    { email: "unverified@example.com", primary: false, verified: false },
    { email: "me@example.com", primary: true, verified: true },
  ];
  vi.stubGlobal("fetch", async () => json(200, emails));
  expect(await fetchEmails("ghp_secret")).toEqual(["me@example.com", "old@example.com"]);
});

test.each([403, 404])("a token without the scope user:email gets no email: HTTP %i", async (status) => {
  vi.stubGlobal("fetch", async () => json(status, { message: "Not Found" }));
  expect(await fetchEmails("ghp_secret")).toEqual([]);
});

test("reads the statuses of a commit, and a status without a link has an empty one", async () => {
  const fetchStub = vi.fn(async (_url: string) =>
    json(200, [
      { context: "ci/build", state: "success", target_url: "https://ci.example.com/7", created_at: "2026-11-11T10:00:05Z" },
      { context: "ci/build", state: "pending", target_url: null, created_at: "2026-11-11T10:00:00Z" },
    ]),
  );
  vi.stubGlobal("fetch", fetchStub);
  expect(await fetchCommitStatuses("ghp_secret", "acme", "billing", "abc123")).toEqual([
    { context: "ci/build", state: "success", link: "https://ci.example.com/7", writtenMs: Date.parse("2026-11-11T10:00:05Z") },
    { context: "ci/build", state: "pending", link: "", writtenMs: Date.parse("2026-11-11T10:00:00Z") },
  ]);
  expect(fetchStub.mock.calls[0][0]).toBe("https://api.github.com/repos/acme/billing/commits/abc123/statuses?per_page=100");
});

test("an answer that is no list of statuses is a request error", async () => {
  vi.stubGlobal("fetch", async () => json(200, { message: "Moved" }));
  await expect(fetchCommitStatuses("ghp_secret", "acme", "billing", "abc123")).rejects.toThrow("Unexpected GitHub response");
});
