import { inArray } from "drizzle-orm";
import {
  earliestInterval,
  stepsFromIntervals,
  type BalanceInterval,
  type BalanceStep,
} from "@/lib/catalog/balanceSeries";
import type { ScoopDb } from "@/lib/db/client";
import { loadTipKnowledge } from "@/lib/organizer/tipHealth";

export type BalanceHistory = {
  earliestAt: string | null;
  coreKnown: boolean;
  knotsKnown: boolean;
  estimate: boolean;
  steps: Array<{
    t: string;
    coreOnly: string;
    knotsOnly: string;
    both: string;
    coreTotal: string;
    knotsTotal: string;
  }>;
};

function serializeStep(step: BalanceStep) {
  return {
    t: new Date(step.t).toISOString(),
    coreOnly: step.coreOnly.toString(),
    knotsOnly: step.knotsOnly.toString(),
    both: step.both.toString(),
    coreTotal: step.coreTotal.toString(),
    knotsTotal: step.knotsTotal.toString(),
  };
}

/**
 * Coin intervals for the stacked balance charts.
 * Electrum rows come from tip state. Manual wallets are a flat estimate from the day they were added.
 * A tip that did not answer is left out, so the chart does not draw a fake zero.
 */
export async function loadBalanceHistory(
  db: ScoopDb,
  accountId: number | null
): Promise<BalanceHistory> {
  const { organizerAccounts, scriptTipState, watchedScripts } = await import("@/lib/db/schema");
  const accounts = await db.select().from(organizerAccounts);
  const scoped = accountId == null ? accounts : accounts.filter((a) => a.id === accountId);
  const tips = await loadTipKnowledge(db);
  const electrum = scoped.filter((a) => a.source === "electrum" && a.watchAccountId);
  const coreKnown = tips.core || electrum.length === 0;
  const knotsKnown = tips.knots || electrum.length === 0;

  const watchIds = electrum
    .map((a) => a.watchAccountId)
    .filter((id): id is number => id != null);
  const scripts = watchIds.length
    ? await db.select().from(watchedScripts).where(inArray(watchedScripts.accountId, watchIds))
    : [];
  const organizerByWatch = new Map(
    electrum
      .filter((a) => a.watchAccountId != null)
      .map((a) => [a.watchAccountId as number, a.id])
  );
  const scriptIds = scripts.map((s) => s.id);
  const tipRows = scriptIds.length
    ? await db.select().from(scriptTipState).where(inArray(scriptTipState.scriptId, scriptIds))
    : [];

  const intervals: BalanceInterval[] = [];
  for (const row of tipRows) {
    if (row.valueSats == null) continue;
    if (row.status === "absent") continue;
    if (row.tip === "core" && !coreKnown) continue;
    if (row.tip === "knots" && !knotsKnown) continue;
    const script = scripts.find((s) => s.id === row.scriptId);
    if (!script) continue;
    const owner = organizerByWatch.get(script.accountId);
    if (owner == null) continue;
    const receivedAt =
      row.receivedAt ?? (row.status === "unspent" ? row.confirmedAt : null);
    if (!receivedAt) continue;
    const spentAt = row.status === "spent" ? row.confirmedAt : null;
    if (row.status === "spent" && !spentAt) continue;
    intervals.push({
      accountId: owner,
      key: `${row.outpointTxid.toLowerCase()}:${row.outpointVout}`,
      tip: row.tip,
      valueSats: row.valueSats,
      receivedAt,
      spentAt,
    });
  }

  for (const account of scoped) {
    if (account.source === "electrum" && account.watchAccountId) continue;
    const opened = account.createdAt ?? new Date();
    if (account.manualCoreSats != null) {
      intervals.push({
        accountId: account.id,
        key: `manual:${account.id}:core`,
        tip: "core",
        valueSats: account.manualCoreSats,
        receivedAt: opened,
        spentAt: null,
      });
    }
    if (account.manualKnotsSats != null) {
      intervals.push({
        accountId: account.id,
        key: `manual:${account.id}:knots`,
        tip: "knots",
        valueSats: account.manualKnotsSats,
        receivedAt: opened,
        spentAt: null,
      });
    }
  }

  const earliest = earliestInterval(intervals);
  const manualOnly = scoped.length > 0 && electrum.length === 0;
  return {
    earliestAt: earliest ? earliest.toISOString() : null,
    coreKnown,
    knotsKnown,
    estimate: manualOnly,
    steps: stepsFromIntervals(intervals).map(serializeStep),
  };
}
