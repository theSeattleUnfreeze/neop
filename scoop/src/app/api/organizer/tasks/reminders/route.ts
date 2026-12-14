import { NextResponse } from "next/server";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { serializeBigints } from "@/lib/catalog/balances";

export const runtime = "nodejs";

/** Open tasks that have a reminder date. The header classifies overdue and upcoming. */
export async function GET() {
  if (!process.env.SCOOP_DATABASE_URL) {
    return NextResponse.json({ error: "SCOOP_DATABASE_URL required" }, { status: 503 });
  }
  const { createDb } = await import("@/lib/db/client");
  const { organizerAccounts, organizerTasks } = await import("@/lib/db/schema");
  const db = createDb();
  const tasks = await db
    .select({
      id: organizerTasks.id,
      title: organizerTasks.title,
      dueAt: organizerTasks.dueAt,
      accountId: organizerTasks.accountId,
      metadata: organizerTasks.metadata,
      label: organizerAccounts.label,
    })
    .from(organizerTasks)
    .leftJoin(organizerAccounts, eq(organizerAccounts.id, organizerTasks.accountId))
    .where(and(eq(organizerTasks.status, "open"), isNotNull(organizerTasks.dueAt)))
    .orderBy(asc(organizerTasks.dueAt))
    .limit(200);
  return NextResponse.json({ tasks: serializeBigints(tasks) });
}
