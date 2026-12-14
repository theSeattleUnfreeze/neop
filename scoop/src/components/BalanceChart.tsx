"use client";

import { useEffect, useMemo, useState } from "react";
import {
  WINDOW_ORDER,
  defaultWindow,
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
  known: boolean;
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
  const now = useMemo(() => new Date(), [series]);

  useEffect(() => {
    if (picked || !series) return;
    const earliest = series.earliestAt ? new Date(series.earliestAt) : null;
    setWindowId(defaultWindow(earliest, new Date()));
  }, [series, picked]);

  const steps = useMemo(() => parseSteps(series), [series]);
  const earliest = series?.earliestAt ? new Date(series.earliestAt) : null;
  const bounds = windowBounds(windowId, earliest, now);
  const samples = useMemo(
    () => sampleSteps(steps, bounds.start, bounds.end),
    [steps, bounds.start, bounds.end]
  );

  const coreKnown = series?.coreKnown !== false;
  const knotsKnown = series?.knotsKnown !== false;
  const layers: Layer[] = useMemo(() => {
    if (mode === "tips") {
      return [
        {
          id: "core",
          label: "Core",
          known: coreKnown,
          values: samples.map((s) => (coreKnown ? s.coreTotal : 0)),
        },
        {
          id: "knots",
          label: "Knots",
          known: knotsKnown,
          values: samples.map((s) => (knotsKnown ? s.knotsTotal : 0)),
        },
      ];
    }
    return [
      {
        id: "core",
        label: "Core only",
        known: coreKnown,
        values: samples.map((s) => (coreKnown ? s.coreOnly : 0)),
      },
      {
        id: "knots",
        label: "Knots only",
        known: knotsKnown,
        values: samples.map((s) => (knotsKnown ? s.knotsOnly : 0)),
      },
      {
        id: "both",
        label: "Both",
        known: coreKnown && knotsKnown,
        values: samples.map((s) => (coreKnown && knotsKnown ? s.both : 0)),
      },
    ];
  }, [mode, samples, coreKnown, knotsKnown]);

  const visible = layers.filter((layer) => layer.known);
  const stacked = samples.map((_, index) => {
    let sum = 0;
    const tops: number[] = [];
    for (const layer of visible) {
      sum += layer.values[index] ?? 0;
      tops.push(sum);
    }
    return tops;
  });
  const peak = Math.max(1, ...stacked.map((tops) => tops[tops.length - 1] ?? 0));
  const width = 640;
  const height = 168;
  const pad = { l: 8, r: 52, t: 16, b: 22 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const startMs = bounds.start.getTime();
  const endMs = Math.max(startMs + 1, bounds.end.getTime());
  const xAt = (t: number) => pad.l + ((t - startMs) / (endMs - startMs)) * innerW;
  const yAt = (value: number) => pad.t + innerH - (value / peak) * innerH;

  const lastTops = stacked[stacked.length - 1] ?? [];
  const headline = visible.map((layer, index) => {
    const previous = index === 0 ? 0 : lastTops[index - 1] ?? 0;
    const top = lastTops[index] ?? 0;
    return { ...layer, now: top - previous };
  });

  const title =
    mode === "tips" ? "Balance · Core and Knots" : "Balance · coin flavor";
  const caption =
    mode === "tips"
      ? "Stacked totals. A coin still on both chains counts in each line."
      : "Stacked by flavor: Core only, Knots only, and coins still unspent on both.";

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
        <div className="balance-chart-now" aria-label="Latest values">
          {headline.map((layer) => (
            <span key={layer.id} className={`balance-now series-${layer.id}`}>
              <i aria-hidden />
              {layer.label}
              <strong>{fullSats(layer.now, true)}</strong>
            </span>
          ))}
          {!coreKnown ? <span className="balance-now is-unknown">Core unknown</span> : null}
          {!knotsKnown ? <span className="balance-now is-unknown">Knots unknown</span> : null}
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
              setWindowId(id);
            }}
          >
            {WINDOW_LABEL[id]}
          </button>
        ))}
      </div>
      <svg
        className="balance-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${title}. ${headline.map((layer) => `${layer.label} ${fullSats(layer.now, true)}`).join(", ")}`}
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
          ? visible.map((layer, index) => {
          const points = samples.map((sample, sampleIndex) => ({
            x: xAt(sample.t),
            y: yAt(stacked[sampleIndex]?.[index] ?? 0),
          }));
          const floor = samples.map((sample, sampleIndex) => ({
            x: xAt(sample.t),
            y: yAt(index === 0 ? 0 : stacked[sampleIndex]?.[index - 1] ?? 0),
          }));
          const top = smoothPath(points);
          const bottom = smoothPath([...floor].reverse());
          const fill =
            points.length > 1 && bottom
              ? `${top} L${points[points.length - 1].x.toFixed(2)},${floor[floor.length - 1].y.toFixed(2)} ${bottom.replace(/^M/, "L")} Z`
              : "";
          return (
            <g key={layer.id} className={`series-${layer.id}`}>
              <path d={fill} className="balance-fill" />
              <path d={top} className="balance-line" />
            </g>
          );
        })
          : null}
      </svg>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}
