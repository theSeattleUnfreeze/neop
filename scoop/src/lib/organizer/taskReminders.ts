import { parseOutpointQuery, walletOutpointHref } from "./walletLinks";

/** Open reminders inside this many local calendar days show in the header. */
export const UPCOMING_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export type DueBucket = "overdue" | "upcoming" | "later" | "undated";

/** Local calendar day as a UTC timestamp, so comparisons ignore the clock time. */
export function calendarDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dueBucket(dueAt: Date | null | undefined, now: Date): DueBucket {
  if (!dueAt || Number.isNaN(dueAt.getTime())) return "undated";
  const due = calendarDay(dueAt);
  const today = calendarDay(now);
  if (due < today) return "overdue";
  if (due <= today + UPCOMING_DAYS * DAY_MS) return "upcoming";
  return "later";
}

export function localDateInput(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The calendar date the operator picked, stored at 12:00 UTC.
 * Noon stays on that same date in every ordinary timezone.
 */
export function dateInputToDueAt(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function dueAtToDateInput(dueAt: Date): string {
  const month = String(dueAt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dueAt.getUTCDate()).padStart(2, "0");
  return `${dueAt.getUTCFullYear()}-${month}-${day}`;
}

export function dueLabel(dueAt: Date, now: Date): string {
  if (calendarDay(dueAt) === calendarDay(now)) return "Due today";
  const text = dueAt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const bucket = dueBucket(dueAt, now);
  if (bucket === "overdue") return `Overdue · ${text}`;
  if (bucket === "upcoming") return `Due ${text}`;
  return text;
}

export type TaskTarget = {
  accountId?: number | null;
  metadata?: { txid?: string; vout?: number | string } | null;
};

function metadataVout(value: number | string | undefined): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value)) return Number(value);
  return null;
}

export function taskTargetHref(task: TaskTarget): string | null {
  if (!task.accountId) return null;
  const txid = task.metadata?.txid;
  const vout = metadataVout(task.metadata?.vout);
  if (typeof txid === "string" && /^[0-9a-fA-F]{64}$/.test(txid) && vout != null) {
    return walletOutpointHref(task.accountId, txid, vout);
  }
  return `/wallets/${task.accountId}`;
}

export function parseTaskAttachment(input: {
  accountId?: number | null;
  outpoint?: string | null;
}):
  | { ok: true; accountId: number | null; outpoint: { txid: string; vout: number } | null }
  | { ok: false; error: string } {
  let accountId: number | null = null;
  if (input.accountId != null) {
    if (!Number.isInteger(input.accountId) || input.accountId <= 0) {
      return { ok: false, error: "invalid wallet" };
    }
    accountId = input.accountId;
  }
  if (input.outpoint == null || input.outpoint === "") {
    return { ok: true, accountId, outpoint: null };
  }
  const outpoint = parseOutpointQuery(input.outpoint);
  if (!outpoint) return { ok: false, error: "invalid outpoint" };
  if (!accountId) return { ok: false, error: "a coin reminder needs a wallet" };
  return { ok: true, accountId, outpoint };
}

export function notifyTasksChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("scoop-tasks-changed"));
}
