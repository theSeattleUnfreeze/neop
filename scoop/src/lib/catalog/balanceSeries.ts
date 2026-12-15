/**
 * Balance series from coin intervals. Each chain is its own total.
 * A coin on both tips counts in each tip total, and once in the "both" flavor.
 */

export type WindowId = "24h" | "7d" | "30d" | "90d" | "1y" | "all";

export const WINDOW_MS: Record<Exclude<WindowId, "all">, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
  "1y": 365 * 24 * 60 * 60 * 1000,
};

export const WINDOW_ORDER: WindowId[] = ["24h", "7d", "30d", "90d", "1y", "all"];

export type BalanceInterval = {
  accountId: number;
  /** Outpoint identity. Same key on both tips is one coin. */
  key: string;
  tip: "core" | "knots";
  valueSats: bigint;
  receivedAt: Date;
  /** Null while the coin is still unspent on this tip. */
  spentAt: Date | null;
};

export type BalanceStep = {
  t: number;
  coreOnly: bigint;
  knotsOnly: bigint;
  both: bigint;
  coreTotal: bigint;
  knotsTotal: bigint;
};

/** Shorter of one year and the span back to the earliest coin. */
export function defaultWindow(earliest: Date | null, now: Date): WindowId {
  if (!earliest) return "1y";
  const span = now.getTime() - earliest.getTime();
  if (span <= WINDOW_MS["1y"]) return "all";
  return "1y";
}

export function windowBounds(
  id: WindowId,
  earliest: Date | null,
  now: Date
): { start: Date; end: Date } {
  if (id === "all") {
    const start = earliest ?? new Date(now.getTime() - WINDOW_MS["1y"]);
    return { start, end: now };
  }
  return { start: new Date(now.getTime() - WINDOW_MS[id]), end: now };
}

function covers(interval: BalanceInterval, t: number): boolean {
  if (t < interval.receivedAt.getTime()) return false;
  if (interval.spentAt && t >= interval.spentAt.getTime()) return false;
  return true;
}

export function snapshotAt(
  intervals: BalanceInterval[],
  t: number
): Omit<BalanceStep, "t"> {
  const coins = new Map<
    string,
    { core?: bigint; knots?: bigint }
  >();
  for (const interval of intervals) {
    if (!covers(interval, t)) continue;
    const id = `${interval.accountId}:${interval.key}`;
    const row = coins.get(id) ?? {};
    row[interval.tip] = interval.valueSats;
    coins.set(id, row);
  }
  let coreOnly = 0n;
  let knotsOnly = 0n;
  let both = 0n;
  let coreTotal = 0n;
  let knotsTotal = 0n;
  for (const row of coins.values()) {
    const onCore = row.core != null;
    const onKnots = row.knots != null;
    if (onCore) coreTotal += row.core!;
    if (onKnots) knotsTotal += row.knots!;
    if (onCore && onKnots) both += row.core!;
    else if (onCore) coreOnly += row.core!;
    else if (onKnots) knotsOnly += row.knots!;
  }
  return { coreOnly, knotsOnly, both, coreTotal, knotsTotal };
}

/** One step at each receive or spend. Value is the balance after that instant. */
export function stepsFromIntervals(intervals: BalanceInterval[]): BalanceStep[] {
  const times = new Set<number>();
  for (const interval of intervals) {
    times.add(interval.receivedAt.getTime());
    if (interval.spentAt) times.add(interval.spentAt.getTime());
  }
  return [...times]
    .sort((a, b) => a - b)
    .map((t) => ({ t, ...snapshotAt(intervals, t) }));
}

export function earliestInterval(intervals: BalanceInterval[]): Date | null {
  let best: number | null = null;
  for (const interval of intervals) {
    const t = interval.receivedAt.getTime();
    if (best == null || t < best) best = t;
  }
  return best == null ? null : new Date(best);
}

export type SeriesSample = {
  t: number;
  coreOnly: number;
  knotsOnly: number;
  both: number;
  coreTotal: number;
  knotsTotal: number;
};

function num(value: bigint): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Hold the step function across the window. Uniform samples plus each event. */
export function sampleSteps(
  steps: BalanceStep[],
  start: Date,
  end: Date,
  count = 80
): SeriesSample[] {
  const startMs = start.getTime();
  const endMs = Math.max(startMs, end.getTime());
  const times = new Set<number>([startMs, endMs]);
  const span = Math.max(1, endMs - startMs);
  for (let i = 0; i <= count; i++) times.add(startMs + (span * i) / count);
  for (const step of steps) {
    if (step.t >= startMs && step.t <= endMs) times.add(step.t);
  }
  const sortedSteps = [...steps].sort((a, b) => a.t - b.t);
  const at = (t: number): BalanceStep => {
    let held: Omit<BalanceStep, "t"> = {
      coreOnly: 0n,
      knotsOnly: 0n,
      both: 0n,
      coreTotal: 0n,
      knotsTotal: 0n,
    };
    for (const step of sortedSteps) {
      if (step.t > t) break;
      held = step;
    }
    return { t, ...held };
  };
  return [...times]
    .sort((a, b) => a - b)
    .map((t) => {
      const step = at(t);
      return {
        t,
        coreOnly: num(step.coreOnly),
        knotsOnly: num(step.knotsOnly),
        both: num(step.both),
        coreTotal: num(step.coreTotal),
        knotsTotal: num(step.knotsTotal),
      };
    });
}

export type BalanceEvent = {
  t: number;
  kind: "receive" | "spend";
  tip: "core" | "knots";
  /** Funding txid for a receive, spending txid for a spend. Null when the spend was not recorded. */
  txid: string | null;
  accountId: number;
  valueSats: bigint;
  walletLabel: string;
};

/** Coins that move in the same transaction share one chart point. */
export function collapseBalanceEvents(events: BalanceEvent[]): BalanceEvent[] {
  const grouped = new Map<string, BalanceEvent>();
  for (const event of events) {
    const key = [event.t, event.kind, event.tip, event.txid ?? "", event.accountId].join("|");
    const prev = grouped.get(key);
    if (!prev) grouped.set(key, { ...event });
    else prev.valueSats += event.valueSats;
  }
  return [...grouped.values()].sort(
    (a, b) => a.t - b.t || a.tip.localeCompare(b.tip) || a.kind.localeCompare(b.kind)
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatAxisTick(date: Date, windowId: WindowId, spanMs: number): string {
  const mon = MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  if (windowId === "24h" || spanMs <= 36 * 60 * 60 * 1000) {
    const hour = String(date.getUTCHours()).padStart(2, "0");
    const minute = String(date.getUTCMinutes()).padStart(2, "0");
    return `${hour}:${minute}`;
  }
  if (windowId === "1y" || windowId === "all" || spanMs > 120 * 24 * 60 * 60 * 1000) {
    return `${mon} ${year}`;
  }
  return `${mon} ${day}`;
}

/** A few date labels across the window. Duplicate labels are dropped. */
export function axisTicks(
  start: Date,
  end: Date,
  windowId: WindowId
): { t: number; label: string }[] {
  const startMs = start.getTime();
  const endMs = Math.max(startMs + 1, end.getTime());
  const span = endMs - startMs;
  const count = span < 36 * 60 * 60 * 1000 ? 4 : 5;
  const ticks: { t: number; label: string }[] = [];
  let prev = "";
  for (let i = 0; i < count; i++) {
    const t = startMs + (span * i) / (count - 1);
    const label = formatAxisTick(new Date(t), windowId, span);
    if (label === prev) continue;
    prev = label;
    ticks.push({ t, label });
  }
  return ticks;
}
