"use client";

import { Activity, Award, Flame, Timer } from "lucide-react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { RacePredictionsSummary } from "@/domain/analytics/running-advanced";
import type {
  AerobicDriftSummary,
  RunningBenchmarks,
  WeeklyRunningSummary,
} from "@/domain/analytics/running-insights";

function formatPace(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "—";
  const rounded = Math.round(secPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, "0")} /km`;
}

function formatRaceDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface RunningInsightsCardsProps {
  readonly weeklySummary: WeeklyRunningSummary;
  readonly driftSummary: AerobicDriftSummary;
  readonly benchmarks: RunningBenchmarks;
  readonly racePredictions?: RacePredictionsSummary | null | undefined;
  readonly garminPredictions?: {
    readonly pred5kSec: number | null;
    readonly pred10kSec: number | null;
    readonly predHalfSec: number | null;
    readonly predMarathonSec: number | null;
    readonly lthrBpm: number | null;
    readonly lthrPaceSecPerKm: number | null;
  } | null | undefined;
  readonly locale?: Locale | undefined;
  readonly dict: UiDictionary;
}

export function RunningInsightsCards({
  weeklySummary,
  driftSummary,
  benchmarks,
  racePredictions,
  garminPredictions,
  locale = "en",
  dict,
}: RunningInsightsCardsProps) {
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const maxWeekKm = Math.max(1, ...weeklySummary.weeks.map((w) => w.distanceKm));

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Flame className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {dict.labels.weeklyVolume}
            </h3>
            <MetricTooltip copy={dict.tooltips.polarized_mix} labels={tooltipLabels} />
          </div>
          <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {weeklySummary.totalDistanceKm} km · {weeklySummary.totalRuns} runs
          </span>
        </div>

        {weeklySummary.weeks.length > 0 ? (
          <div className="mt-3 space-y-3">
            <div className="flex h-24 items-end gap-1.5">
              {weeklySummary.weeks.map((wk) => {
                const heightPct = Math.max(8, Math.round((wk.distanceKm / maxWeekKm) * 100));
                return (
                  <div
                    key={wk.weekStart}
                    className="flex flex-1 flex-col items-center gap-1"
                    title={`${wk.weekStart}: ${wk.distanceKm} km (${wk.runCount} runs)`}
                  >
                    <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                      {wk.distanceKm}
                    </span>
                    <div
                      className="w-full rounded-t-sm bg-indigo-600/85 dark:bg-indigo-400/80"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                      {wk.weekStart.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>

            {weeklySummary.polarizedMix && (
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                <div className="flex h-2.5 w-full overflow-hidden rounded-sm bg-[var(--bg-surface-muted)]">
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${weeklySummary.polarizedMix.lowPct}%` }}
                  />
                  <div
                    className="bg-amber-500"
                    style={{ width: `${weeklySummary.polarizedMix.moderatePct}%` }}
                  />
                  <div
                    className="bg-rose-500"
                    style={{ width: `${weeklySummary.polarizedMix.highPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-2 tabular-nums text-[var(--text-secondary)]">
                  <span>Z1–Z2: {weeklySummary.polarizedMix.lowPct}%</span>
                  <span>Z3: {weeklySummary.polarizedMix.moderatePct}%</span>
                  <span>Z4–Z5: {weeklySummary.polarizedMix.highPct}%</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-2 text-xs text-[var(--text-muted)]">No running sessions loaded yet.</p>
        )}
      </article>

      <div className="grid gap-3">
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5">
            <Activity
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {dict.labels.aerobicDecoupling}
            </h3>
            <MetricTooltip copy={dict.tooltips.aerobic_decoupling} labels={tooltipLabels} />
          </div>

          {driftSummary.sampleCount > 0 ? (
            <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <span className="text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  {driftSummary.avgDriftPct}%
                </span>
                <span className="ml-2 text-xs text-[var(--text-muted)]">
                  avg drift ({driftSummary.sampleCount} runs ≥ 30m)
                </span>
              </div>
              <span
                className={`rounded-md px-2 py-1 text-xs font-semibold ${
                  driftSummary.isWellCoupled
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                }`}
              >
                {driftSummary.isWellCoupled ? "Coupled (< 5%)" : "Drift (> 5%)"}
              </span>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Needs running sessions ≥ 30 min with ≥ 2 HR+pace laps.
            </p>
          )}
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5">
            <Award className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {dict.labels.runningMilestones}
            </h3>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">Longest</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {benchmarks.longestRunKm !== null ? `${benchmarks.longestRunKm} km` : "—"}
              </div>
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">Best ≥5k</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {formatPace(benchmarks.fastest5kPaceSecPerKm)}
              </div>
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">Best ≥10k</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {formatPace(benchmarks.fastest10kPaceSecPerKm)}
              </div>
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">Cadence</div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {benchmarks.avgCadenceSpm !== null ? `${benchmarks.avgCadenceSpm} spm` : "—"}
              </div>
            </div>
          </div>
        </article>
      </div>

      {(racePredictions ||
        (garminPredictions &&
          (garminPredictions.pred5kSec !== null || garminPredictions.lthrBpm !== null))) && (
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Timer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                {dict.labels.racePredictionsTitle}
              </h3>
              <MetricTooltip copy={dict.tooltips.race_predictions} labels={tooltipLabels} />
            </div>
            {racePredictions && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {racePredictions.source === "5k_benchmark"
                  ? "5K"
                  : racePredictions.source === "10k_benchmark"
                    ? "10K"
                    : "VO2max"}
              </span>
            )}
          </div>

          {racePredictions && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {racePredictions.predictions.map((pred) => (
                  <div
                    key={pred.distanceLabel}
                    className="rounded-md bg-[var(--bg-surface-muted)] p-2.5"
                  >
                    <div className="text-[var(--text-muted)]">{pred.distanceLabel}</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                      {formatRaceDuration(pred.predictedTimeSec)}
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatPace(pred.predictedPaceSecPerKm)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2.5 text-xs tabular-nums text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-primary)]">
                  {dict.labels.trainingPacesLabel}:
                </span>
                <span>
                  {locale === "it" ? "Lento" : "Easy"}:{" "}
                  <strong>{formatPace(racePredictions.trainingPaces.easyPaceSecPerKm)}</strong>
                </span>
                <span>
                  {locale === "it" ? "Medio" : "Tempo"}:{" "}
                  <strong>{formatPace(racePredictions.trainingPaces.tempoPaceSecPerKm)}</strong>
                </span>
                <span>
                  {locale === "it" ? "Soglia" : "Threshold"}:{" "}
                  <strong>{formatPace(racePredictions.trainingPaces.thresholdPaceSecPerKm)}</strong>
                </span>
              </div>
            </>
          )}

          {garminPredictions &&
            (garminPredictions.pred5kSec !== null || garminPredictions.lthrBpm !== null) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                <span className="font-semibold text-[var(--text-secondary)]">Garmin Connect:</span>
                {garminPredictions.pred5kSec !== null && (
                  <span>5K {formatRaceDuration(garminPredictions.pred5kSec)}</span>
                )}
                {garminPredictions.pred10kSec !== null && (
                  <span>10K {formatRaceDuration(garminPredictions.pred10kSec)}</span>
                )}
                {garminPredictions.predHalfSec !== null && (
                  <span>HM {formatRaceDuration(garminPredictions.predHalfSec)}</span>
                )}
                {garminPredictions.predMarathonSec !== null && (
                  <span>M {formatRaceDuration(garminPredictions.predMarathonSec)}</span>
                )}
                {garminPredictions.lthrBpm !== null && (
                  <span>
                    LTHR {garminPredictions.lthrBpm} bpm
                    {garminPredictions.lthrPaceSecPerKm !== null
                      ? ` (${formatPace(garminPredictions.lthrPaceSecPerKm)})`
                      : ""}
                  </span>
                )}
              </div>
            )}
        </article>
      )}
    </div>
  );
}
