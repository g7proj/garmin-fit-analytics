"use client";

import type { ParsedSleepRecordDto } from "@/domain/biometrics/biometric-dto";
import type { DailyTrendPoint } from "@/domain/biometrics/trends";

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
        className="flex h-3 w-full overflow-hidden rounded-full bg-slate-950"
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
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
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

interface TrendMetricChartProps {
  readonly title: string;
  readonly unit: string;
  readonly points: readonly DailyTrendPoint[];
  readonly accessor: (p: DailyTrendPoint) => number | null;
  readonly strokeColor: string;
}

export function BiometricTrendChart({
  title,
  unit,
  points,
  accessor,
  strokeColor,
}: TrendMetricChartProps) {
  const valid = points
    .map((p, idx) => ({ idx, date: p.calendar_date, val: accessor(p) }))
    .filter((item): item is { idx: number; date: string; val: number } => item.val !== null);

  if (valid.length === 0) {
    return (
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="text-xs font-medium text-[var(--text-secondary)]">{title}</div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">No samples in selected window.</p>
      </article>
    );
  }

  const values = valid.map((v) => v.val);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1, maxVal - minVal);
  const latest = valid[valid.length - 1];

  const width = 260;
  const height = 76;
  const padX = 8;
  const padY = 10;

  const coords = valid.map((item) => {
    const x =
      points.length <= 1
        ? width / 2
        : padX + (item.idx / (points.length - 1)) * (width - padX * 2);
    const y =
      height - padY - ((item.val - minVal) / span) * (height - padY * 2);
    return { x, y, date: item.date, val: item.val };
  });

  const pathD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{title}</span>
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

      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
        <span>{points[0]?.calendar_date ?? ""}</span>
        <span>
          Min {minVal} · Max {maxVal} {unit}
        </span>
        <span>{points[points.length - 1]?.calendar_date ?? ""}</span>
      </div>
    </article>
  );
}
