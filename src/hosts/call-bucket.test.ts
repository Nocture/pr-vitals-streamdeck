import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CallBucket } from "./call-bucket";

const SECONDS_PER_CALL = 18_000; // 200 calls per hour

let bucket: CallBucket;
let taken: number;

async function takeMany(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await bucket.take();
    taken += 1;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  bucket = new CallBucket(40, 200);
  taken = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

test("lets 40 calls out at once, then one call every 18 s", async () => {
  void takeMany(42);
  await vi.advanceTimersByTimeAsync(0);
  expect(taken).toBe(40);
  await vi.advanceTimersByTimeAsync(SECONDS_PER_CALL);
  expect(taken).toBe(41);
  await vi.advanceTimersByTimeAsync(SECONDS_PER_CALL);
  expect(taken).toBe(42);
});

test("refills while idle, but never above 40 calls", async () => {
  void takeMany(40);
  await vi.advanceTimersByTimeAsync(2 * 3_600_000);
  taken = 0;
  void takeMany(41);
  await vi.advanceTimersByTimeAsync(0);
  expect(taken).toBe(40);
});
