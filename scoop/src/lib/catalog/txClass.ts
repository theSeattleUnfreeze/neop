import { addressesEqual } from "@/lib/fork/discoverSpends";

/** How a spend relates to the other chain. */
export type SpendClass = "replayed" | "split" | "neither";

export type CoinFate = {
  /** Transaction that spent the coin on the tip being inspected. */
  spendTxid: string;
  /** The same outpoint exists on the other tip (unspent or spent). */
  otherPresent: boolean;
  /** Spend on the other tip, or null while that tip still holds the coin. */
  otherSpendTxid: string | null;
};

/**
 * Replayed: the same transaction spent the coin on both chains.
 * Split: the other chain spent it differently, or still holds it.
 * Neither: the coin was only on this chain.
 * A replayed input wins over a split input in the same transaction.
 */
export function classifySpend(coins: CoinFate[]): SpendClass {
  let replayed = false;
  let split = false;
  for (const coin of coins) {
    if (!coin.otherPresent) continue;
    const spend = coin.spendTxid.toLowerCase();
    const other = coin.otherSpendTxid?.toLowerCase() ?? null;
    if (other === spend) replayed = true;
    else split = true;
  }
  if (replayed) return "replayed";
  if (split) return "split";
  return "neither";
}

export function spendClassLabel(kind: SpendClass): string {
  if (kind === "replayed") return "Replayed";
  if (kind === "split") return "Split";
  return "Neither";
}

export function spendClassDetail(kind: SpendClass): string {
  if (kind === "replayed") {
    return "The same transaction spent this coin on Core and Knots.";
  }
  if (kind === "split") {
    return "Core and Knots do not share this spend. The other chain used a different transaction, or it still holds the coin.";
  }
  return "This coin was only on one chain.";
}

/** Watched inputs minus this transaction's outputs. Null when an input value or the outputs are missing. */
export function netFee(inputs: Array<bigint | null>, outputs: bigint[]): bigint | null {
  if (!outputs.length) return null;
  if (inputs.some((value) => value == null)) return null;
  const inSum = inputs.reduce<bigint>((sum, value) => sum + (value ?? 0n), 0n);
  const outSum = outputs.reduce<bigint>((sum, value) => sum + value, 0n);
  const fee = inSum - outSum;
  if (fee < 0n) return null;
  return fee;
}

export type TxOutput = {
  vout: number;
  valueSats: bigint;
  address: string | null;
  scriptLabel: string;
};

export type OutputRoles = {
  recipients: TxOutput[];
  change: TxOutput[];
  garnish: TxOutput[];
};

function isOwn(address: string | null, own: ReadonlySet<string>): boolean {
  if (!address) return false;
  for (const candidate of own) {
    if (addressesEqual(address, candidate)) return true;
  }
  return false;
}

/** Change stays in a watched address. OP_RETURN is garnish. Everything else is a recipient. */
export function partitionOutputs(outputs: TxOutput[], ownAddresses: ReadonlySet<string>): OutputRoles {
  const recipients: TxOutput[] = [];
  const change: TxOutput[] = [];
  const garnish: TxOutput[] = [];
  for (const output of [...outputs].sort((a, b) => a.vout - b.vout)) {
    if (output.scriptLabel === "op_return") garnish.push(output);
    else if (isOwn(output.address, ownAddresses)) change.push(output);
    else recipients.push(output);
  }
  return { recipients, change, garnish };
}
