import type { Mergeability } from "./parse";

export const MERGEABILITY_MAX_AGE_MS = 1_800_000;

type Entry = { signature: string; value: Mergeability | null; storedMs: number };

/** The merge state of each pull request, kept until the pull request changes. See docs/how-it-works.md. */
export class MergeabilityCache {
  private readonly entries = new Map<string, Entry>();
  private pausedUntilMs = 0;

  /** The stored value, when it has this signature and is younger than MERGEABILITY_MAX_AGE_MS. null: a failed call. */
  get(identity: string, signature: string, nowMs: number): Mergeability | null | undefined {
    const entry = this.entries.get(identity);
    const isValid = entry !== undefined && entry.signature === signature && nowMs - entry.storedMs < MERGEABILITY_MAX_AGE_MS;
    return isValid ? entry.value : undefined;
  }

  set(identity: string, signature: string, value: Mergeability | null, nowMs: number): void {
    this.entries.set(identity, { signature, value, storedMs: nowMs });
  }

  /** Forgets every pull request that is not in the set. */
  keepOnly(identities: Set<string>): void {
    for (const identity of this.entries.keys()) {
      if (!identities.has(identity)) this.entries.delete(identity);
    }
  }

  pauseUntil(untilMs: number): void {
    this.pausedUntilMs = untilMs;
  }

  isPaused(nowMs: number): boolean {
    return nowMs < this.pausedUntilMs;
  }
}
