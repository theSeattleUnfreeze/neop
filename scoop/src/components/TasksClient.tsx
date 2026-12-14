"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  dateInputToDueAt,
  dueAtToDateInput,
  dueBucket,
  dueLabel,
  localDateInput,
  notifyTasksChanged,
  parseTaskAttachment,
  taskTargetHref,
  type DueBucket,
} from "@/lib/organizer/taskReminders";

type Task = {
  id: number;
  title: string;
  body: string;
  kind: string;
  status: string;
  accountId?: number | null;
  metadata?: { txid?: string; vout?: number | string } | null;
  dueAt?: string | null;
  createdAt: string;
};

type Wallet = { id: number; label: string };
type Coin = { txid: string; vout: number; presence?: string };

const BUCKET_ORDER: Record<DueBucket, number> = {
  overdue: 0,
  upcoming: 1,
  later: 2,
  undated: 3,
};

function coinOption(coin: Coin): string {
  return `${coin.txid}:${coin.vout}`;
}

function coinLabel(coin: Coin): string {
  const presence = coin.presence ? coin.presence.replaceAll("_", " ") : "coin";
  return `${coin.txid.slice(0, 8)}…:${coin.vout} · ${presence}`;
}

export function TasksClient() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [coins, setCoins] = useState<Coin[]>([]);
  const [filter, setFilter] = useState<"open" | "done" | "dismissed" | "all">("open");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [due, setDue] = useState(localDateInput);
  const [accountId, setAccountId] = useState("");
  const [outpoint, setOutpoint] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [coinsNote, setCoinsNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/organizer/tasks?status=${filter}`);
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "failed to load tasks");
      return;
    }
    setTasks(json.tasks ?? []);
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const account = params.get("account");
    const coin = params.get("outpoint");
    const when = params.get("due");
    if (account && /^\d+$/.test(account)) setAccountId(account);
    if (coin) setOutpoint(coin.trim().toLowerCase());
    if (when && dateInputToDueAt(when)) setDue(when);
  }, []);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      const res = await fetch("/api/organizer/accounts");
      const json = await res.json();
      if (cancel || !res.ok) return;
      const rows = (json.accounts ?? []) as Wallet[];
      setWallets(rows.map((row) => ({ id: row.id, label: row.label })));
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!accountId) {
      setCoins([]);
      setCoinsNote(null);
      return;
    }
    let cancel = false;
    setCoinsNote("Loading coins…");
    void (async () => {
      const res = await fetch(`/api/organizer/accounts/${accountId}`);
      const json = await res.json();
      if (cancel) return;
      if (!res.ok) {
        setCoins([]);
        setCoinsNote("Could not load coins for this wallet.");
        return;
      }
      const rows = (json.rows ?? []) as Coin[];
      const seen = new Set<string>();
      const next: Coin[] = [];
      for (const row of rows) {
        if (typeof row.txid !== "string" || !Number.isInteger(row.vout)) continue;
        const coin = { txid: row.txid.toLowerCase(), vout: row.vout, presence: row.presence };
        const key = coinOption(coin);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(coin);
      }
      next.sort((a, b) => coinOption(a).localeCompare(coinOption(b)));
      setCoins(next);
      setCoinsNote(next.length ? null : "No catalogued coins in this wallet yet.");
    })();
    return () => {
      cancel = true;
    };
  }, [accountId]);

  const walletName = useMemo(() => {
    const names = new Map<number, string>();
    for (const wallet of wallets) names.set(wallet.id, wallet.label || `Wallet ${wallet.id}`);
    return names;
  }, [wallets]);

  const shown = useMemo(() => {
    const now = new Date();
    return [...tasks].sort((a, b) => {
      const aDue = a.dueAt ? new Date(a.dueAt) : null;
      const bDue = b.dueAt ? new Date(b.dueAt) : null;
      const byBucket =
        BUCKET_ORDER[dueBucket(aDue, now)] - BUCKET_ORDER[dueBucket(bDue, now)];
      if (byBucket !== 0) return byBucket;
      if (aDue && bDue) return aDue.getTime() - bDue.getTime();
      return 0;
    });
  }, [tasks]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const wallet = accountId ? Number(accountId) : null;
      const attachment = parseTaskAttachment({
        accountId: wallet,
        outpoint: outpoint || null,
      });
      if (!attachment.ok) throw new Error(attachment.error);
      const res = await fetch("/api/organizer/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          body,
          dueAt: due,
          accountId: attachment.accountId,
          outpoint: attachment.outpoint
            ? `${attachment.outpoint.txid}:${attachment.outpoint.vout}`
            : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "create failed");
      setTitle("");
      setBody("");
      setOutpoint("");
      await load();
      notifyTasksChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveDue = async (id: number, value: string) => {
    const res = await fetch(`/api/organizer/tasks/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dueAt: value || null }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json.error ?? "could not save the date");
      return;
    }
    await load();
    notifyTasksChanged();
  };

  const setStatus = async (id: number, status: "open" | "done" | "dismissed") => {
    await fetch(`/api/organizer/tasks/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
    notifyTasksChanged();
  };

  const extraCoin =
    outpoint && !coins.some((coin) => coinOption(coin) === outpoint) ? outpoint : "";

  return (
    <div className="scoop-stack">
      <section className="scoop-panel guide-card">
        <p className="scoop-kicker">Guide</p>
        <h2>Tasks</h2>
        <p className="muted">
          A task is a reminder with a date. Attach it to a wallet, or to one coin in that wallet.
          Overdue reminders and ones due in the next 7 days show in the header. Auto suggestions
          still appear for both-tip coins, spills, core-bound ceremonies, and replay receives.
          Dismissing a notification does not close its split task.
        </p>
        {error ? <p className="banner bad">{error}</p> : null}
        <div className="filter-row">
          {(["open", "done", "dismissed", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={`scoop-btn ghost${filter === f ? " is-active-filter" : ""}`}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
      </section>

      <section className="scoop-panel">
        <h3>Add a reminder</h3>
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>Date</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} required />
        </label>
        <label className="field">
          <span>Wallet</span>
          <select
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value);
              setOutpoint("");
            }}
          >
            <option value="">No wallet</option>
            {wallets.map((wallet) => (
              <option key={wallet.id} value={String(wallet.id)}>
                {wallet.label || `Wallet ${wallet.id}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Coin</span>
          <select
            value={outpoint}
            onChange={(e) => setOutpoint(e.target.value)}
            disabled={!accountId}
          >
            <option value="">{accountId ? "Whole wallet" : "Choose a wallet first"}</option>
            {extraCoin ? (
              <option value={extraCoin}>
                {extraCoin.slice(0, 8)}…:{extraCoin.slice(extraCoin.lastIndexOf(":") + 1)}
              </option>
            ) : null}
            {coins.map((coin) => (
              <option key={coinOption(coin)} value={coinOption(coin)}>
                {coinLabel(coin)}
              </option>
            ))}
          </select>
        </label>
        {coinsNote ? <p className="muted reminder">{coinsNote}</p> : null}
        <label className="field">
          <span>Notes</span>
          <input value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <button
          type="button"
          className="scoop-btn"
          onClick={create}
          disabled={busy || !title.trim() || !due}
        >
          Add reminder
        </button>
      </section>

      <section className="scoop-panel">
        <h3>{filter === "all" ? "All tasks" : `${filter} tasks`}</h3>
        {!shown.length ? (
          <p className="muted">None. Sync an Electrum-linked wallet to auto-suggest split work.</p>
        ) : (
          <ul className="task-list">
            {shown.map((task) => {
              const href = taskTargetHref(task);
              const dueDate = task.dueAt ? new Date(task.dueAt) : null;
              const bucket = dueBucket(dueDate, new Date());
              const wallet =
                task.accountId != null ? walletName.get(task.accountId) : undefined;
              return (
                <li key={task.id} className="task-item">
                  <div className="task-head">
                    <span className={`kind-pill ${task.kind}`}>{task.kind.replace(/_/g, " ")}</span>
                    {dueDate && bucket !== "undated" ? (
                      <span className={`due-pill ${bucket}`}>{dueLabel(dueDate, new Date())}</span>
                    ) : (
                      <span className="due-pill undated">No date</span>
                    )}
                    {href ? (
                      <Link href={href} className="task-wallet-link">
                        <strong>{task.title}</strong>
                      </Link>
                    ) : (
                      <strong>{task.title}</strong>
                    )}
                  </div>
                  {wallet || (task.metadata?.txid && task.metadata.vout != null) ? (
                    <p className="muted reminder">
                      {wallet ? wallet : "Wallet"}
                      {typeof task.metadata?.txid === "string" && task.metadata.vout != null
                        ? ` · ${task.metadata.txid.slice(0, 8)}…:${task.metadata.vout}`
                        : ""}
                    </p>
                  ) : null}
                  {task.body ? <p className="muted">{task.body}</p> : null}
                  {task.status === "open" ? (
                    <label className="task-due">
                      <span>Date</span>
                      <input
                        type="date"
                        value={dueDate ? dueAtToDateInput(dueDate) : ""}
                        onChange={(e) => void saveDue(task.id, e.target.value)}
                      />
                    </label>
                  ) : null}
                  <div className="dash-actions">
                    {href ? (
                      <Link href={href} className="scoop-btn ghost">
                        {task.metadata?.txid && task.metadata.vout != null
                          ? "View outpoint"
                          : "View wallet"}
                      </Link>
                    ) : null}
                    {task.status === "open" ? (
                      <>
                        <button
                          type="button"
                          className="scoop-btn ghost"
                          onClick={() => setStatus(task.id, "done")}
                        >
                          Done
                        </button>
                        <button
                          type="button"
                          className="scoop-btn ghost"
                          onClick={() => setStatus(task.id, "dismissed")}
                        >
                          Dismiss
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="scoop-btn ghost"
                        onClick={() => setStatus(task.id, "open")}
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
