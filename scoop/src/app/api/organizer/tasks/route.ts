import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { serializeBigints } from "@/lib/catalog/balances";
import { dateInputToDueAt, parseTaskAttachment } from "@/lib/organizer/taskReminders";
import { organizerAccountExists, scriptIdForOutpoint } from "@/lib/organizer/taskWrite";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!process.env.SCOOP_DATABASE_URL) {
    return NextResponse.json(
      { error: "SCOOP_DATABASE_URL required" },
      { status: 503 }
    );
  }
  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "open";
  const accountId = url.searchParams.get("accountId");

  const { createDb } = await import("@/lib/db/client");
  const { organizerTasks } = await import("@/lib/db/schema");
  const db = createDb();

  const conditions = [];
  if (status !== "all") {
    conditions.push(eq(organizerTasks.status, status as "open" | "done" | "dismissed"));
  }
  if (accountId) {
    const aid = Number(accountId);
    if (!Number.isFinite(aid)) {
      return NextResponse.json({ error: "invalid accountId" }, { status: 400 });
    }
    conditions.push(eq(organizerTasks.accountId, aid));
  }

  const tasks = await db
    .select()
    .from(organizerTasks)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(organizerTasks.createdAt))
    .limit(200);

  return NextResponse.json({ tasks: serializeBigints(tasks) });
}

export async function POST(req: Request) {
  if (!process.env.SCOOP_DATABASE_URL) {
    return NextResponse.json(
      { error: "SCOOP_DATABASE_URL required" },
      { status: 503 }
    );
  }
  const body = (await req.json()) as {
    title?: string;
    body?: string;
    accountId?: number | null;
    dueAt?: string | null;
    outpoint?: string | null;
  };
  if (!body.title?.trim()) {
    return NextResponse.json({ error: "title required" }, { status: 400 });
  }
  const dueAt = body.dueAt ? dateInputToDueAt(body.dueAt) : null;
  if (!dueAt) {
    return NextResponse.json({ error: "due date required (YYYY-MM-DD)" }, { status: 400 });
  }
  const attachment = parseTaskAttachment({
    accountId: body.accountId,
    outpoint: body.outpoint,
  });
  if (!attachment.ok) {
    return NextResponse.json({ error: attachment.error }, { status: 400 });
  }
  const { createDb } = await import("@/lib/db/client");
  const { organizerTasks } = await import("@/lib/db/schema");
  const db = createDb();
  if (attachment.accountId && !(await organizerAccountExists(db, attachment.accountId))) {
    return NextResponse.json({ error: "wallet not found" }, { status: 400 });
  }
  const outpoint = attachment.outpoint;
  const [task] = await db
    .insert(organizerTasks)
    .values({
      title: body.title.trim(),
      body: body.body ?? "",
      accountId: attachment.accountId,
      kind: "manual",
      status: "open",
      dueAt,
      metadata: outpoint ? { txid: outpoint.txid, vout: String(outpoint.vout) } : null,
      scriptId:
        outpoint && attachment.accountId
          ? await scriptIdForOutpoint(db, attachment.accountId, outpoint.txid, outpoint.vout)
          : null,
    })
    .returning();
  return NextResponse.json({ task: serializeBigints(task) }, { status: 201 });
}
