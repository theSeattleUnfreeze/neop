import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { serializeBigints } from "@/lib/catalog/balances";
import { dateInputToDueAt, parseTaskAttachment } from "@/lib/organizer/taskReminders";
import { organizerAccountExists, scriptIdForOutpoint } from "@/lib/organizer/taskWrite";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  if (!process.env.SCOOP_DATABASE_URL) {
    return NextResponse.json(
      { error: "SCOOP_DATABASE_URL required" },
      { status: 503 }
    );
  }
  const id = Number((await ctx.params).id);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }
  const body = (await req.json()) as {
    status?: "open" | "done" | "dismissed";
    title?: string;
    body?: string;
    dueAt?: string | null;
    accountId?: number | null;
    outpoint?: string | null;
  };

  const { createDb } = await import("@/lib/db/client");
  const { organizerTasks } = await import("@/lib/db/schema");
  const db = createDb();
  const [existing] = await db
    .select()
    .from(organizerTasks)
    .where(eq(organizerTasks.id, id))
    .limit(1);
  if (!existing) return NextResponse.json({ error: "not found" }, { status: 404 });

  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) patch.title = body.title;
  if (body.body !== undefined) patch.body = body.body;
  if (body.dueAt !== undefined) {
    if (!body.dueAt) {
      patch.dueAt = null;
    } else {
      const dueAt = /^\d{4}-\d{2}-\d{2}$/.test(body.dueAt)
        ? dateInputToDueAt(body.dueAt)
        : new Date(body.dueAt);
      if (!dueAt || Number.isNaN(dueAt.getTime())) {
        return NextResponse.json({ error: "invalid due date" }, { status: 400 });
      }
      patch.dueAt = dueAt;
    }
  }
  if (body.accountId !== undefined) {
    if (body.accountId === null) {
      patch.accountId = null;
    } else if (!Number.isInteger(body.accountId) || body.accountId <= 0) {
      return NextResponse.json({ error: "invalid wallet" }, { status: 400 });
    } else if (!(await organizerAccountExists(db, body.accountId))) {
      return NextResponse.json({ error: "wallet not found" }, { status: 400 });
    } else {
      patch.accountId = body.accountId;
    }
  }
  if (body.outpoint !== undefined) {
    const accountId = (
      patch.accountId !== undefined ? patch.accountId : existing.accountId
    ) as number | null;
    const meta =
      existing.metadata && typeof existing.metadata === "object" && !Array.isArray(existing.metadata)
        ? { ...(existing.metadata as Record<string, unknown>) }
        : {};
    if (body.outpoint === null || body.outpoint === "") {
      delete meta.txid;
      delete meta.vout;
      patch.metadata = Object.keys(meta).length ? meta : null;
      patch.scriptId = null;
    } else {
      const attachment = parseTaskAttachment({ accountId, outpoint: body.outpoint });
      if (!attachment.ok || !attachment.outpoint || !attachment.accountId) {
        return NextResponse.json(
          { error: attachment.ok ? "a coin reminder needs a wallet" : attachment.error },
          { status: 400 }
        );
      }
      patch.metadata = {
        ...meta,
        txid: attachment.outpoint.txid,
        vout: String(attachment.outpoint.vout),
      };
      patch.scriptId = await scriptIdForOutpoint(
        db,
        attachment.accountId,
        attachment.outpoint.txid,
        attachment.outpoint.vout
      );
    }
  }
  if (body.status !== undefined) {
    patch.status = body.status;
    patch.completedAt =
      body.status === "done" || body.status === "dismissed" ? new Date() : null;
  }

  const [task] = await db
    .update(organizerTasks)
    .set(patch)
    .where(eq(organizerTasks.id, id))
    .returning();
  if (!task) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ task: serializeBigints(task) });
}
