import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calendarDay,
  dateInputToDueAt,
  dueAtToDateInput,
  dueBucket,
  parseTaskAttachment,
  taskTargetHref,
} from "./taskReminders.ts";

const TX =
  "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

describe("dueBucket", () => {
  const today = new Date(2026, 10, 12, 21, 0, 0);

  it("treats the local calendar day as still upcoming", () => {
    const due = new Date(2026, 10, 12, 8, 0, 0);
    assert.equal(dueBucket(due, today), "upcoming");
    assert.equal(calendarDay(due), calendarDay(today));
  });

  it("marks the previous local day overdue", () => {
    assert.equal(dueBucket(new Date(2026, 10, 11, 23, 0, 0), today), "overdue");
  });

  it("keeps the next seven days upcoming and the eighth later", () => {
    assert.equal(dueBucket(new Date(2026, 10, 19, 12, 0, 0), today), "upcoming");
    assert.equal(dueBucket(new Date(2026, 10, 20, 0, 30, 0), today), "later");
  });

  it("leaves a missing date out of the inbox", () => {
    assert.equal(dueBucket(null, today), "undated");
  });
});

describe("dateInputToDueAt", () => {
  it("stores the picked calendar date at UTC noon", () => {
    const due = dateInputToDueAt("2026-11-12");
    assert.ok(due);
    assert.equal(due.toISOString(), "2026-11-12T12:00:00.000Z");
    assert.equal(dueAtToDateInput(due), "2026-11-12");
  });

  it("rejects a day that does not exist", () => {
    assert.equal(dateInputToDueAt("2026-02-31"), null);
    assert.equal(dateInputToDueAt("11/12/2026"), null);
  });
});

describe("parseTaskAttachment", () => {
  it("allows a dated reminder with no wallet", () => {
    assert.deepEqual(parseTaskAttachment({}), { ok: true, accountId: null, outpoint: null });
  });

  it("requires a wallet when a coin is attached", () => {
    const missing = parseTaskAttachment({ outpoint: `${TX}:1` });
    assert.equal(missing.ok, false);
    const attached = parseTaskAttachment({ accountId: 4, outpoint: `${TX}:1` });
    assert.deepEqual(attached, {
      ok: true,
      accountId: 4,
      outpoint: { txid: TX, vout: 1 },
    });
  });

  it("rejects a coin id that is not an outpoint", () => {
    assert.equal(parseTaskAttachment({ accountId: 4, outpoint: "not-a-coin" }).ok, false);
  });
});

describe("taskTargetHref", () => {
  it("links a coin task to that outpoint and a wallet task to the wallet", () => {
    assert.equal(
      taskTargetHref({ accountId: 3, metadata: { txid: TX, vout: "2" } }),
      `/wallets/3?outpoint=${TX}%3A2`
    );
    assert.equal(taskTargetHref({ accountId: 3, metadata: null }), "/wallets/3");
    assert.equal(taskTargetHref({ accountId: null }), null);
  });
});
