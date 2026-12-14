import { and, eq, inArray } from "drizzle-orm";
import type { ScoopDb } from "@/lib/db/client";

export async function organizerAccountExists(db: ScoopDb, id: number): Promise<boolean> {
  const { organizerAccounts } = await import("@/lib/db/schema");
  const [row] = await db
    .select({ id: organizerAccounts.id })
    .from(organizerAccounts)
    .where(eq(organizerAccounts.id, id))
    .limit(1);
  return Boolean(row);
}

/** Script that currently catalogs this outpoint for the wallet, when Scoop has seen it. */
export async function scriptIdForOutpoint(
  db: ScoopDb,
  accountId: number,
  txid: string,
  vout: number
): Promise<number | null> {
  const { organizerAccounts, scriptTipState, watchedScripts } = await import("@/lib/db/schema");
  const [account] = await db
    .select({ watchAccountId: organizerAccounts.watchAccountId })
    .from(organizerAccounts)
    .where(eq(organizerAccounts.id, accountId))
    .limit(1);
  if (!account?.watchAccountId) return null;
  const scripts = await db
    .select({ id: watchedScripts.id })
    .from(watchedScripts)
    .where(eq(watchedScripts.accountId, account.watchAccountId));
  if (!scripts.length) return null;
  const [tip] = await db
    .select({ scriptId: scriptTipState.scriptId })
    .from(scriptTipState)
    .where(
      and(
        inArray(
          scriptTipState.scriptId,
          scripts.map((script) => script.id)
        ),
        eq(scriptTipState.outpointTxid, txid),
        eq(scriptTipState.outpointVout, vout)
      )
    )
    .limit(1);
  return tip?.scriptId ?? null;
}
