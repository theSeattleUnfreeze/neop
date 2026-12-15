import { inArray } from "drizzle-orm";
import {
  collapseBalanceEvents,
  earliestInterval,
  stepsFromIntervals,
  type BalanceEvent,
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
  events: Array<{
    t: string;
    kind: "receive" | "spend";
    tip: "core" | "knots";
    txid: string | null;
    accountId: number;
    valueSats: string;
    walletLabel: string;
  }>;
};

function serializeEvent(event: BalanceEvent) {
  return {
    t: new Date(event.t).toISOString(),
    kind: event.kind,
    tip: event.tip,
    txid: event.txid,
    accountId: event.accountId,
    valueSats: event.valueSats.toString(),
    walletLabel: event.walletLabel,
  };
}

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
 * Coin intervals for the balance charts.
 * Electrum rows come from stored tip state, including after a tip stops answering.
 * Manual wallets are a flat estimate from the day they were added.
 * coreKnown and knotsKnown report the last live sync. They do not erase history.
 */
export async function loadBalanceHistory(
  db: ScoopDb,
  accountId: number | null
): Promise<BalanceHistory> {
  const { organizerAccounts, scriptTipState, spendEvents, watchedScripts } = await import(
    "@/lib/db/schema"
  );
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
  const spendRows = scriptIds.length
    ? await db
        .select({
          scriptId: spendEvents.scriptId,
          tip: spendEvents.tip,
          txid: spendEvents.txid,
          prevTxid: spendEvents.prevTxid,
          prevVout: spendEvents.prevVout,
        })
        .from(spendEvents)
        .where(inArray(spendEvents.scriptId, scriptIds))
    : [];
  const spendTxByPrev = new Map<string, string>();
  for (const row of spendRows) {
    spendTxByPrev.set(
      `${row.scriptId}:${row.tip}:${row.prevTxid.toLowerCase()}:${row.prevVout}`,
      row.txid.toLowerCase()
    );
  }
  const labelByAccount = new Map(scoped.map((account) => [account.id, account.label || "Wallet"]));

  const intervals: BalanceInterval[] = [];
  const rawEvents: BalanceEvent[] = [];
  for (const row of tipRows) {
    if (row.valueSats == null) continue;
    if (row.status === "absent") continue;
    const script = scripts.find((s) => s.id === row.scriptId);
    if (!script) continue;
    const owner = organizerByWatch.get(script.accountId);
    if (owner == null) continue;
    const receivedAt =
      row.receivedAt ?? (row.status === "unspent" ? row.confirmedAt : null);
    if (!receivedAt) continue;
    const spentAt = row.status === "spent" ? row.confirmedAt : null;
    if (row.status === "spent" && !spentAt) continue;
    const outpointTxid = row.outpointTxid.toLowerCase();
    intervals.push({
      accountId: owner,
      key: `${outpointTxid}:${row.outpointVout}`,
      tip: row.tip,
      valueSats: row.valueSats,
      receivedAt,
      spentAt,
    });
    const walletLabel = labelByAccount.get(owner) ?? "Wallet";
    rawEvents.push({
      t: receivedAt.getTime(),
      kind: "receive",
      tip: row.tip,
      txid: outpointTxid,
      accountId: owner,
      valueSats: row.valueSats,
      walletLabel,
    });
    if (spentAt) {
      rawEvents.push({
        t: spentAt.getTime(),
        kind: "spend",
        tip: row.tip,
        txid:
          spendTxByPrev.get(
            `${row.scriptId}:${row.tip}:${outpointTxid}:${row.outpointVout}`
          ) ?? null,
        accountId: owner,
        valueSats: row.valueSats,
        walletLabel,
      });
    }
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
    events: collapseBalanceEvents(rawEvents).map(serializeEvent),
  };
}
