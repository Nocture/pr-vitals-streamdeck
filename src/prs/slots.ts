import type { HostNotice } from "./list-state";
import type { PullRequest } from "./pull-request";
import { compareCodeUnits } from "./derive";

export type SlotKey = { id: string; deviceId: string; row: number; column: number };

export type SlotContent =
  | { kind: "pr"; pr: PullRequest }
  | { kind: "overflow"; count: number }
  | { kind: "notice"; notice: HostNotice }
  | { kind: "empty" };

export function orderSlotKeys<Key extends SlotKey>(keys: Key[]): Key[] {
  return [...keys].sort(
    (first, second) =>
      compareCodeUnits(first.deviceId, second.deviceId) || first.row - second.row || first.column - second.column,
  );
}

// totalCount can be larger than prs.length: a host returns only its first pull requests. A notice takes the last slot.
export function slotContents(prs: PullRequest[], slotCount: number, totalCount: number, notice: HostNotice | null = null): SlotContent[] {
  if (slotCount <= 0) return [];
  if (notice !== null) return [...slotContents(prs, slotCount - 1, totalCount), { kind: "notice", notice }];
  const hasOverflow = totalCount > slotCount;
  const shownCount = hasOverflow ? slotCount - 1 : slotCount;
  const contents: SlotContent[] = Array.from({ length: shownCount }, (_, index) =>
    index < prs.length ? { kind: "pr", pr: prs[index] } : { kind: "empty" },
  );
  if (hasOverflow) contents.push({ kind: "overflow", count: totalCount - shownCount });
  return contents;
}
