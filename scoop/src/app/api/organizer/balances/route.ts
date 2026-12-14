import { NextResponse } from "next/server";
import { loadBalanceHistory } from "@/lib/organizer/balanceHistory";

export const runtime = "nodejs";

/** Stacked balance steps for the wallet index, or one wallet when accountId is set. */
export async function GET(req: Request) {
  if (!process.env.SCOOP_DATABASE_URL) {
    return NextResponse.json(
      { error: "SCOOP_DATABASE_URL required for balance history" },
      { status: 503 }
    );
  }
  const accountRaw = new URL(req.url).searchParams.get("accountId");
  let accountId: number | null = null;
  if (accountRaw != null && accountRaw !== "") {
    accountId = Number(accountRaw);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return NextResponse.json({ error: "invalid account id" }, { status: 400 });
    }
  }
  const { createDb } = await import("@/lib/db/client");
  const history = await loadBalanceHistory(createDb(), accountId);
  return NextResponse.json(history);
}
