"use client";

import { useState } from "react";
import type { MetricTooltipCopy } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { ParsedSleepRecordDto } from "@/domain/biometrics/biometric-dto";
import type { DailyTrendPoint } from "@/domain/biometrics/trends";
import type {
  LoadRecoveryPoint,
  MetricBaselineBand,
  StressBreakdown,
} from "@/domain/biometrics/wellness-insights";

export function SleepStagesBar({ sleep }: { readonly sleep: ParsedSleepRecordDto }) {
  const total =
    sleep.deep_sleep_sec +
    sleep.light_sleep_sec +
    sleep.rem_sleep_sec +
    sleep.awake_sec;
  if (total <= 0) return null;

  const segments = [
    { label: "Deep", sec: sleep.deep_sleep_sec, color: "bg-indigo-500" },
    { label: "Light", sec: sleep.light_sleep_sec, color: "bg-sky-500" },
    { label: "REM", sec: sleep.rem_sleep_sec, color: "bg-emerald-400" },
    { label: "Awake", sec: sleep.awake_sec, color: "bg-amber-400" },
  ] as const;

  return (
    <div className="space-y-1.5">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]"
        role="img"
        aria-label="Sleep stages distribution"
      >
        {segments.map((seg) => {
          const pct = (seg.sec / total) * 100;
          if (pct <= 0) return null;
          return (
            <div
              key={seg.label}
              style={{ width: `${pct.toFixed(1)}%` }}
              className={seg.color}
              title={`${seg.label}: ${Math.round(seg.sec / 60)} min`}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${seg.color}`} />
            <span>
              {seg.label} {Math.round(seg.sec / 60)}m
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StressBreakdownBar({ breakdown }: { readonly breakdown: StressBreakdown }) {
  const segments = [
    { label: "Rest", pct: breakdown.rest_pct, sec: breakdown.rest_sec, color: "bg-sky-500" },
    { label: "Low", pct: breakdown.low_pct, sec: breakdown.low_sec, color: "bg-emerald-500" },
    { label: "Med", pct: breakdown.medium_pct, sec: breakdown.medium_sec, color: "bg-amber-500" },
    { label: "High", pct: breakdown.high_pct, sec: breakdown.high_sec, color: "bg-rose-500" },
  ] as const;

  return (
    <div className="space-y-1.5">
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]"
        role="img"
        aria-label="Daily stress distribution"
      >
        {segments.map((seg) => {
          if (seg.pct <= 0) return null;
          return (
            <div
              key={seg.label}
              style={{ width: `${seg.pct.toFixed(1)}%` }}
              className={seg.color}
              title={`${seg.label}: ${Math.round(seg.sec / 60)}m (${seg.pct}%)`}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-full ${seg.color}`} />
            <span>
              {seg.label} {seg.pct}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

interface TrendMetricChartProps {
  readonly title: string;
  readonly unit: string;
  readonly points: readonly DailyTrendPoint[];
  readonly accessor: (p: DailyTrendPoint) => number | null;
  readonly strokeColor: string;
  readonly baselineBand?: MetricBaselineBand | null | undefined;
  readonly tooltip?: MetricTooltipCopy | undefined;
  readonly tooltipLabels?: {
    readonly what: string;
    readonly how: string;
    readonly action: string;
  } | undefined;
}

export function BiometricTrendChart({
  title,
  unit,
  points,
  accessor,
  strokeColor,
  baselineBand,
  tooltip,
  tooltipLabels,
}: TrendMetricChartProps) {
  const valid = points
    .map((p, idx) => ({ idx, date: p.calendar_date, val: accessor(p) }))
    .filter((item): item is { idx: number; date: string; val: number } => item.val !== null);

  if (valid.length === 0) {
    return (
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>{title}</span>
          {tooltip && tooltipLabels && <MetricTooltip copy={tooltip} labels={tooltipLabels} />}
        </div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">No samples in selected window.</p>
      </article>
    );
  }

  const values = valid.map((v) => v.val);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const minVal = baselineBand ? Math.min(rawMin, baselineBand.low) : rawMin;
  const maxVal = baselineBand ? Math.max(rawMax, baselineBand.high) : rawMax;
  const span = Math.max(1, maxVal - minVal);
  const latest = valid[valid.length - 1];

  const width = 260;
  const height = 76;
  const padX = 8;
  const padY = 10;

  const toY = (val: number) =>
    height - padY - ((val - minVal) / span) * (height - padY * 2);

  const coords = valid.map((item) => {
    const x =
      points.length <= 1
        ? width / 2
        : padX + (item.idx / (points.length - 1)) * (width - padX * 2);
    const y = toY(item.val);
    return { x, y, date: item.date, val: item.val };
  });

  const pathD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const bandTopY = baselineBand ? toY(baselineBand.high) : null;
  const bandBottomY = baselineBand ? toY(baselineBand.low) : null;
  const bandHeight =
    bandTopY !== null && bandBottomY !== null ? Math.max(2, bandBottomY - bandTopY) : null;

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>{title}</span>
          {tooltip && tooltipLabels && <MetricTooltip copy={tooltip} labels={tooltipLabels} />}
        </div>
        <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
          {latest?.val} {unit}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-20 w-full"
        role="img"
        aria-label={`${title} trend chart`}
      >
        {bandTopY !== null && bandHeight !== null && (
          <rect
            x={padX}
            y={bandTopY}
            width={width - padX * 2}
            height={bandHeight}
            rx={3}
            fill={strokeColor}
            fillOpacity={0.14}
          />
        )}
        <path
          d={pathD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c) => (
          <circle key={c.date} cx={c.x} cy={c.y} r="3" fill={strokeColor} />
        ))}
      </svg>

      <div className="mt-1 flex flex-wrap justify-between gap-1 text-[11px] text-[var(--text-muted)]">
        <span>{points[0]?.calendar_date ?? ""}</span>
        <span>
          Min {rawMin} · Max {rawMax} {unit}
          {baselineBand ? ` · Base ${baselineBand.low}–${baselineBand.high}` : ""}
        </span>
        <span>{points[points.length - 1]?.calendar_date ?? ""}</span>
      </div>
    </article>
  );
}

interface LoadVsRecoveryChartProps {
  readonly title: string;
  readonly points: readonly LoadRecoveryPoint[];
  readonly tooltip: MetricTooltipCopy;
  readonly tooltipLabels: {
    readonly what: string;
    readonly how: string;
    readonly action: string;
  };
}

export function LoadVsRecoveryChart({
  title,
  points,
  tooltip,
  tooltipLabels,
}: LoadVsRecoveryChartProps) {
  const hasHrv = points.some((p) => p.next_day_hrv_ms !== null);
  const hasRhr = points.some((p) => p.next_day_rhr_bpm !== null);
  const [metric, setMetric] = useState<"hrv" | "rhr">(hasHrv ? "hrv" : "rhr");

  const activeMetric = metric === "hrv" && hasHrv ? "hrv" : hasRhr ? "rhr" : "hrv";
  const maxTrimp = Math.max(40, ...points.map((p) => p.trimp_load));
  const recoveryPoints = points
    .map((p, idx) => ({
      idx,
      date: p.calendar_date,
      val: activeMetric === "hrv" ? p.next_day_hrv_ms : p.next_day_rhr_bpm,
    }))
    .filter((item): item is { idx: number; date: string; val: number } => item.val !== null);

  if (points.length === 0 || (!hasHrv && !hasRhr)) {
    return null;
  }

  const width = 540;
  const height = 112;
  const padX = 14;
  const padY = 12;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const barWidth = Math.max(4, Math.min(18, innerW / Math.max(1, points.length) - 4));

  const recVals = recoveryPoints.map((r) => r.val);
  const minRec = recVals.length > 0 ? Math.min(...recVals) : 0;
  const maxRec = recVals.length > 0 ? Math.max(...recVals) : 100;
  const recSpan = Math.max(1, maxRec - minRec);

  const lineCoords = recoveryPoints.map((item) => {
    const x =
      points.length <= 1
        ? width / 2
        : padX + (item.idx / (points.length - 1)) * innerW;
    const y = height - padY - ((item.val - minRec) / recSpan) * innerH;
    return { x, y, date: item.date, val: item.val };
  });

  const linePath = lineCoords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const lineColor = activeMetric === "hrv" ? "#10b981" : "#f59e0b";

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <span>{title}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} />
        </div>

        {hasHrv && hasRhr && (
          <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMetric("hrv")}
              className={`rounded px-2 py-1 font-medium transition ${
                activeMetric === "hrv"
                  ? "bg-[var(--bg-surface)] text-emerald-600 shadow-xs dark:text-emerald-300"
                  : "text-[var(--text-muted)]"
              }`}
            >
              d+1 HRV
            </button>
            <button
              type="button"
              onClick={() => setMetric("rhr")}
              className={`rounded px-2 py-1 font-medium transition ${
                activeMetric === "rhr"
                  ? "bg-[var(--bg-surface)] text-amber-600 shadow-xs dark:text-amber-300"
                  : "text-[var(--text-muted)]"
              }`}
            >
              d+1 RHR
            </button>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-28 w-full"
        role="img"
        aria-label={title}
      >
        {points.map((p, idx) => {
          if (p.trimp_load <= 0) return null;
          const xCenter =
            points.length <= 1 ? width / 2 : padX + (idx / (points.length - 1)) * innerW;
          const barH = Math.max(3, (p.trimp_load / maxTrimp) * innerH);
          return (
            <rect
              key={p.calendar_date}
              x={xCenter - barWidth / 2}
              y={height - padY - barH}
              width={barWidth}
              height={barH}
              rx={2}
              fill="#6366f1"
              fillOpacity={0.35}
            >
              <title>{`${p.calendar_date}: TRIMP ${p.trimp_load}`}</title>
            </rect>
          );
        })}

        {lineCoords.length > 0 && (
          <>
            <path
              d={linePath}
              fill="none"
              stroke={lineColor}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {lineCoords.map((c) => (
              <circle key={c.date} cx={c.x} cy={c.y} r="3" fill={lineColor}>
                <title>{`${c.date} → d+1 ${activeMetric.toUpperCase()}: ${c.val}`}</title>
              </circle>
            ))}
          </>
        )}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-indigo-500/45" />
            <span>TRIMP (d)</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            <span>
              {activeMetric === "hrv" ? "HRV ms (d+1)" : "RHR bpm (d+1)"}
            </span>
          </span>
        </div>
        <span>
          {points[0]?.calendar_date ?? ""} → {points[points.length - 1]?.calendar_date ?? ""}
        </span>
      </div>
    </article>
  );
}
