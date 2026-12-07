"use client";

import { Award, Repeat } from "lucide-react";
import { useMemo, useState } from "react";
import type { RunningWorkoutItem } from "@/components/dashboard/running-tab-view";
import type { TimelineHighlightWindow } from "@/components/dashboard/workout-timeline-chart";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import {
  buildMergedGarminLaps,
  buildOneKmSplitsFromStream,
  buildStructuredSessionRows,
} from "@/domain/analytics/running-splits";
import type {
  IntervalTargetCompliance,
  RunIntervalAnalysis,
} from "@/domain/analytics/running-weather-intervals";
import type { SplitStrategy } from "@/domain/analytics/workout-detail";
import type { LapIntensity, ParsedWorkoutStreamsDto } from "@/domain/ingestion/workout-dto";

interface RunSplitsIntervalsCardProps {
  readonly workout: RunningWorkoutItem;
  readonly intervalAnalysis: RunIntervalAnalysis | null;
  readonly streams: ParsedWorkoutStreamsDto | null;
  readonly highlightedWindow: TimelineHighlightWindow | null;
  readonly onSelectWindow: (win: TimelineHighlightWindow | null) => void;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

type SplitViewMode = "intervals" | "km" | "laps";

function sourceBadgeLabel(source: RunIntervalAnalysis["source"], isIt: boolean): string {
  switch (source) {
    case "workout_steps":
      return isIt ? "Programma Garmin/Kiprun" : "Garmin/Kiprun Program";
    case "structured_laps":
      return isIt ? "Lap Strutturati" : "Structured Laps";
    case "stream_velocity":
      return isIt ? "Auto-Stream 1Hz" : "1Hz Velocity Stream";
  }
}

function intensityPhaseBadge(
  intensity: LapIntensity,
  isIt: boolean,
): { label: string; className: string } {
  switch (intensity) {
    case "warmup":
      return {
        label: isIt ? "Risc" : "Warm",
        className: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    case "active":
      return {
        label: isIt ? "Lavoro" : "Work",
        className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
    case "recovery":
    case "rest":
      return {
        label: isIt ? "Rec" : "Rest",
        className:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "cooldown":
      return {
        label: isIt ? "Def" : "Cool",
        className:
          "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
      };
    default:
      return {
        label: isIt ? "Altro" : "Other",
        className:
          "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]",
      };
  }
}

function formatTargetBadgeText(params: {
  readonly targetPaceLowSecPerKm: number | null;
  readonly targetPaceHighSecPerKm: number | null;
  readonly targetHrLowBpm: number | null;
  readonly targetHrHighBpm: number | null;
}): string | null {
  const {
    targetPaceLowSecPerKm,
    targetPaceHighSecPerKm,
    targetHrLowBpm,
    targetHrHighBpm,
  } = params;
  if (targetPaceLowSecPerKm !== null && targetPaceHighSecPerKm !== null) {
    return `${formatPaceSecPerKm(targetPaceLowSecPerKm).replace(" /km", "")}–${formatPaceSecPerKm(targetPaceHighSecPerKm)}`;
  }
  if (targetHrLowBpm !== null && targetHrHighBpm !== null) {
    return `${targetHrLowBpm}–${targetHrHighBpm} bpm`;
  }
  return null;
}

function complianceBadge(
  compliance: IntervalTargetCompliance | null,
  isIt: boolean,
): { label: string; className: string } | null {
  switch (compliance) {
    case "in_target":
      return {
        label: "OK",
        className:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "too_fast":
      return {
        label: isIt ? "Veloce" : "Fast",
        className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "too_slow":
      return {
        label: isIt ? "Lento" : "Slow",
        className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
    default:
      return null;
  }
}

function strategyLabel(strategy: SplitStrategy, diff: number): string {
  const prefix =
    strategy === "negative_split"
      ? "Negative Split"
      : strategy === "even_split"
        ? "Even Split"
        : "Positive Split";
  return `${prefix} (${diff >= 0 ? "+" : ""}${diff} s/km)`;
}

function strategyBadgeClass(strategy: SplitStrategy): string {
  if (strategy === "negative_split") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }
  if (strategy === "even_split") {
    return "bg-sky-500/15 text-sky-700 dark:text-sky-300";
  }
  return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
}

function computePaceBarPct(
  pace: number | null,
  fastestPace: number,
  paceSpan: number,
): number {
  if (pace === null || pace <= 0) return 0;
  return Math.max(16, Math.min(100, Math.round((1 - (pace - fastestPace) / paceSpan) * 100)));
}

export function RunSplitsIntervalsCard({
  workout,
  intervalAnalysis,
  streams,
  highlightedWindow,
  onSelectWindow,
  locale,
  dict,
}: RunSplitsIntervalsCardProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const sessionRows = useMemo(
    () => buildStructuredSessionRows(workout, intervalAnalysis),
    [workout, intervalAnalysis],
  );
  const oneKmAnalysis = useMemo(
    () => buildOneKmSplitsFromStream(streams),
    [streams],
  );
  const mergedGarminLaps = useMemo(
    () => buildMergedGarminLaps(workout),
    [workout],
  );

  const hasIntervalsMode = sessionRows.length > 0;
  const hasKmMode = oneKmAnalysis !== null && oneKmAnalysis.splits.length > 0;
  const hasLapsMode = mergedGarminLaps.laps.length > 0;

  const defaultMode: SplitViewMode = hasIntervalsMode
    ? "intervals"
    : hasKmMode
      ? "km"
      : "laps";
  const [mode, setMode] = useState<SplitViewMode>(defaultMode);
  const [showAllSteps, setShowAllSteps] = useState<boolean>(
    Boolean(workout.structured_workout),
  );

  if (!hasIntervalsMode && !hasKmMode && !hasLapsMode) {
    return null;
  }

  const activeMode: SplitViewMode =
    (mode === "intervals" && hasIntervalsMode) ||
    (mode === "km" && hasKmMode) ||
    (mode === "laps" && hasLapsMode)
      ? mode
      : defaultMode;

  const canHighlightTimeline = Boolean(streams?.offset_sec.length);

  const toggleHighlight = (startSec: number, endSec: number, label: string) => {
    if (!canHighlightTimeline || endSec <= startSec) return;
    if (
      highlightedWindow &&
      highlightedWindow.startSec === startSec &&
      highlightedWindow.endSec === endSec
    ) {
      onSelectWindow(null);
      return;
    }
    onSelectWindow({ startSec, endSec, label });
  };

  const isRowHighlighted = (startSec: number, endSec: number): boolean =>
    Boolean(
      highlightedWindow &&
        highlightedWindow.startSec === startSec &&
        highlightedWindow.endSec === endSec,
    );

  // Intervals / Program helpers
  const workOnlyRows = sessionRows.filter((r) => r.isWorkRep);
  const hasNonWorkRows = workOnlyRows.length < sessionRows.length && workOnlyRows.length > 0;
  const displayedSessionRows =
    showAllSteps || workOnlyRows.length === 0 ? sessionRows : workOnlyRows;
  const sessionHasTargets = displayedSessionRows.some(
    (r) =>
      (r.targetPaceLowSecPerKm !== null && r.targetPaceHighSecPerKm !== null) ||
      (r.targetHrLowBpm !== null && r.targetHrHighBpm !== null),
  );
  const inTargetCount =
    intervalAnalysis?.reps.filter((r) => r.targetCompliance === "in_target").length ?? 0;

  const intervalPaces = displayedSessionRows
    .map((r) => r.paceSecPerKm)
    .filter((p): p is number => p !== null && p > 0);
  const intervalFastest = intervalPaces.length > 0 ? Math.min(...intervalPaces) : 210;
  const intervalSlowest = intervalPaces.length > 0 ? Math.max(...intervalPaces) : 390;
  const intervalSpan = Math.max(15, intervalSlowest - intervalFastest);

  // 1km mode helpers
  const kmPaces = (oneKmAnalysis?.splits ?? [])
    .map((s) => s.paceSecPerKm)
    .filter((p): p is number => p !== null && p > 0);
  const kmFastest = kmPaces.length > 0 ? Math.min(...kmPaces) : 240;
  const kmSlowest = kmPaces.length > 0 ? Math.max(...kmPaces) : 420;
  const kmSpan = Math.max(15, kmSlowest - kmFastest);

  // Merged Garmin laps helpers
  const lapPaces = mergedGarminLaps.laps
    .map((s) => s.paceSecPerKm)
    .filter((p): p is number => p !== null && p > 0);
  const lapFastest = lapPaces.length > 0 ? Math.min(...lapPaces) : 240;
  const lapSlowest = lapPaces.length > 0 ? Math.max(...lapPaces) : 420;
  const lapSpan = Math.max(15, lapSlowest - lapFastest);
  const lapsHaveTargets = mergedGarminLaps.laps.some(
    (l) =>
      (l.targetPaceLowSecPerKm !== null && l.targetPaceHighSecPerKm !== null) ||
      (l.targetHrLowBpm !== null && l.targetHrHighBpm !== null),
  );
  const hasMultipleLapTypes = mergedGarminLaps.laps.some(
    (l) => l.intensityType !== "active" && l.intensityType !== "other",
  );

  const workoutProgramName =
    workout.structured_workout?.workout_name ??
    intervalAnalysis?.workoutName ??
    workout.title ??
    null;

  return (
    <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      {/* Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Repeat className="h-4 w-4 text-rose-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isIt ? "Split & Intervalli" : "Splits & Intervals"}
          </h3>
          {intervalAnalysis && (
            <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-rose-700 dark:text-rose-300">
              {intervalAnalysis.summaryLabel}
            </span>
          )}
          {intervalAnalysis && !intervalAnalysis.isUniformStructure && (
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
              {isIt ? "Misto / Piramide" : "Mixed / Pyramid"}
            </span>
          )}
          <MetricTooltip
            copy={
              activeMode === "intervals"
                ? dict.tooltips.interval_detection
                : dict.tooltips.pacing_strategy
            }
            labels={tooltipLabels}
          />
        </div>

        <div
          role="tablist"
          aria-label={isIt ? "Modalità split" : "Split view mode"}
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-xs"
        >
          {hasIntervalsMode && (
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "intervals"}
              onClick={() => setMode("intervals")}
              className={`min-h-9 rounded px-2.5 font-medium transition ${
                activeMode === "intervals"
                  ? "bg-[var(--bg-surface)] text-indigo-600 shadow-xs dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {workout.structured_workout
                ? isIt
                  ? "Programma"
                  : "Program"
                : isIt
                  ? "Intervalli"
                  : "Intervals"}
            </button>
          )}
          {hasKmMode && (
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "km"}
              onClick={() => setMode("km")}
              className={`min-h-9 rounded px-2.5 font-medium transition ${
                activeMode === "km"
                  ? "bg-[var(--bg-surface)] text-indigo-600 shadow-xs dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isIt ? "Split 1 km" : "1 km Splits"}
            </button>
          )}
          {hasLapsMode && (
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "laps"}
              onClick={() => setMode("laps")}
              className={`min-h-9 rounded px-2.5 font-medium transition ${
                activeMode === "laps"
                  ? "bg-[var(--bg-surface)] text-indigo-600 shadow-xs dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isIt
                ? `Lap Garmin (${mergedGarminLaps.laps.length})`
                : `Garmin Laps (${mergedGarminLaps.laps.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Mode 1: Program / Intervals */}
      {activeMode === "intervals" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {workoutProgramName && (
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                  {workoutProgramName}
                </span>
              )}
              {intervalAnalysis && (
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  {sourceBadgeLabel(intervalAnalysis.source, isIt)}
                </span>
              )}
            </div>

            {hasNonWorkRows && (
              <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowAllSteps(true)}
                  className={`min-h-8 rounded px-2 font-medium transition ${
                    showAllSteps
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {isIt
                    ? `Programma (${sessionRows.length})`
                    : `Full program (${sessionRows.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllSteps(false)}
                  className={`min-h-8 rounded px-2 font-medium transition ${
                    !showAllSteps
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {isIt ? `Solo lavoro (${workOnlyRows.length})` : `Work only (${workOnlyRows.length})`}
                </button>
              </div>
            )}
          </div>

          {intervalAnalysis && (
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                <div className="text-[var(--text-muted)]">
                  {isIt ? "Passo Medio Lavoro" : "Avg Work Pace"}
                </div>
                <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {formatPaceSecPerKm(intervalAnalysis.avgWorkPaceSecPerKm)}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {intervalAnalysis.fastestWorkPaceSecPerKm !== null
                    ? `${isIt ? "Picco" : "Best"} ${formatPaceSecPerKm(intervalAnalysis.fastestWorkPaceSecPerKm)}`
                    : "—"}
                </div>
              </div>

              {intervalAnalysis.targetCompliancePct !== null ? (
                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                  <div className="text-[var(--text-muted)]">
                    {isIt ? "Aderenza Target" : "Target Hit"}
                  </div>
                  <div
                    className={`mt-0.5 text-base font-bold tabular-nums ${
                      intervalAnalysis.targetCompliancePct >= 80
                        ? "text-emerald-600 dark:text-emerald-400"
                        : intervalAnalysis.targetCompliancePct >= 50
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {intervalAnalysis.targetCompliancePct}%
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {inTargetCount}/{intervalAnalysis.targetEvaluatedCount} in target
                  </div>
                </div>
              ) : (
                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                  <div className="text-[var(--text-muted)]">
                    {isIt ? "Tenuta (Fade)" : "Pace Fade"}
                  </div>
                  <div
                    className={`mt-0.5 text-base font-bold tabular-nums ${
                      intervalAnalysis.paceFadePct === null
                        ? "text-[var(--text-primary)]"
                        : intervalAnalysis.paceFadePct <= 1.5
                          ? "text-emerald-600 dark:text-emerald-400"
                          : intervalAnalysis.paceFadePct <= 4.0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {intervalAnalysis.paceFadePct !== null
                      ? `${intervalAnalysis.paceFadePct > 0 ? "+" : ""}${intervalAnalysis.paceFadePct}%`
                      : "N/A"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {intervalAnalysis.paceFadePct !== null
                      ? intervalAnalysis.paceFadePct <= 0
                        ? isIt
                          ? "Chiusura in progressione"
                          : "Negative / strong finish"
                        : intervalAnalysis.paceFadePct <= 2.5
                          ? isIt
                            ? "Ritmo costante"
                            : "Consistent splits"
                          : isIt
                            ? "Calo finale"
                            : "Late fade"
                      : !intervalAnalysis.isUniformStructure
                        ? isIt
                          ? "Frazioni variabili"
                          : "Variable rep lengths"
                        : "—"}
                  </div>
                </div>
              )}

              <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                <div className="text-[var(--text-muted)]">
                  {isIt ? "FC Media Lavoro" : "Avg Work HR"}
                </div>
                <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {intervalAnalysis.avgWorkHrBpm !== null
                    ? `${intervalAnalysis.avgWorkHrBpm} bpm`
                    : "—"}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {(intervalAnalysis.totalWorkDistance_m / 1000).toFixed(2)} km ·{" "}
                  {formatDuration(intervalAnalysis.totalWorkDuration_sec)}
                </div>
              </div>

              <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                <div className="text-[var(--text-muted)]">
                  {isIt ? "Recupero FC (60s)" : "HR Recovery (60s)"}
                </div>
                <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {intervalAnalysis.avgHrr60Bpm !== null
                    ? `-${intervalAnalysis.avgHrr60Bpm} bpm`
                    : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  {intervalAnalysis.avgHrr60Bpm !== null
                    ? isIt
                      ? "Media post-ripetuta"
                      : "Post-rep avg drop"
                    : isIt
                      ? "Richiede stream FC 1Hz"
                      : "Needs 1Hz HR stream"}
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-1.5 pr-2 font-medium">{showAllSteps ? (isIt ? "Fase" : "Step") : "#"}</th>
                  <th className="py-1.5 pr-2 font-medium">{isIt ? "Dist." : "Dist."}</th>
                  <th className="py-1.5 pr-2 font-medium">{isIt ? "Durata" : "Time"}</th>
                  <th className="py-1.5 pr-2 font-medium">{isIt ? "Passo" : "Pace"}</th>
                  <th className="w-24 py-1.5 pr-3 font-medium">
                    {isIt ? "Vel. rel." : "Pace Bar"}
                  </th>
                  {sessionHasTargets && (
                    <th className="py-1.5 pr-2 font-medium">{isIt ? "Target" : "Target"}</th>
                  )}
                  <th className="py-1.5 pr-2 font-medium">
                    {isIt ? "FC (Med/Max)" : "HR (Avg/Max)"}
                  </th>
                  {!showAllSteps && (
                    <th className="py-1.5 pr-2 font-medium">{isIt ? "Rec." : "Rest"}</th>
                  )}
                  {!showAllSteps && <th className="py-1.5 font-medium">HRR 60s</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {displayedSessionRows.map((row) => {
                  const targetText = sessionHasTargets
                    ? formatTargetBadgeText({
                        targetPaceLowSecPerKm: row.targetPaceLowSecPerKm,
                        targetPaceHighSecPerKm: row.targetPaceHighSecPerKm,
                        targetHrLowBpm: row.targetHrLowBpm,
                        targetHrHighBpm: row.targetHrHighBpm,
                      })
                    : null;
                  const badge = sessionHasTargets
                    ? complianceBadge(row.targetCompliance, isIt)
                    : null;
                  const phase = intensityPhaseBadge(row.intensityType, isIt);
                  const speedRatio = computePaceBarPct(
                    row.paceSecPerKm,
                    intervalFastest,
                    intervalSpan,
                  );
                  const rowLabel = row.repNumber !== null ? `#${row.repNumber}` : phase.label;
                  const active = isRowHighlighted(row.startOffsetSec, row.endOffsetSec);

                  return (
                    <tr
                      key={row.stepIndex}
                      onClick={() =>
                        toggleHighlight(row.startOffsetSec, row.endOffsetSec, rowLabel)
                      }
                      className={`text-[var(--text-primary)] transition ${
                        canHighlightTimeline ? "cursor-pointer hover:bg-[var(--bg-surface-muted)]" : ""
                      } ${active ? "bg-indigo-500/10" : ""}`}
                    >
                      <td className="py-1.5 pr-2 font-semibold">
                        {showAllSteps ? (
                          <span
                            className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${phase.className}`}
                          >
                            {row.repNumber !== null ? `${phase.label} ${row.repNumber}` : phase.label}
                          </span>
                        ) : (
                          row.repNumber ?? row.stepIndex
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <div>{row.distance_m} m</div>
                        {row.stepName && (
                          <div className="max-w-[140px] truncate text-[10px] text-[var(--text-muted)]">
                            {row.stepName}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">{formatDuration(row.duration_sec)}</td>
                      <td className="py-1.5 pr-2 font-semibold">
                        {formatPaceSecPerKm(row.paceSecPerKm)}
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[var(--bg-surface-muted)]">
                          <div
                            className={
                              row.isWorkRep ? "h-full bg-rose-500/85" : "h-full bg-sky-500/60"
                            }
                            style={{ width: `${speedRatio}%` }}
                          />
                        </div>
                      </td>
                      {sessionHasTargets && (
                        <td className="py-1.5 pr-2">
                          {targetText ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                                {targetText}
                              </span>
                              {badge && (
                                <span
                                  className={`rounded border px-1 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-1.5 pr-2 text-[var(--text-secondary)]">
                        {row.avgHrBpm ?? "—"} / {row.maxHrBpm ?? "—"}
                      </td>
                      {!showAllSteps && (
                        <td className="py-1.5 pr-2 text-[var(--text-muted)]">
                          {row.recoveryDurationSec !== null
                            ? formatDuration(row.recoveryDurationSec)
                            : "—"}
                        </td>
                      )}
                      {!showAllSteps && (
                        <td className="py-1.5 text-emerald-600 dark:text-emerald-400">
                          {row.hrr60Bpm !== null ? `-${row.hrr60Bpm} bpm` : "—"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Mode 2: 1 km Splits from 1Hz Stream (with Duration & GAP) */}
      {activeMode === "km" && oneKmAnalysis && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              {oneKmAnalysis.splitStrategy && oneKmAnalysis.splitDiffSecPerKm !== null && (
                <span
                  className={`rounded-md px-2 py-0.5 font-semibold ${strategyBadgeClass(oneKmAnalysis.splitStrategy)}`}
                >
                  {strategyLabel(oneKmAnalysis.splitStrategy, oneKmAnalysis.splitDiffSecPerKm)}
                </span>
              )}
              {oneKmAnalysis.paceConsistencyPct !== null && (
                <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)]">
                  {isIt ? "Regolarità" : "Consistency"}:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {oneKmAnalysis.paceConsistencyPct}%
                  </strong>
                </span>
              )}
            </div>
            {oneKmAnalysis.avgPaceSecPerKm !== null && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {isIt ? "Media:" : "Avg:"} {formatPaceSecPerKm(oneKmAnalysis.avgPaceSecPerKm)}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-2">Km</th>
                  <th className="py-2 pr-2">{isIt ? "Dist." : "Dist."}</th>
                  <th className="py-2 pr-2">{isIt ? "Durata" : "Time"}</th>
                  <th className="py-2 pr-3">{isIt ? "Passo" : "Pace"}</th>
                  <th className="py-2 pr-2">GAP</th>
                  <th className="w-28 py-2 pr-3">{isIt ? "Vel. rel." : "Pace Bar"}</th>
                  <th className="py-2 pr-2">Avg / Max HR</th>
                  <th className="py-2 pr-2">Cad</th>
                  <th className="py-2 text-right">+Elev</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                {oneKmAnalysis.splits.map((sp) => {
                  const speedRatio = computePaceBarPct(sp.paceSecPerKm, kmFastest, kmSpan);
                  const active = isRowHighlighted(sp.startOffsetSec, sp.endOffsetSec);
                  return (
                    <tr
                      key={sp.kmIndex}
                      onClick={() =>
                        toggleHighlight(sp.startOffsetSec, sp.endOffsetSec, `Km ${sp.kmIndex}`)
                      }
                      className={`cursor-pointer transition hover:bg-[var(--bg-surface-muted)] ${
                        active ? "bg-indigo-500/10" : ""
                      }`}
                    >
                      <td className="py-2 pr-2 font-medium text-[var(--text-primary)]">
                        <span className="inline-flex items-center gap-1">
                          <span>{sp.kmIndex}</span>
                          {sp.isBestSplit && (
                            <Award className="h-3.5 w-3.5 text-amber-500" aria-label="Fastest km" />
                          )}
                        </span>
                      </td>
                      <td className="py-2 pr-2">{sp.distanceKm.toFixed(2)} km</td>
                      <td className="py-2 pr-2">{formatDuration(sp.durationSec)}</td>
                      <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">
                        {formatPaceSecPerKm(sp.paceSecPerKm)}
                      </td>
                      <td className="py-2 pr-2 text-[var(--text-primary)]">
                        {sp.gapSecPerKm !== null
                          ? formatPaceSecPerKm(sp.gapSecPerKm).replace(" /km", "")
                          : "—"}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[var(--bg-surface-muted)]">
                          <div
                            className={
                              sp.isBestSplit ? "h-full bg-amber-500" : "h-full bg-indigo-500/85"
                            }
                            style={{ width: `${speedRatio}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        {sp.avgHrBpm ?? "—"}
                        {sp.maxHrBpm ? ` / ${sp.maxHrBpm}` : ""}
                      </td>
                      <td className="py-2 pr-2">{sp.cadenceSpm ?? "—"}</td>
                      <td className="py-2 text-right">
                        {sp.elevationGainM !== null ? `+${Math.round(sp.elevationGainM)}m` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Mode 3: Merged Garmin Program Laps */}
      {activeMode === "laps" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              {mergedGarminLaps.splitStrategy && mergedGarminLaps.splitDiffSecPerKm !== null && (
                <span
                  className={`rounded-md px-2 py-0.5 font-semibold ${strategyBadgeClass(mergedGarminLaps.splitStrategy)}`}
                >
                  {strategyLabel(mergedGarminLaps.splitStrategy, mergedGarminLaps.splitDiffSecPerKm)}
                </span>
              )}
              {mergedGarminLaps.paceConsistencyPct !== null && (
                <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)]">
                  {isIt ? "Regolarità" : "Consistency"}:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {mergedGarminLaps.paceConsistencyPct}%
                  </strong>
                </span>
              )}
            </div>
            {workoutProgramName && (
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                {workoutProgramName}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-2">{hasMultipleLapTypes ? (isIt ? "Fase" : "Step") : "#"}</th>
                  <th className="py-2 pr-2">{isIt ? "Dist." : "Dist."}</th>
                  <th className="py-2 pr-2">{isIt ? "Durata" : "Time"}</th>
                  <th className="py-2 pr-3">{isIt ? "Passo" : "Pace"}</th>
                  <th className="w-28 py-2 pr-3">{isIt ? "Vel. rel." : "Pace Bar"}</th>
                  {lapsHaveTargets && <th className="py-2 pr-2">Target</th>}
                  <th className="py-2 pr-2">Avg / Max HR</th>
                  <th className="py-2 pr-2">Cad</th>
                  <th className="py-2 text-right">+Elev</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                {mergedGarminLaps.laps.map((sp) => {
                  const speedRatio = computePaceBarPct(sp.paceSecPerKm, lapFastest, lapSpan);
                  const phase = intensityPhaseBadge(sp.intensityType, isIt);
                  const targetText = lapsHaveTargets
                    ? formatTargetBadgeText({
                        targetPaceLowSecPerKm: sp.targetPaceLowSecPerKm,
                        targetPaceHighSecPerKm: sp.targetPaceHighSecPerKm,
                        targetHrLowBpm: sp.targetHrLowBpm,
                        targetHrHighBpm: sp.targetHrHighBpm,
                      })
                    : null;
                  const badge = lapsHaveTargets
                    ? complianceBadge(sp.targetCompliance, isIt)
                    : null;
                  const active = isRowHighlighted(sp.startOffsetSec, sp.endOffsetSec);

                  return (
                    <tr
                      key={sp.lapIndex}
                      onClick={() =>
                        toggleHighlight(
                          sp.startOffsetSec,
                          sp.endOffsetSec,
                          `Lap ${sp.lapIndex + 1}`,
                        )
                      }
                      className={`transition ${
                        canHighlightTimeline ? "cursor-pointer hover:bg-[var(--bg-surface-muted)]" : ""
                      } ${active ? "bg-indigo-500/10" : ""}`}
                    >
                      <td className="py-2 pr-2 font-medium text-[var(--text-primary)]">
                        <span className="inline-flex items-center gap-1">
                          {hasMultipleLapTypes ? (
                            <span
                              className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${phase.className}`}
                            >
                              {sp.lapIndex + 1} · {phase.label}
                            </span>
                          ) : (
                            <span>{sp.lapIndex + 1}</span>
                          )}
                          {sp.isBestLap && (
                            <Award
                              className="h-3.5 w-3.5 text-amber-500"
                              aria-label="Fastest lap"
                            />
                          )}
                        </span>
                      </td>
                      <td className="py-2 pr-2">
                        <div>{sp.distanceKm.toFixed(2)} km</div>
                        {(sp.stepName || sp.mergedLapCount > 1) && (
                          <div className="max-w-[140px] truncate text-[10px] text-[var(--text-muted)]">
                            {sp.stepName ?? ""}
                            {sp.stepName && sp.mergedLapCount > 1 ? " · " : ""}
                            {sp.mergedLapCount > 1 ? `${sp.mergedLapCount} auto-lap` : ""}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-2">{formatDuration(sp.durationSec)}</td>
                      <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">
                        {formatPaceSecPerKm(sp.paceSecPerKm)}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[var(--bg-surface-muted)]">
                          <div
                            className={
                              sp.isBestLap ? "h-full bg-amber-500" : "h-full bg-indigo-500/85"
                            }
                            style={{ width: `${speedRatio}%` }}
                          />
                        </div>
                      </td>
                      {lapsHaveTargets && (
                        <td className="py-2 pr-2">
                          {targetText ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                                {targetText}
                              </span>
                              {badge && (
                                <span
                                  className={`rounded border px-1 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      )}
                      <td className="py-2 pr-2">
                        {sp.avgHrBpm ?? "—"}
                        {sp.maxHrBpm ? ` / ${sp.maxHrBpm}` : ""}
                      </td>
                      <td className="py-2 pr-2">{sp.cadenceSpm ?? "—"}</td>
                      <td className="py-2 text-right">
                        {sp.elevationGainM !== null ? `+${Math.round(sp.elevationGainM)}m` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canHighlightTimeline && (
        <p className="text-[11px] text-[var(--text-muted)]">
          {isIt
            ? "Suggerimento: tocca una riga della tabella per evidenziare la frazione sul grafico sopra."
            : "Tip: click any row to highlight that segment on the telemetry chart above."}
        </p>
      )}
    </article>
  );
}
