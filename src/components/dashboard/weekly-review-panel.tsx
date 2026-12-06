"use client";

import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { formatDuration } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { WeeklyReviewSummary } from "@/domain/analytics/weekly-review-goals";

interface WeeklyReviewPanelProps {
  readonly reviews: readonly WeeklyReviewSummary[];
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

function formatWeekSpan(weekStart: string, weekEnd: string): string {
  const s = `${weekStart.slice(8, 10)}/${weekStart.slice(5, 7)}`;
  const e = `${weekEnd.slice(8, 10)}/${weekEnd.slice(5, 7)}`;
  return `${s} – ${e}`;
}

function formatSignedDelta(
  value: number | null,
  unit: string,
  positiveGood = true,
): { text: string; colorCls: string } | null {
  if (value === null) return null;
  const sign = value > 0 ? "+" : "";
  const isNeutral = value === 0;
  const isFavorable = positiveGood ? value > 0 : value < 0;
  const colorCls = isNeutral
    ? "text-[var(--text-muted)]"
    : isFavorable
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-amber-600 dark:text-amber-400";
  return { text: `${sign}${value}${unit}`, colorCls };
}

export function WeeklyReviewPanel({
  reviews,
  locale,
  dict,
}: WeeklyReviewPanelProps) {
  const isIt = locale === "it";
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (reviews.length === 0) return null;

  const clampedIdx = Math.min(selectedIdx, reviews.length - 1);
  const week = reviews[clampedIdx];
  if (!week) return null;

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const canGoOlder = clampedIdx < reviews.length - 1;
  const canGoNewer = clampedIdx > 0;

  const distDelta = formatSignedDelta(week.vsPrevWeek.runDistanceDeltaPct, "%");
  const trimpDelta = formatSignedDelta(week.vsPrevWeek.trimpDeltaPct, "%");
  const sleepDelta = formatSignedDelta(week.vsPrevWeek.sleepDeltaMin, "m");
  const hrvDelta = formatSignedDelta(week.vsPrevWeek.hrvDeltaPct, "%");
  const weightDelta =
    week.vsPrevWeek.weightDeltaKg !== null
      ? {
          text: `${week.vsPrevWeek.weightDeltaKg > 0 ? "+" : ""}${week.vsPrevWeek.weightDeltaKg} kg`,
          colorCls: "text-[var(--text-muted)]",
        }
      : null;

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <CalendarRange className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>{isIt ? "Weekly Review (Lun–Dom)" : "Weekly Review (Mon–Sun)"}</span>
          <MetricTooltip copy={dict.tooltips.weekly_review} labels={tooltipLabels} />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5">
          <button
            type="button"
            disabled={!canGoOlder}
            onClick={() => setSelectedIdx((prev) => Math.min(reviews.length - 1, prev + 1))}
            aria-label={isIt ? "Settimana precedente" : "Previous week"}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="px-2 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {formatWeekSpan(week.weekStart, week.weekEnd)}
            {clampedIdx === 0 ? ` · ${isIt ? "Attuale" : "Latest"}` : ""}
          </span>
          <button
            type="button"
            disabled={!canGoNewer}
            onClick={() => setSelectedIdx((prev) => Math.max(0, prev - 1))}
            aria-label={isIt ? "Settimana successiva" : "Next week"}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Corsa" : "Running"}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-base font-bold text-[var(--text-primary)]">
              {week.runDistanceKm} km
            </span>
            {distDelta && (
              <span className={`text-[11px] font-semibold ${distDelta.colorCls}`}>
                {distDelta.text}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {week.runCount} {isIt ? "uscite" : "runs"}
            {week.avgRunEf !== null ? ` · EF ${week.avgRunEf}` : ""}
          </div>
          {week.polarizedLowPct !== null && (
            <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
              <div
                style={{ width: `${week.polarizedLowPct}%` }}
                className="bg-emerald-500"
                title={`Z1-Z2: ${week.polarizedLowPct}%`}
              />
              <div
                style={{ width: `${week.polarizedModPct ?? 0}%` }}
                className="bg-amber-400"
                title={`Z3: ${week.polarizedModPct ?? 0}%`}
              />
              <div
                style={{ width: `${week.polarizedHighPct ?? 0}%` }}
                className="bg-rose-500"
                title={`Z4-Z5: ${week.polarizedHighPct ?? 0}%`}
              />
            </div>
          )}
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Carico & Pesi" : "Load & Lifting"}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-base font-bold text-[var(--text-primary)]">
              {week.totalTrimp} TRIMP
            </span>
            {trimpDelta && (
              <span className={`text-[11px] font-semibold ${trimpDelta.colorCls}`}>
                {trimpDelta.text}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {week.liftingCount > 0
              ? `${week.strengthVolumeKg.toLocaleString()} kg (${week.liftingCount}x)`
              : isIt
                ? `${week.workoutCount} sessioni tot.`
                : `${week.workoutCount} total sessions`}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Sonno Medio" : "Avg Sleep"}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-base font-bold text-[var(--text-primary)]">
              {week.avgSleepSec !== null ? formatDuration(week.avgSleepSec) : "—"}
            </span>
            {sleepDelta && (
              <span className={`text-[11px] font-semibold ${sleepDelta.colorCls}`}>
                {sleepDelta.text}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {week.avgSleepScore !== null
              ? `Score ${week.avgSleepScore} (${week.sleepNightsCount}n)`
              : `${week.sleepNightsCount} ${isIt ? "notti" : "nights"}`}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">HRV & RHR</div>
          <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-base font-bold text-[var(--text-primary)]">
              {week.avgHrvMs !== null ? `${week.avgHrvMs} ms` : "—"}
            </span>
            {hrvDelta && (
              <span className={`text-[11px] font-semibold ${hrvDelta.colorCls}`}>
                {hrvDelta.text}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            RHR {week.avgRhrBpm !== null ? `${week.avgRhrBpm} bpm` : "—"}
            {week.avgBodyBatteryWake !== null ? ` · BB ${week.avgBodyBatteryWake}` : ""}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Peso Medio" : "Avg Weight"}
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-base font-bold text-[var(--text-primary)]">
              {week.avgBodyMassKg !== null ? `${week.avgBodyMassKg} kg` : "—"}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {weightDelta
              ? `${weightDelta.text} ${isIt ? "vs sett. prec." : "vs prev wk"}`
              : isIt
                ? "Media Lun–Dom"
                : "Mon–Sun mean"}
          </div>
        </div>
      </div>
    </article>
  );
}
