import { USER_AGENT } from "../product";
import {
  BitbucketForbiddenError,
  BitbucketRateLimitError,
  BitbucketRequestError,
  BitbucketServerError,
  BitbucketUnauthorizedError,
} from "./errors";

const BITBUCKET_API_URL = "https://api.bitbucket.org/2.0";
export const REQUEST_TIMEOUT_MS = 15_000;
export const RATE_LIMIT_WAIT_MS = 600_000;
const UNEXPECTED_RESPONSE = "Unexpected Bitbucket response";
const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
export const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;
const SERVER_FAILURE_ATTEMPTS = 2;
const RETRY_AFTER_HEADER = "Retry-After";
const REQUEST_ID_HEADER = "atl-request-id";
const MAX_RETRY_AFTER_SECONDS = 86_400;
const MILLISECONDS_PER_SECOND = 1_000;

type Query = Record<string, string>;

// beforeAttempt runs before each try of a call, so that the caller can count or space the tries.
export type CallHooks = { warn: (message: string) => void; beforeAttempt?: () => void | Promise<void> };

type ErrorBody = { error?: { message?: unknown; detail?: { required?: unknown; granted?: unknown } } } | null;

export function missingScopesMessage(scopes: string[]): string {
  return scopes.length === 1 ? `The token lacks the scope ${scopes[0]}` : `The token lacks the scopes ${scopes.join(", ")}`;
}

/** The error for an answer with a good status but a body of the wrong shape. */
export function unexpectedResponseError(): BitbucketRequestError {
  return new BitbucketRequestError(HTTP_OK, UNEXPECTED_RESPONSE);
}

/** Sends one GET. A failing status becomes one of the errors of errors.ts. */
export async function bitbucketRequest(token: string, path: string, query: Query = {}): Promise<Response> {
  const search = new URLSearchParams(query).toString();
  const response = await fetch(`${BITBUCKET_API_URL}${path}${search === "" ? "" : `?${search}`}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await failureOf(response);
  return response;
}

/** The JSON body of the `next` link of a page. A link outside the API fails without a call, so the token goes only to Bitbucket. */
export function bitbucketGetNext(token: string, url: string): Promise<unknown> {
  if (!url.startsWith(`${BITBUCKET_API_URL}/`)) return Promise.reject(unexpectedResponseError());
  return bitbucketGet(token, url.slice(BITBUCKET_API_URL.length));
}

/** The JSON body of one GET. */
export async function bitbucketGet(token: string, path: string, query?: Query): Promise<unknown> {
  const response = await bitbucketRequest(token, path, query);
  try {
    return await response.json();
  } catch {
    throw unexpectedResponseError();
  }
}

/**
 * Runs one call to Bitbucket. A failure on Bitbucket's side is tried again, one time.
 * The reason is in "When it updates" of docs/how-it-works.md. Each failed try is reported with the time that it took.
 */
export async function callBitbucket<T>({ warn, beforeAttempt }: CallHooks, call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await beforeAttempt?.();
    const startMs = Date.now();
    try {
      return await call();
    } catch (error) {
      const isRetried = error instanceof BitbucketServerError && attempt < SERVER_FAILURE_ATTEMPTS;
      const seconds = ((Date.now() - startMs) / MILLISECONDS_PER_SECOND).toFixed(1);
      const message = error instanceof Error ? error.message : String(error);
      warn(`Bitbucket call failed after ${seconds} s${isRetried ? ", trying again" : ""}: ${message}`);
      if (!isRetried) throw error;
    }
  }
}

async function failureOf(response: Response): Promise<Error> {
  const { status } = response;
  if (status === HTTP_TOO_MANY_REQUESTS) return new BitbucketRateLimitError(Date.now() + rateLimitWaitMs(response.headers));
  const body = await errorBodyOf(response);
  const missingScopes = status === HTTP_FORBIDDEN ? missingScopesOf(body) : [];
  const message = missingScopes.length > 0 ? missingScopesMessage(missingScopes) : failureMessageOf(response, body);
  if (status === HTTP_UNAUTHORIZED) return new BitbucketUnauthorizedError(message);
  if (status === HTTP_FORBIDDEN) return new BitbucketForbiddenError(message);
  if (status >= HTTP_SERVER_ERROR) return new BitbucketServerError(status, message, response.headers.get(REQUEST_ID_HEADER));
  return new BitbucketRequestError(status, message);
}

// A body that is not JSON, or that was read before, counts as no body.
async function errorBodyOf(response: Response): Promise<ErrorBody> {
  try {
    return (await response.json()) as ErrorBody;
  } catch {
    return null;
  }
}

function missingScopesOf(body: ErrorBody): string[] {
  const required = body?.error?.detail?.required;
  if (!Array.isArray(required) || !required.every((scope) => typeof scope === "string")) return [];
  const granted = body?.error?.detail?.granted;
  const grantedScopes: unknown[] = Array.isArray(granted) ? granted : [];
  return required.filter((scope) => !grantedScopes.includes(scope));
}

function failureMessageOf(response: Response, body: ErrorBody): string {
  const message = body?.error?.message;
  if (typeof message === "string") return message;
  return response.statusText !== "" ? response.statusText : `HTTP ${response.status}`;
}

// Bitbucket promises no Retry-After, so a missing or odd value waits RATE_LIMIT_WAIT_MS.
function rateLimitWaitMs(headers: Headers): number {
  const header = headers.get(RETRY_AFTER_HEADER);
  const seconds = header === null || header.trim() === "" ? Number.NaN : Number(header);
  const isUsable = Number.isFinite(seconds) && seconds >= 0 && seconds <= MAX_RETRY_AFTER_SECONDS;
  return isUsable ? seconds * MILLISECONDS_PER_SECOND : RATE_LIMIT_WAIT_MS;
}
