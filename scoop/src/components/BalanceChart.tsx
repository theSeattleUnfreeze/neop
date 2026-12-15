"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  WINDOW_ORDER,
  axisTicks,
  defaultWindow,
  formatAxisTick,
  sampleSteps,
  windowBounds,
  type BalanceStep,
  type WindowId,
} from "@/lib/catalog/balanceSeries";

export type BalanceSeriesPayload = {
  earliestAt: string | null;
  coreKnown: boolean;
  knotsKnown: boolean;
  estimate: boolean;
  steps: Array<{
    t: string;
    coreOnly: string;
    knotsOnly: string;
    both: string;
    coreTotal: string;
    knotsTotal: string;
  }>;
  events?: Array<{
    t: string;
    kind: "receive" | "spend";
    tip: "core" | "knots";
    txid: string | null;
    accountId: number;
    valueSats: string;
    walletLabel: string;
  }>;
};

type ChartEvent = {
  t: number;
  kind: "receive" | "spend";
  tip: "core" | "knots";
  txid: string | null;
  accountId: number;
  valueSats: number;
  walletLabel: string;
};

type Mode = "tips" | "flavors";

const WINDOW_LABEL: Record<WindowId, string> = {
  "24h": "24h",
  "7d": "7d",
  "30d": "30d",
  "90d": "90d",
  "1y": "1y",
  all: "All",
};

function parseEvents(payload: BalanceSeriesPayload | null): ChartEvent[] {
  if (!payload?.events) return [];
  return payload.events.map((event) => ({
    t: new Date(event.t).getTime(),
    kind: event.kind,
    tip: event.tip,
    txid: event.txid,
    accountId: event.accountId,
    valueSats: Number(event.valueSats),
    walletLabel: event.walletLabel,
  }));
}

function txHref(event: ChartEvent): string | null {
  if (!event.txid) return null;
  const query = new URLSearchParams({
    account: String(event.accountId),
    tip: event.tip,
  });
  return `/tx/${event.txid}?${query}`;
}

function shortTx(txid: string): string {
  return `${txid.slice(0, 8)}…${txid.slice(-6)}`;
}

function parseSteps(payload: BalanceSeriesPayload | null): BalanceStep[] {
  if (!payload) return [];
  return payload.steps.map((step) => ({
    t: new Date(step.t).getTime(),
    coreOnly: BigInt(step.coreOnly),
    knotsOnly: BigInt(step.knotsOnly),
    both: BigInt(step.both),
    coreTotal: BigInt(step.coreTotal),
    knotsTotal: BigInt(step.knotsTotal),
  }));
}

function compactSats(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}k`;
  return Math.round(value).toLocaleString();
}

function fullSats(value: number, known: boolean): string {
  if (!known) return "unknown";
  return `${Math.round(value).toLocaleString()} sats`;
}

function smoothPath(points: { x: number; y: number }[]): string {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
  const ys = points.map((p) => p.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const clamp = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = clamp(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clamp(p2.y - (p3.y - p1.y) / 6);
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`;
  }
  return d;
}

type Layer = {
  id: string;
  label: string;
  values: number[];
};

export function BalanceChart({
  mode,
  series,
  pending = false,
}: {
  mode: Mode;
  series: BalanceSeriesPayload | null;
  pending?: boolean;
}) {
  const [windowId, setWindowId] = useState<WindowId>("1y");
  const [picked, setPicked] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [snap, setSnap] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const router = useRouter();
  const now = useMemo(() => new Date(), [series]);

  useEffect(() => {
    if (picked || !series) return;
    const earliest = series.earliestAt ? new Date(series.earliestAt) : null;
    setWindowId(defaultWindow(earliest, new Date()));
  }, [series, picked]);

  const steps = useMemo(() => parseSteps(series), [series]);
  const events = useMemo(() => parseEvents(series), [series]);
  const earliest = series?.earliestAt ? new Date(series.earliestAt) : null;
  const bounds = windowBounds(windowId, earliest, now);
  const samples = useMemo(
    () => sampleSteps(steps, bounds.start, bounds.end),
    [steps, bounds.start, bounds.end]
  );

  const layers: Layer[] = useMemo(() => {
    if (mode === "tips") {
      return [
        {
          id: "core",
          label: "Core",
          values: samples.map((s) => s.coreTotal),
        },
        {
          id: "knots",
          label: "Knots",
          values: samples.map((s) => s.knotsTotal),
        },
      ];
    }
    return [
      {
        id: "core",
        label: "Core only",
        values: samples.map((s) => s.coreOnly),
      },
      {
        id: "knots",
        label: "Knots only",
        values: samples.map((s) => s.knotsOnly),
      },
      {
        id: "both",
        label: "Both",
        values: samples.map((s) => s.both),
      },
    ];
  }, [mode, samples]);

  const visible = layers.filter((layer) => !hidden.has(layer.id));
  const peak = Math.max(1, ...visible.flatMap((layer) => layer.values));
  const width = 640;
  const height = 188;
  const pad = { l: 8, r: 52, t: 16, b: 28 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const startMs = bounds.start.getTime();
  const endMs = Math.max(startMs + 1, bounds.end.getTime());
  const xAt = (t: number) => pad.l + ((t - startMs) / (endMs - startMs)) * innerW;
  const yAt = (value: number) => pad.t + innerH - (value / peak) * innerH;
  const ticks = axisTicks(bounds.start, bounds.end, windowId);
  const visibleEvents = events.filter((event) => {
    if (event.t < startMs || event.t > endMs) return false;
    if (mode === "tips") return !hidden.has(event.tip);
    if (event.tip === "core") return !hidden.has("core") || !hidden.has("both");
    return !hidden.has("knots") || !hidden.has("both");
  });
  const eventTimes = [...new Set(visibleEvents.map((event) => event.t))].sort((a, b) => a - b);
  const snapped = eventTimes.find((t) => t === snap) ?? null;
  const snappedEvents = snapped == null ? [] : visibleEvents.filter((event) => event.t === snapped);
  const spanMs = endMs - startMs;
  let snappedIndex = -1;
  if (snapped != null) {
    let nearest = Infinity;
    samples.forEach((sample, index) => {
      const dist = Math.abs(sample.t - snapped);
      if (dist < nearest) {
        nearest = dist;
        snappedIndex = index;
      }
    });
  }

  function nearestEvent(viewX: number): number | null {
    let best: number | null = null;
    let bestDist = Infinity;
    for (const t of eventTimes) {
      const dist = Math.abs(xAt(t) - viewX);
      if (dist < bestDist) {
        bestDist = dist;
        best = t;
      }
    }
    return best;
  }

  function onPlotMove(clientX: number) {
    const svg = svgRef.current;
    if (!svg || !eventTimes.length) {
      setSnap(null);
      return;
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewX = ((clientX - rect.left) / rect.width) * width;
    setSnap(nearestEvent(viewX));
  }

  function openSnap() {
    const linked = snappedEvents.filter((event) => event.txid);
    if (linked.length !== 1) return;
    const href = txHref(linked[0]);
    if (href) router.push(href);
  }

  const headline = layers.map((layer) => ({
    ...layer,
    now: layer.values[layer.values.length - 1] ?? 0,
    on: !hidden.has(layer.id),
  }));

  function toggleLayer(id: string) {
    setSnap(null);
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
        return next;
      }
      const stillOn = layers.some((layer) => layer.id !== id && !next.has(layer.id));
      if (!stillOn) return current;
      next.add(id);
      return next;
    });
  }

  const title =
    mode === "tips" ? "Balance · Core and Knots" : "Balance · coin flavor";
  const caption =
    mode === "tips"
      ? "Each line is that chain’s held coins. A coin still on both chains counts in each line."
      : "Each line is its own total: Core only, Knots only, and coins still unspent on both.";

  return (
    <figure className="balance-chart">
      <div className="balance-chart-head">
        <div>
          <p className="balance-chart-kicker">{title}</p>
          <p className="balance-chart-caption">
            {series?.estimate ? "Estimate. " : ""}
            {caption}{" "}
            {pending ? "Loading history…" : "Held coins, from the block that confirmed them."}
          </p>
        </div>
        <div className="balance-chart-now" role="group" aria-label="Show or hide a line">
          {headline.map((layer) => (
            <button
              key={layer.id}
              type="button"
              className={`balance-now series-${layer.id}${layer.on ? "" : " is-off"}`}
              aria-pressed={layer.on}
              onClick={() => toggleLayer(layer.id)}
            >
              <i aria-hidden />
              {layer.label}
              <strong>{fullSats(layer.now, true)}</strong>
            </button>
          ))}
        </div>
      </div>
      <div className="balance-windows" role="tablist" aria-label="Time window">
        {WINDOW_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={windowId === id}
            className={windowId === id ? "is-active" : undefined}
            onClick={() => {
              setPicked(true);
              setSnap(null);
              setWindowId(id);
            }}
          >
            {WINDOW_LABEL[id]}
          </button>
        ))}
      </div>
      <div
        className="balance-plot"
        onMouseLeave={() => setSnap(null)}
      >
      <svg
        ref={svgRef}
        className="balance-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${title}. ${headline.filter((layer) => layer.on).map((layer) => `${layer.label} ${fullSats(layer.now, true)}`).join(", ")}`}
        onMouseMove={(event) => onPlotMove(event.clientX)}
        onClick={openSnap}
      >
        <line
          className="balance-grid"
          x1={pad.l}
          x2={width - pad.r}
          y1={yAt(peak)}
          y2={yAt(peak)}
        />
        <line
          className="balance-grid"
          x1={pad.l}
          x2={width - pad.r}
          y1={yAt(0)}
          y2={yAt(0)}
        />
        <text className="balance-axis" x={width - pad.r + 6} y={yAt(peak) + 4}>
          {compactSats(peak)}
        </text>
        {series && visible.length
          ? visible.map((layer) => {
          const points = samples.map((sample, sampleIndex) => ({
            x: xAt(sample.t),
            y: yAt(layer.values[sampleIndex] ?? 0),
          }));
          const top = smoothPath(points);
          const baseline = yAt(0);
          const fill =
            points.length > 1
              ? `${top} L${points[points.length - 1].x.toFixed(2)},${baseline.toFixed(2)} L${points[0].x.toFixed(2)},${baseline.toFixed(2)} Z`
              : "";
          return (
            <path key={`${layer.id}-fill`} d={fill} className={`balance-fill series-${layer.id}`} />
          );
        })
          : null}
        {series && visible.length
          ? visible.map((layer) => {
          const points = samples.map((sample, sampleIndex) => ({
            x: xAt(sample.t),
            y: yAt(layer.values[sampleIndex] ?? 0),
          }));
          return (
            <path key={`${layer.id}-line`} d={smoothPath(points)} className={`balance-line series-${layer.id}`} />
          );
        })
          : null}
        {ticks.map((tick, index) => (
          <text
            key={tick.label}
            className="balance-axis balance-axis-x"
            x={xAt(tick.t)}
            y={height - 6}
            textAnchor={index === 0 ? "start" : index === ticks.length - 1 ? "end" : "middle"}
          >
            {tick.label}
          </text>
        ))}
        {snapped != null ? (
          <g>
            <line
              className="balance-guide"
              x1={xAt(snapped)}
              x2={xAt(snapped)}
              y1={pad.t}
              y2={pad.t + innerH}
            />
            {snappedIndex >= 0
              ? visible.map((layer) => (
                  <circle
                    key={layer.id}
                    className={`balance-event is-active series-${layer.id}`}
                    cx={xAt(snapped)}
                    cy={yAt(layer.values[snappedIndex] ?? 0)}
                    r={3.4}
                  />
                ))
              : null}
          </g>
        ) : null}
      </svg>
      {snapped != null ? (
        <div
          className="balance-tip"
          style={
            xAt(snapped) / width > 0.62
              ? { right: `${Math.max(2, 100 - (xAt(snapped) / width) * 100)}%`, left: "auto" }
              : { left: `${Math.max(0, (xAt(snapped) / width) * 100)}%` }
          }
        >
          <p className="balance-tip-when">
            {formatAxisTick(new Date(snapped), windowId, spanMs)}
            {windowId !== "24h"
              ? ` · ${new Date(snapped).toISOString().slice(0, 10)}`
              : ""}
          </p>
          <ul>
            {[...snappedEvents]
              .sort((a, b) => (a.kind === b.kind ? b.valueSats - a.valueSats : a.kind === "spend" ? -1 : 1))
              .slice(0, 6)
              .map((event) => {
              const href = txHref(event);
              const line = `${event.kind === "spend" ? "−" : "+"}${Math.round(event.valueSats).toLocaleString()} sats · ${event.tip} ${event.kind} · ${event.walletLabel}`;
              return (
                <li key={`${event.kind}-${event.tip}-${event.txid ?? "none"}-${event.accountId}`}>
                  {href ? <Link href={href}>{line}</Link> : <span>{line}</span>}
                  <span className="mono">{event.txid ? shortTx(event.txid) : "spend not recorded"}</span>
                </li>
              );
            })}
          </ul>
          {snappedEvents.length > 6 ? (
            <p className="balance-tip-more">{snappedEvents.length - 6} more in this block</p>
          ) : null}
        </div>
      ) : null}
      </div>
      <figcaption className="sr-only">{caption} Dates run along the bottom. Hover snaps to a transaction.</figcaption>
    </figure>
  );
}
