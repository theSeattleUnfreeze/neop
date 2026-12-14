"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import {
  dueBucket,
  dueLabel,
  taskTargetHref,
  type DueBucket,
  type TaskTarget,
} from "@/lib/organizer/taskReminders";

type Reminder = TaskTarget & {
  id: number;
  title: string;
  dueAt: string;
  label?: string | null;
};

type Classified = Reminder & { bucket: DueBucket; due: Date };

type ReminderState = {
  overdue: Classified[];
  upcoming: Classified[];
  open: boolean;
  setOpen: (open: boolean) => void;
};

const Reminders = createContext<ReminderState | null>(null);

function useReminders(): ReminderState {
  const value = useContext(Reminders);
  if (!value) throw new Error("Task reminders are only available inside Scoop");
  return value;
}

export function TaskReminderProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useState<Reminder[]>([]);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/organizer/tasks/reminders");
      if (!res.ok) return;
      const json = (await res.json()) as { tasks?: Reminder[] };
      setTasks(json.tasks ?? []);
      setNow(new Date());
    } catch {
      /* The header stays quiet when the local database is down. */
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(), 60_000);
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    window.addEventListener("scoop-tasks-changed", refresh);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("scoop-tasks-changed", refresh);
    };
  }, [load]);

  const { overdue, upcoming } = useMemo(() => {
    const overdueRows: Classified[] = [];
    const upcomingRows: Classified[] = [];
    for (const task of tasks) {
      const due = new Date(task.dueAt);
      const bucket = dueBucket(due, now);
      if (bucket === "overdue") overdueRows.push({ ...task, due, bucket });
      else if (bucket === "upcoming") upcomingRows.push({ ...task, due, bucket });
    }
    overdueRows.sort((a, b) => a.due.getTime() - b.due.getTime());
    upcomingRows.sort((a, b) => a.due.getTime() - b.due.getTime());
    return { overdue: overdueRows, upcoming: upcomingRows };
  }, [tasks, now]);

  const value = useMemo(
    () => ({ overdue, upcoming, open, setOpen }),
    [overdue, upcoming, open]
  );

  return <Reminders.Provider value={value}>{children}</Reminders.Provider>;
}

function attachmentLine(task: Classified): string | null {
  const parts: string[] = [];
  if (task.label) parts.push(task.label);
  const txid = task.metadata?.txid;
  const vout = task.metadata?.vout;
  if (typeof txid === "string" && txid.length >= 8 && vout != null) {
    parts.push(`${txid.slice(0, 8)}…:${vout}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function ReminderList({ rows }: { rows: Classified[] }) {
  const { setOpen } = useReminders();
  return (
    <ul>
      {rows.map((task) => {
        const href = taskTargetHref(task) ?? "/tasks";
        const where = attachmentLine(task);
        return (
          <li key={task.id}>
            <Link href={href} onClick={() => setOpen(false)}>
              <strong>{task.title}</strong>
              <span className={`due-pill ${task.bucket}`}>{dueLabel(task.due, new Date())}</span>
              {where ? <span className="muted reminder-where">{where}</span> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function TaskReminderBell() {
  const { overdue, upcoming, open, setOpen } = useReminders();
  const root = useRef<HTMLDivElement>(null);
  const count = overdue.length + upcoming.length;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  return (
    <div className="reminder-bell" ref={root}>
      <button
        type="button"
        className="scoop-btn ghost"
        aria-label="Reminders"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell size={16} strokeWidth={2.25} aria-hidden />
        Reminders
        {count > 0 ? (
          <span className={`notif-count${overdue.length ? "" : " upcoming"}`}>{count}</span>
        ) : null}
      </button>
      {open ? (
        <div className="reminder-menu" role="region" aria-label="Reminder inbox">
          {!count ? <p className="muted">Nothing due in the next 7 days.</p> : null}
          {overdue.length ? (
            <>
              <h3>Overdue</h3>
              <ReminderList rows={overdue} />
            </>
          ) : null}
          {upcoming.length ? (
            <>
              <h3>Coming up</h3>
              <ReminderList rows={upcoming} />
            </>
          ) : null}
          <p className="reminder-menu-foot">
            <Link href="/tasks" onClick={() => setOpen(false)}>
              All tasks
            </Link>
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function TaskReminderBanner() {
  const { overdue, upcoming } = useReminders();
  if (!overdue.length && !upcoming.length) return null;
  const tone = overdue.length ? "bad" : "ok";
  const overdueText = overdue.length
    ? `${overdue.length} reminder${overdue.length === 1 ? " is" : "s are"} overdue`
    : "";
  const upcomingText = upcoming.length
    ? `${upcoming.length} reminder${upcoming.length === 1 ? " is" : "s are"} coming up`
    : "";
  const text = [overdueText, upcomingText].filter(Boolean).join(". ");
  return (
    <p className={`banner reminder-banner ${tone}`} role="status">
      {text}. <Link href="/tasks">Review them</Link>
    </p>
  );
}
