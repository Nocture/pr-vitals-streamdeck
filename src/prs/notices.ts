import type { ReviewIssue, TokenFace } from "../hosts/host-source";
import type { HostNotice } from "./list-state";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

export function formatAge(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MS_PER_MINUTE));
  if (minutes < MINUTES_PER_HOUR) return `${minutes}m`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) return `${hours}h`;
  return `${Math.floor(hours / HOURS_PER_DAY)}d`;
}

export function formatClock(timeMs: number): string {
  const time = new Date(timeMs);
  return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
}

const LOADING_TEXT = "loading";
const TOKEN_TEXTS: Record<TokenFace, string> = {
  missing: "add token",
  expired: "token expired",
  sso: "token needs SSO",
  noAccess: "token no access",
};

function offlineText(updatedMs: number | null, nowMs: number): string {
  return updatedMs === null ? "offline" : `offline ${formatAge(nowMs - updatedMs)}`;
}

function pausedText(untilMs: number): string {
  return `paused to ${formatClock(untilMs)}`;
}

function outdatedText(updatedMs: number, nowMs: number): string {
  return `${formatAge(nowMs - updatedMs)} old`;
}

export function noticeOf(issue: ReviewIssue | null, updatedMs: number | null, nowMs: number): string | null {
  if (issue === null) return null;
  switch (issue.kind) {
    case "offline":
      return offlineText(updatedMs, nowMs);
    case "rateLimited":
      return pausedText(issue.untilMs);
    case "outdated":
      // Only a list with data can be outdated.
      return updatedMs === null ? null : outdatedText(updatedMs, nowMs);
  }
}

export function noticeText(notice: HostNotice, nowMs: number): string {
  switch (notice.kind) {
    case "loading":
      return LOADING_TEXT;
    case "token":
      return TOKEN_TEXTS[notice.face];
    case "offline":
      return offlineText(notice.updatedMs, nowMs);
    case "paused":
      return pausedText(notice.untilMs);
    case "outdated":
      return outdatedText(notice.updatedMs, nowMs);
  }
}
