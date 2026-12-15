import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifySpend,
  netFee,
  partitionOutputs,
  type TxOutput,
} from "./txClass.ts";

const tx = "ab".repeat(32);
const other = "cd".repeat(32);

describe("classifySpend", () => {
  it("calls the same spend on both chains a replay", () => {
    assert.equal(
      classifySpend([{ spendTxid: tx, otherPresent: true, otherSpendTxid: tx.toUpperCase() }]),
      "replayed"
    );
  });

  it("calls a different other-chain spend, or a coin the other chain still holds, a split", () => {
    assert.equal(
      classifySpend([{ spendTxid: tx, otherPresent: true, otherSpendTxid: other }]),
      "split"
    );
    assert.equal(
      classifySpend([{ spendTxid: tx, otherPresent: true, otherSpendTxid: null }]),
      "split"
    );
  });

  it("calls a coin that never existed on the other chain neither", () => {
    assert.equal(
      classifySpend([{ spendTxid: tx, otherPresent: false, otherSpendTxid: null }]),
      "neither"
    );
  });

  it("lets one replayed input decide the transaction", () => {
    assert.equal(
      classifySpend([
        { spendTxid: tx, otherPresent: false, otherSpendTxid: null },
        { spendTxid: tx, otherPresent: true, otherSpendTxid: tx },
      ]),
      "replayed"
    );
  });
});

describe("netFee", () => {
  it("subtracts outputs from watched inputs", () => {
    assert.equal(netFee([10_000n, 5_000n], [14_000n]), 1_000n);
  });

  it("stays unknown when an input value or the outputs are missing, or the inputs are short", () => {
    assert.equal(netFee([10_000n, null], [1_000n]), null);
    assert.equal(netFee([10_000n], []), null);
    assert.equal(netFee([1_000n], [5_000n]), null);
  });
});

describe("partitionOutputs", () => {
  const outputs: TxOutput[] = [
    { vout: 2, valueSats: 0n, address: null, scriptLabel: "op_return" },
    { vout: 0, valueSats: 50n, address: "bc1qchange", scriptLabel: "p2wpkh" },
    { vout: 1, valueSats: 40n, address: "bc1qdest", scriptLabel: "p2wpkh" },
  ];

  it("keeps change, garnish, and the external recipient apart", () => {
    const roles = partitionOutputs(outputs, new Set(["bc1qchange"]));
    assert.deepEqual(roles.recipients.map((row) => row.vout), [1]);
    assert.deepEqual(roles.change.map((row) => row.vout), [0]);
    assert.deepEqual(roles.garnish.map((row) => row.vout), [2]);
  });
});
