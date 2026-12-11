export class BitbucketUnauthorizedError extends Error {}

/** Bitbucket refuses the token access to the data, for example because the token lacks a scope. */
export class BitbucketForbiddenError extends Error {}

export class BitbucketRateLimitError extends Error {
  constructor(readonly resetMs: number) {
    super(`Bitbucket rate limit until ${new Date(resetMs).toISOString()}`);
  }
}

export class BitbucketRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Bitbucket failed on its side, with an HTTP 5xx answer. The next call often works. */
export class BitbucketServerError extends BitbucketRequestError {
  constructor(status: number, message: string, requestId: string | null) {
    super(status, requestId === null ? message : `${message} (request ${requestId})`);
  }
}
