import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { json } from "../test-support";
import { BitbucketForbiddenError, BitbucketRateLimitError, BitbucketRequestError, BitbucketServerError, BitbucketUnauthorizedError } from "./errors";
import { bitbucketGet, bitbucketGetNext, bitbucketRequest, RATE_LIMIT_WAIT_MS } from "./http";

const NOW_MS = 1_700_000_000_000;
const fetchStub = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  vi.useRealTimers();
  fetchStub.mockReset();
  vi.unstubAllGlobals();
});

test("sends one GET with the token as a bearer token and the query in the address", async () => {
  fetchStub.mockResolvedValue(json(200, { uuid: "{u-1}" }));
  expect(await bitbucketGet("ATATT_abc", "/user", { fields: "uuid,display_name" })).toEqual({ uuid: "{u-1}" });
  expect(fetchStub).toHaveBeenCalledOnce();
  const [url, init] = fetchStub.mock.calls[0];
  expect(url).toBe("https://api.bitbucket.org/2.0/user?fields=uuid%2Cdisplay_name");
  expect(init.headers).toEqual({ Authorization: "Bearer ATATT_abc", Accept: "application/json", "User-Agent": "pr-vitals" });
});

test("an address without a query has no question mark", async () => {
  fetchStub.mockResolvedValue(json(200, {}));
  await bitbucketGet("token", "/user");
  expect(fetchStub.mock.calls[0][0]).toBe("https://api.bitbucket.org/2.0/user");
});

test("follows a next link of the API with the token", async () => {
  fetchStub.mockResolvedValue(json(200, { values: [] }));
  await bitbucketGetNext("token", "https://api.bitbucket.org/2.0/repositories/acme?page=2&pagelen=100");
  expect(fetchStub.mock.calls[0][0]).toBe("https://api.bitbucket.org/2.0/repositories/acme?page=2&pagelen=100");
  expect(fetchStub.mock.calls[0][1].headers.Authorization).toBe("Bearer token");
});

test("refuses a next link outside the API without a call, so the token goes only to Bitbucket", async () => {
  await expect(bitbucketGetNext("token", "https://api.bitbucket.org.example.com/2.0/repositories?page=2")).rejects.toBeInstanceOf(BitbucketRequestError);
  expect(fetchStub).not.toHaveBeenCalled();
});

test("the request gives the answer with its headers", async () => {
  fetchStub.mockResolvedValue(json(200, {}, { "x-oauth-scopes": "read:user:bitbucket" }));
  const response = await bitbucketRequest("token", "/user");
  expect(response.headers.get("x-oauth-scopes")).toBe("read:user:bitbucket");
});

test("a 401 answer is an unauthorized error with Bitbucket's message", async () => {
  fetchStub.mockResolvedValue(json(401, { type: "error", error: { message: "Token is invalid, expired, or not supported for this endpoint." } }));
  const failure = bitbucketGet("token", "/user");
  await expect(failure).rejects.toBeInstanceOf(BitbucketUnauthorizedError);
  await expect(failure).rejects.toThrow("Token is invalid, expired, or not supported for this endpoint.");
});

test("a 403 answer for a missing scope names the scope", async () => {
  const detail = { required: ["read:pullrequest:bitbucket"], granted: ["read:user:bitbucket"] };
  fetchStub.mockResolvedValue(json(403, { type: "error", error: { message: "Your credentials lack one or more required privilege scopes.", detail } }));
  const failure = bitbucketGet("token", "/user");
  await expect(failure).rejects.toBeInstanceOf(BitbucketForbiddenError);
  await expect(failure).rejects.toThrow("The token lacks the scope read:pullrequest:bitbucket");
});

test("another 403 answer keeps Bitbucket's message", async () => {
  fetchStub.mockResolvedValue(json(403, { type: "error", error: { message: "Access denied. You must have write or admin access." } }));
  const failure = bitbucketGet("token", "/user");
  await expect(failure).rejects.toBeInstanceOf(BitbucketForbiddenError);
  await expect(failure).rejects.toThrow("Access denied. You must have write or admin access.");
});

test("a 429 answer with Retry-After is a rate limit for that many seconds", async () => {
  fetchStub.mockResolvedValue(json(429, {}, { "Retry-After": "120" }));
  await expect(bitbucketGet("token", "/user")).rejects.toMatchObject({ resetMs: NOW_MS + 120_000 });
});

test.each([[{}], [{ "Retry-After": "soon" }], [{ "Retry-After": "-5" }], [{ "Retry-After": "999999999" }]])(
  "a 429 answer without a usable Retry-After is a rate limit for 10 minutes: %j",
  async (headers) => {
    fetchStub.mockResolvedValue(json(429, {}, headers));
    const failure = bitbucketGet("token", "/user");
    await expect(failure).rejects.toBeInstanceOf(BitbucketRateLimitError);
    await expect(failure).rejects.toMatchObject({ resetMs: NOW_MS + RATE_LIMIT_WAIT_MS });
  },
);

test.each([500, 503])("a %i answer is a server error with that status", async (status) => {
  fetchStub.mockResolvedValue(json(status, {}));
  const failure = bitbucketGet("token", "/user");
  await expect(failure).rejects.toBeInstanceOf(BitbucketServerError);
  await expect(failure).rejects.toMatchObject({ status });
});

test("another failing status is a request error with that status and Bitbucket's message", async () => {
  fetchStub.mockResolvedValue(json(404, { type: "error", error: { message: "No workspace with identifier 'nope'." } }));
  const failure = bitbucketGet("token", "/workspaces/nope");
  await expect(failure).rejects.toBeInstanceOf(BitbucketRequestError);
  await expect(failure).rejects.not.toBeInstanceOf(BitbucketServerError);
  await expect(failure).rejects.toMatchObject({ status: 404, message: "No workspace with identifier 'nope'." });
});

test("a failing answer without a JSON body still has a message", async () => {
  fetchStub.mockResolvedValue(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));
  await expect(bitbucketGet("token", "/user")).rejects.toMatchObject({ status: 502, message: "Bad Gateway" });
});

test("a server error names the request id of the answer", async () => {
  const headers = { "atl-request-id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d" };
  fetchStub.mockResolvedValue(new Response("<html>", { status: 503, statusText: "Service Unavailable", headers }));
  await expect(bitbucketGet("token", "/user")).rejects.toMatchObject({
    message: "Service Unavailable (request 0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d)",
  });
});

test("a good answer that is not JSON is a request error", async () => {
  fetchStub.mockResolvedValue(new Response("<html>", { status: 200 }));
  await expect(bitbucketGet("token", "/user")).rejects.toMatchObject({ status: 200, message: "Unexpected Bitbucket response" });
});
