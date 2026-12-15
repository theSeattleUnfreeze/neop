import { inArray, sql } from "drizzle-orm";
import {
  classifySpend,
  netFee,
  partitionOutputs,
  spendClassDetail,
  spendClassLabel,
  type SpendClass,
  type TxOutput,
} from "@/lib/catalog/txClass";
import type { ScoopDb } from "@/lib/db/client";
import {
  organizerAccounts,
  scriptTipState,
  spendEvents,
  spendOutputs,
  watchedScripts,
} from "@/lib/db/schema";

export type TxDetail = {
  txid: string;
  wallets: { id: number; label: string }[];
  focusTip: "core" | "knots" | null;
  tips: TxTipView[];
};

export type TxTipView = {
  tip: "core" | "knots";
  direction: "sent" | "received" | "both";
  amountSats: string;
  feeSats: string | null;
  classification: SpendClass | null;
  classificationLabel: string | null;
  classificationDetail: string | null;
  inputs: {
    prevTxid: string;
    prevVout: number;
    valueSats: string | null;
    address: string | null;
  }[];
  recipients: TxParty[];
  change: TxParty[];
  garnish: TxParty[];
};

export type TxParty = {
  vout: number;
  valueSats: string;
  address: string | null;
  scriptLabel: string;
};

function party(output: TxOutput): TxParty {
  return {
    vout: output.vout,
    valueSats: output.valueSats.toString(),
    address: output.address,
    scriptLabel: output.scriptLabel,
  };
}

export function parseTxid(raw: string): string | null {
  const txid = raw.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(txid) ? txid : null;
}

/**
 * One transaction as Scoop recorded it: wallet, amount, fee, recipients,
 * and whether a spend was replayed, a split, or neither.
 */
export async function loadTxDetail(
  db: ScoopDb,
  txid: string,
  focusTip: "core" | "knots" | null
): Promise<TxDetail | null> {
  const spends = await db
    .select()
    .from(spendEvents)
    .where(sql`lower(${spendEvents.txid}) = ${txid}`);
  const receives = await db
    .select()
    .from(scriptTipState)
    .where(sql`lower(${scriptTipState.outpointTxid}) = ${txid}`);
  const liveReceives = receives.filter((row) => row.status !== "absent" && row.valueSats != null);
  if (!spends.length && !liveReceives.length) return null;

  const scriptIds = [
    ...new Set([...spends.map((row) => row.scriptId), ...liveReceives.map((row) => row.scriptId)]),
  ];
  const scripts = scriptIds.length
    ? await db.select().from(watchedScripts).where(inArray(watchedScripts.id, scriptIds))
    : [];
  const scriptById = new Map(scripts.map((script) => [script.id, script]));
  const watchIds = [...new Set(scripts.map((script) => script.accountId))];
  const accounts = watchIds.length
    ? await db
        .select()
        .from(organizerAccounts)
        .where(inArray(organizerAccounts.watchAccountId, watchIds))
    : [];
  const accountByWatch = new Map(
    accounts
      .filter((account) => account.watchAccountId != null)
      .map((account) => [account.watchAccountId as number, account])
  );
  const wallets = [...accountByWatch.values()].map((account) => ({
    id: account.id,
    label: account.label || "Wallet",
  }));
  const ownAddresses = new Set(
    scripts.flatMap((script) => (script.address ? [script.address] : []))
  );

  const relatedSpends = scriptIds.length
    ? await db.select().from(spendEvents).where(inArray(spendEvents.scriptId, scriptIds))
    : [];
  const relatedTips = scriptIds.length
    ? await db.select().from(scriptTipState).where(inArray(scriptTipState.scriptId, scriptIds))
    : [];
  const spendByPrev = new Map<string, (typeof relatedSpends)[number]>();
  for (const row of relatedSpends) {
    spendByPrev.set(
      `${row.scriptId}:${row.tip}:${row.prevTxid.toLowerCase()}:${row.prevVout}`,
      row
    );
  }
  const tipByOutpoint = new Map<string, (typeof relatedTips)[number]>();
  for (const row of relatedTips) {
    if (row.status === "absent") continue;
    tipByOutpoint.set(
      `${row.scriptId}:${row.tip}:${row.outpointTxid.toLowerCase()}:${row.outpointVout}`,
      row
    );
  }

  const eventIds = spends.map((row) => row.id);
  const outputRows = eventIds.length
    ? await db.select().from(spendOutputs).where(inArray(spendOutputs.spendEventId, eventIds))
    : [];
  const outputsByEvent = new Map<number, TxOutput[]>();
  for (const row of outputRows) {
    const list = outputsByEvent.get(row.spendEventId) ?? [];
    list.push({
      vout: row.vout,
      valueSats: row.valueSats,
      address: row.address,
      scriptLabel: row.scriptLabel,
    });
    outputsByEvent.set(row.spendEventId, list);
  }

  const tips: TxTipView[] = [];
  for (const tip of ["core", "knots"] as const) {
    const tipSpends = spends.filter((row) => row.tip === tip);
    const tipReceives = liveReceives.filter((row) => row.tip === tip);
    if (!tipSpends.length && !tipReceives.length) continue;

    const spentSats = tipSpends.reduce<bigint>(
      (sum, row) => sum + (row.valueSats ?? 0n),
      0n
    );
    const receivedSats = tipReceives.reduce<bigint>(
      (sum, row) => sum + (row.valueSats ?? 0n),
      0n
    );
    const sent = spentSats > receivedSats;
    const amount = sent ? spentSats - receivedSats : receivedSats - spentSats;

    const outputSet = new Map<number, TxOutput>();
    for (const spend of tipSpends) {
      for (const output of outputsByEvent.get(spend.id) ?? []) {
        outputSet.set(output.vout, output);
      }
    }
    const outputs = [...outputSet.values()];
    const roles = partitionOutputs(outputs, ownAddresses);
    const fee = tipSpends.length
      ? netFee(
          tipSpends.map((row) => row.valueSats),
          outputs.map((output) => output.valueSats)
        )
      : null;

    const fates = tipSpends.map((spend) => {
      const otherTip = tip === "core" ? "knots" : "core";
      const prev = `${spend.scriptId}:${otherTip}:${spend.prevTxid.toLowerCase()}:${spend.prevVout}`;
      const otherSpend = spendByPrev.get(prev);
      const otherState = tipByOutpoint.get(prev);
      return {
        spendTxid: spend.txid,
        otherPresent: otherSpend != null || otherState != null,
        otherSpendTxid: otherSpend?.txid ?? null,
      };
    });
    const classification = tipSpends.length ? classifySpend(fates) : null;

    tips.push({
      tip,
      direction: tipSpends.length && tipReceives.length ? "both" : sent ? "sent" : "received",
      amountSats: amount.toString(),
      feeSats: fee == null ? null : fee.toString(),
      classification,
      classificationLabel: classification ? spendClassLabel(classification) : null,
      classificationDetail: classification ? spendClassDetail(classification) : null,
      inputs: tipSpends.map((spend) => ({
        prevTxid: spend.prevTxid.toLowerCase(),
        prevVout: spend.prevVout,
        valueSats: spend.valueSats == null ? null : spend.valueSats.toString(),
        address: scriptById.get(spend.scriptId)?.address ?? null,
      })),
      recipients: roles.recipients.map(party),
      change: roles.change.map(party),
      garnish: roles.garnish.map(party),
    });
  }

  const ordered =
    focusTip == null
      ? tips
      : [...tips.filter((tip) => tip.tip === focusTip), ...tips.filter((tip) => tip.tip !== focusTip)];

  return { txid, wallets, focusTip, tips: ordered };
}
