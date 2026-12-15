import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  axisTicks,
  collapseBalanceEvents,
  defaultWindow,
  earliestInterval,
  sampleSteps,
  snapshotAt,
  stepsFromIntervals,
  windowBounds,
  type BalanceInterval,
} from "./balanceSeries.ts";

const YEAR = 365 * 24 * 60 * 60 * 1000;

function at(iso: string): Date {
  return new Date(iso);
}

function interval(partial: Partial<BalanceInterval> & Pick<BalanceInterval, "tip" | "receivedAt">): BalanceInterval {
  return {
    accountId: 1,
    key: "aa:0",
    valueSats: 1000n,
    spentAt: null,
    ...partial,
  };
}

describe("balance windows", () => {
  const now = at("2026-11-12T00:00:00Z");

  it("uses the full span when the earliest coin is inside a year", () => {
    const earliest = at("2026-08-01T00:00:00Z");
    assert.equal(defaultWindow(earliest, now), "all");
    const bounds = windowBounds("all", earliest, now);
    assert.equal(bounds.start.toISOString(), earliest.toISOString());
  });

  it("caps the default at one year when history is older", () => {
    const earliest = at("2020-01-01T00:00:00Z");
    assert.equal(defaultWindow(earliest, now), "1y");
    const bounds = windowBounds("1y", earliest, now);
    assert.equal(bounds.end.getTime() - bounds.start.getTime(), YEAR);
  });

  it("falls back to one year when nothing has confirmed", () => {
    assert.equal(defaultWindow(null, now), "1y");
  });
});

describe("balance snapshots", () => {
  const received = at("2026-01-01T00:00:00Z");
  const later = at("2026-06-01T00:00:00Z");

  it("counts a coin on both tips in each total and once as both", () => {
    const intervals = [
      interval({ tip: "core", receivedAt: received, valueSats: 5000n }),
      interval({ tip: "knots", receivedAt: received, valueSats: 5000n }),
    ];
    const snap = snapshotAt(intervals, later.getTime());
    assert.equal(snap.coreTotal, 5000n);
    assert.equal(snap.knotsTotal, 5000n);
    assert.equal(snap.both, 5000n);
    assert.equal(snap.coreOnly, 0n);
    assert.equal(snap.knotsOnly, 0n);
  });

  it("splits flavors and drops a coin after it is spent on that tip", () => {
    const intervals = [
      interval({
        tip: "core",
        key: "core-only:0",
        receivedAt: received,
        valueSats: 100n,
      }),
      interval({
        tip: "knots",
        key: "knots-only:0",
        receivedAt: received,
        spentAt: later,
        valueSats: 40n,
      }),
      interval({
        tip: "core",
        key: "both:0",
        receivedAt: received,
        valueSats: 7n,
      }),
      interval({
        tip: "knots",
        key: "both:0",
        receivedAt: received,
        spentAt: later,
        valueSats: 7n,
      }),
    ];
    const before = snapshotAt(intervals, received.getTime());
    assert.equal(before.coreOnly, 100n);
    assert.equal(before.knotsOnly, 40n);
    assert.equal(before.both, 7n);
    assert.equal(before.coreTotal, 107n);
    assert.equal(before.knotsTotal, 47n);

    const after = snapshotAt(intervals, later.getTime());
    assert.equal(after.knotsOnly, 0n);
    assert.equal(after.both, 0n);
    assert.equal(after.coreOnly, 107n);
    assert.equal(after.knotsTotal, 0n);
    assert.equal(after.coreTotal, 107n);
  });

  it("holds the latest step across a sample window", () => {
    const intervals = [
      interval({ tip: "core", receivedAt: received, valueSats: 10n, key: "a:0" }),
    ];
    const steps = stepsFromIntervals(intervals);
    assert.equal(earliestInterval(intervals)?.toISOString(), received.toISOString());
    const samples = sampleSteps(steps, at("2025-12-01T00:00:00Z"), later);
    const first = samples[0];
    const last = samples[samples.length - 1];
    assert.equal(first.coreTotal, 0);
    assert.equal(last.coreTotal, 10);
    const atReceive = samples.find((s) => s.t === received.getTime());
    assert.equal(atReceive?.coreTotal, 10);
  });
});

describe("chart events and dates", () => {
  it("adds coins that move in one transaction", () => {
    const t = at("2026-11-26T21:19:41Z").getTime();
    const collapsed = collapseBalanceEvents([
      {
        t,
        kind: "spend",
        tip: "knots",
        txid: "aa".repeat(32),
        accountId: 1,
        valueSats: 40n,
        walletLabel: "Home",
      },
      {
        t,
        kind: "spend",
        tip: "knots",
        txid: "aa".repeat(32),
        accountId: 1,
        valueSats: 60n,
        walletLabel: "Home",
      },
    ]);
    assert.equal(collapsed.length, 1);
    assert.equal(collapsed[0].valueSats, 100n);
  });

  it("labels the axis with dates", () => {
    const start = at("2026-11-01T00:00:00Z");
    const end = at("2026-11-30T00:00:00Z");
    const ticks = axisTicks(start, end, "30d");
    assert.ok(ticks.length >= 2);
    assert.match(ticks[0].label, /Nov/);
    assert.notEqual(ticks[0].label, ticks[ticks.length - 1].label);
  });
});
