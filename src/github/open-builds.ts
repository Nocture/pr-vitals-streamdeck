import type { CommitStatus } from "./types";

type Build = { startedAt: number; lastEntryAt: number; lastWrittenMs: number };

/**
 * GitHub keeps one value for each status name, so the result of one job can hide the unfinished build of another job.
 * This reads the full history, newest first, and gives the time of the last entry of each build without a result.
 */
export function openBuilds(newestFirst: CommitStatus[]): number[] {
  const openByContext = new Map<string, Map<string, Build>>();
  [...newestFirst].reverse().forEach(({ context, state, link, writtenMs }, position) => {
    const open = openByContext.get(context) ?? new Map<string, Build>();
    openByContext.set(context, open);
    if (state === "pending") {
      open.set(link, { startedAt: open.get(link)?.startedAt ?? position, lastEntryAt: position, lastWrittenMs: writtenMs });
    } else {
      closeWithResult(open, link);
    }
  });
  return [...openByContext.values()].flatMap((open) => [...open.values()].map(({ lastWrittenMs }) => lastWrittenMs));
}

// Some CIs change the link of a build on the way. So a result also ends each build that wrote nothing since its own
// build started, and a result with an unknown link ends them all.
function closeWithResult(open: Map<string, Build>, link: string): void {
  const startedAt = open.get(link)?.startedAt ?? Infinity;
  open.delete(link);
  for (const [otherLink, other] of open) if (other.lastEntryAt < startedAt) open.delete(otherLink);
}
