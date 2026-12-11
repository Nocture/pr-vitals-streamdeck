import { afterEach, expect, test, vi } from "vitest";
import { json } from "../test-support";
import { BitbucketRequestError, BitbucketUnauthorizedError } from "./errors";
import { fetchDefaultBranch } from "./repository";

afterEach(() => vi.unstubAllGlobals());

test("reads the default branch of a repository", async () => {
  const fetchStub = vi.fn(async (_url: string, _init: RequestInit) => json(200, { mainbranch: { name: "master" } }));
  vi.stubGlobal("fetch", fetchStub);
  expect(await fetchDefaultBranch("token", "acme", "billing")).toBe("master");
  expect(fetchStub.mock.calls[0][0]).toBe("https://api.bitbucket.org/2.0/repositories/acme/billing?fields=mainbranch.name");
});

test("a repository without a default branch is a request error", async () => {
  vi.stubGlobal("fetch", async () => json(200, { mainbranch: null }));
  await expect(fetchDefaultBranch("token", "acme", "empty")).rejects.toBeInstanceOf(BitbucketRequestError);
});

test("a 401 is an unauthorized error", async () => {
  vi.stubGlobal("fetch", async () => json(401, {}));
  await expect(fetchDefaultBranch("token", "acme", "billing")).rejects.toBeInstanceOf(BitbucketUnauthorizedError);
});
