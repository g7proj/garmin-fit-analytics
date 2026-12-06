"use client";

import { ArrowUpRight, Flame, Trophy } from "lucide-react";
import { useState } from "react";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type {
  RunningDistancePr,
  RunningPrBoard as RunningPrBoardModel,
  RunningPrProgressionPoint,
} from "@/domain/analytics/personal-records";

interface RunningPrBoardProps {
  readonly board: RunningPrBoardModel;
  readonly locale: Locale;
  readonly dict: UiDictionary;
  readonly onSelectWorkout?: (sourceFileHash: string) => void;
}

type SelectedMetricKey = "1K" | "5K" | "10K" | "HM" | "best_ef" | "longest";

function formatMetricPointValue(
  metric: SelectedMetricKey,
  pt: RunningPrProgressionPoint,
): string {
  if (metric === "best_ef") return pt.value.toFixed(2);
  if (metric === "longest") return `${pt.value.toFixed(1)} km`;
  return formatDuration(pt.value);
}

export function RunningPrBoard({
  board,
  locale,
  dict,
  onSelectWorkout,
}: RunningPrBoardProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const hasAny =
    board.distances.length > 0 || board.bestEf !== null || board.longestRun !== null;

  const defaultSelected: SelectedMetricKey =
    board.distances[0]?.key ?? (board.bestEf ? "best_ef" : "longest");
  const [selectedMetric, setSelectedMetric] = useState<SelectedMetricKey>(defaultSelected);

  if (!hasAny) {
    return null;
  }

  const distMap = new Map<RunningDistancePr["key"], RunningDistancePr>();
  for (const d of board.distances) {
    distMap.set(d.key, d);
  }

  const distanceOrder: readonly RunningDistancePr["key"][] = ["1K", "5K", "10K", "HM"];

  // Resolve active progression timeline points
  const activeDist =
    selectedMetric !== "best_ef" && selectedMetric !== "longest"
      ? distMap.get(selectedMetric)
      : undefined;

  const activeTitle =
    selectedMetric === "best_ef"
      ? isIt
        ? "Progressione Miglior EF"
        : "Best Aerobic EF Progression"
      : selectedMetric === "longest"
        ? isIt
          ? "Progressione Corsa più Lunga"
          : "Longest Run Progression"
        : `${selectedMetric} ${isIt ? "Progressione PR" : "PR Progression"}`;

  const activePoints: readonly RunningPrProgressionPoint[] =
    selectedMetric === "best_ef"
      ? (board.bestEf?.progression ?? [])
      : selectedMetric === "longest"
        ? (board.longestRun?.progression ?? [])
        : (activeDist?.progression ?? []);

  const isLowerBetter = selectedMetric !== "best_ef" && selectedMetric !== "longest";

  return (
    <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isIt ? "Bacheca Personal Record — Corsa" : "Running Personal Records"}
          </h3>
          <MetricTooltip copy={dict.tooltips.running_pr_board} labels={tooltipLabels} />
        </div>

        {board.recentPrCount30d > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Flame className="h-3 w-3" aria-hidden="true" />
            {board.recentPrCount30d} {isIt ? "PR ultimi 30g" : "PRs last 30d"}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        {distanceOrder.map((key) => {
          const item = distMap.get(key);
          const isSelected = selectedMetric === key;
          if (!item) {
            return (
              <div
                key={key}
                className="rounded-md border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]/50 p-2.5 text-[var(--text-muted)]"
              >
                <div className="font-semibold">{key}</div>
                <div className="mt-1 text-base font-bold">—</div>
                <div className="mt-0.5 text-[10px]">
                  {isIt ? "Distanza non raggiunta" : "No qualifying effort"}
                </div>
              </div>
            );
          }

          return (
            <div
              key={key}
              className={`rounded-md border p-2.5 transition ${
                isSelected
                  ? "border-amber-500/60 bg-amber-500/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedMetric(key)}
                  className="min-h-11 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[var(--text-secondary)]">{key}</span>
                    {item.isRecentPr30d && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {isIt ? "PR 30g" : "30d PR"}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {formatDuration(item.bestTimeSec)}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                    <span>{formatPaceSecPerKm(item.bestPaceSecPerKm)}</span>
                    {item.improvementSec !== null && (
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {item.improvementSec}s
                      </span>
                    )}
                  </div>
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                <span className="tabular-nums">{item.local_date}</span>
                {onSelectWorkout && (
                  <button
                    type="button"
                    onClick={() => onSelectWorkout(item.workoutHash)}
                    className="inline-flex min-h-8 items-center gap-0.5 rounded px-1.5 font-medium text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400"
                  >
                    {isIt ? "Apri" : "Open"}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Best EF tile */}
        <div
          className={`rounded-md border p-2.5 transition ${
            selectedMetric === "best_ef"
              ? "border-amber-500/60 bg-amber-500/10"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]"
          }`}
        >
          {board.bestEf ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedMetric("best_ef")}
                className="min-h-11 w-full text-left"
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-[var(--text-secondary)]">Best EF</span>
                  {board.bestEf.isRecentPr30d && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {isIt ? "PR 30g" : "30d PR"}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {board.bestEf.value.toFixed(2)}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {board.bestEf.improvementDelta !== null
                    ? `+${board.bestEf.improvementDelta.toFixed(2)}`
                    : isIt
                      ? "≥ 20 min"
                      : "≥ 20 min"}
                </div>
              </button>
              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                <span className="tabular-nums">{board.bestEf.local_date}</span>
                {onSelectWorkout && (
                  <button
                    type="button"
                    onClick={() => onSelectWorkout(board.bestEf?.workoutHash ?? "")}
                    className="inline-flex min-h-8 items-center gap-0.5 rounded px-1.5 font-medium text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400"
                  >
                    {isIt ? "Apri" : "Open"}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-[var(--text-muted)]">
              <div className="font-semibold">Best EF</div>
              <div className="mt-1 text-base font-bold">—</div>
            </div>
          )}
        </div>

        {/* Longest Run tile */}
        <div
          className={`rounded-md border p-2.5 transition ${
            selectedMetric === "longest"
              ? "border-amber-500/60 bg-amber-500/10"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]"
          }`}
        >
          {board.longestRun ? (
            <>
              <button
                type="button"
                onClick={() => setSelectedMetric("longest")}
                className="min-h-11 w-full text-left"
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-[var(--text-secondary)]">
                    {isIt ? "Corsa + Lunga" : "Longest Run"}
                  </span>
                  {board.longestRun.isRecentPr30d && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {isIt ? "PR 30g" : "30d PR"}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {board.longestRun.value.toFixed(2)} km
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {board.longestRun.improvementDelta !== null
                    ? `+${board.longestRun.improvementDelta.toFixed(1)} km`
                    : isIt
                      ? "Distanza max"
                      : "Peak distance"}
                </div>
              </button>
              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                <span className="tabular-nums">{board.longestRun.local_date}</span>
                {onSelectWorkout && (
                  <button
                    type="button"
                    onClick={() => onSelectWorkout(board.longestRun?.workoutHash ?? "")}
                    className="inline-flex min-h-8 items-center gap-0.5 rounded px-1.5 font-medium text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400"
                  >
                    {isIt ? "Apri" : "Open"}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-[var(--text-muted)]">
              <div className="font-semibold">{isIt ? "Corsa + Lunga" : "Longest Run"}</div>
              <div className="mt-1 text-base font-bold">—</div>
            </div>
          )}
        </div>
      </div>

      {/* Progression SVG Timeline when >= 2 milestones exist */}
      {activePoints.length >= 2 && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">{activeTitle}</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {activePoints.length} {isIt ? "record storici" : "milestones"}
              {isLowerBetter
                ? isIt
                  ? " (più in alto = più veloce)"
                  : " (higher = faster)"
                : ""}
            </span>
          </div>

          <svg
            viewBox="0 0 600 120"
            className="h-28 w-full overflow-visible"
            role="img"
            aria-label={activeTitle}
          >
            {(() => {
              const padX = 36;
              const padY = 18;
              const width = 600 - padX * 2;
              const height = 120 - padY * 2;
              const vals = activePoints.map((p) => p.value);
              const minVal = Math.min(...vals);
              const maxVal = Math.max(...vals);
              const span = Math.max(0.01, maxVal - minVal);

              const coords = activePoints.map((pt, idx) => {
                const x =
                  activePoints.length === 1
                    ? padX + width / 2
                    : padX + (idx / (activePoints.length - 1)) * width;
                const norm = (pt.value - minVal) / span;
                const ratio = isLowerBetter ? 1 - norm : norm;
                const y = padY + height - ratio * height;
                return { x, y, pt };
              });

              const polyPoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
              return (
                <>
                  <line
                    x1={padX}
                    y1={padY + height}
                    x2={600 - padX}
                    y2={padY + height}
                    stroke="currentColor"
                    strokeOpacity="0.15"
                  />
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.5"
                    points={polyPoints}
                  />
                  {coords.map(({ x, y, pt }, idx) => (
                    <g key={`${pt.workoutHash}-${idx}`}>
                      <circle cx={x} cy={y} r={4.5} fill="#f59e0b" />
                      <text
                        x={x}
                        y={Math.max(11, y - 8)}
                        textAnchor="middle"
                        className="fill-[var(--text-primary)] text-[10px] font-semibold"
                      >
                        {formatMetricPointValue(selectedMetric, pt)}
                      </text>
                      <text
                        x={x}
                        y={116}
                        textAnchor="middle"
                        className="fill-[var(--text-muted)] text-[9px]"
                      >
                        {pt.local_date.slice(2)}
                      </text>
                    </g>
                  ))}
                </>
              );
            })()}
          </svg>
        </div>
      )}
    </article>
  );
}
