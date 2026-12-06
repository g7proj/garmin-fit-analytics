"use client";

import { Activity, Dumbbell, HeartPulse, MoonStar } from "lucide-react";
import { SleepStagesBar } from "@/components/dashboard/biometrics-charts";
import {
  BodyCompositionCard,
  CorrelationDivergingBars,
  DailyActionBriefBanner,
} from "@/components/dashboard/overview-widgets";
import { RunningInsightsCards } from "@/components/dashboard/running-insights-cards";
import type { RunningWorkoutItem } from "@/components/dashboard/running-tab-view";
import { TrainingGoalCard } from "@/components/dashboard/training-goal-card";
import { WeeklyReviewPanel } from "@/components/dashboard/weekly-review-panel";
import {
  type ProfileDefaults,
  ZoneCalibrationCard,
} from "@/components/dashboard/zone-calibration-card";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { buildPerformanceTrajectories, buildRecoveryCorrelationSummary } from "@/domain/analytics/correlation-forecast";
import type { buildHybridAnalyticsSnapshot } from "@/domain/analytics/hybrid-readiness";
import type { buildBodyCompositionSummary, buildDailyActionBrief } from "@/domain/analytics/overview-insights";
import type { predictRaceTimes } from "@/domain/analytics/running-advanced";
import type {
  buildAerobicDriftSummary,
  buildRunningBenchmarks,
  buildWeeklyRunningSummary,
} from "@/domain/analytics/running-insights";
import type {
  ActiveGoalEvaluation,
  TrainingGoalDto,
  WeeklyReviewSummary,
} from "@/domain/analytics/weekly-review-goals";
import type { buildHrZoneCalibration } from "@/domain/analytics/zone-calibration";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { summarizeBiometricWindow } from "@/domain/biometrics/trends";

interface TodayTabViewProps {
  readonly hybridSnapshot: ReturnType<typeof buildHybridAnalyticsSnapshot>;
  readonly dailyActionBrief: ReturnType<typeof buildDailyActionBrief>;
  readonly latestSleep: ParsedSleepRecordDto | null;
  readonly latestBio: ParsedDailyBiometricDto | null;
  readonly latestWorkout: RunningWorkoutItem | null;
  readonly liftingWorkouts: readonly RunningWorkoutItem[];
  readonly windowSummary: ReturnType<typeof summarizeBiometricWindow>;
  readonly trendWindow: 7 | 30;
  readonly recoveryCorrelations: ReturnType<typeof buildRecoveryCorrelationSummary>;
  readonly trajectories: ReturnType<typeof buildPerformanceTrajectories>;
  readonly zoneCalibration: ReturnType<typeof buildHrZoneCalibration>;
  readonly isAuthenticatedDb: boolean;
  readonly profileHr: ProfileDefaults;
  readonly onProfileSaved: (nextMaxHr: number | null, nextRestHr: number | null) => void;
  readonly weeklyRunning: ReturnType<typeof buildWeeklyRunningSummary>;
  readonly aerobicDrift: ReturnType<typeof buildAerobicDriftSummary>;
  readonly runningBenchmarks: ReturnType<typeof buildRunningBenchmarks>;
  readonly racePredictions: ReturnType<typeof predictRaceTimes> | null;
  readonly latestBioWithGarminPreds: ParsedDailyBiometricDto | null;
  readonly bodyComposition: ReturnType<typeof buildBodyCompositionSummary>;
  readonly weeklyReviews: readonly WeeklyReviewSummary[];
  readonly trainingGoals: readonly TrainingGoalDto[];
  readonly activeGoalEvaluation: ActiveGoalEvaluation | null;
  readonly onGoalsChanged: (nextGoals: TrainingGoalDto[]) => void;
  readonly onOpenComposition?: (() => void) | undefined;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

export function TodayTabView({
  hybridSnapshot,
  dailyActionBrief,
  latestSleep,
  latestBio,
  latestWorkout,
  liftingWorkouts,
  windowSummary,
  trendWindow,
  recoveryCorrelations,
  trajectories,
  zoneCalibration,
  isAuthenticatedDb,
  profileHr,
  onProfileSaved,
  weeklyRunning,
  aerobicDrift,
  runningBenchmarks,
  racePredictions,
  latestBioWithGarminPreds,
  bodyComposition,
  weeklyReviews,
  trainingGoals,
  activeGoalEvaluation,
  onGoalsChanged,
  onOpenComposition,
  locale,
  dict,
}: TodayTabViewProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  return (
    <section className="space-y-4">
      <article className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            <span>{dict.labels.todayReadiness}</span>
            <MetricTooltip copy={dict.tooltips.hybrid_readiness} labels={tooltipLabels} />
          </div>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold tabular-nums text-[var(--text-primary)]">
              {hybridSnapshot.readiness.score ?? "—"}
            </span>
            <span className="text-xs font-semibold uppercase text-emerald-600 dark:text-emerald-300">
              {hybridSnapshot.readiness.band.replace("_", " ")}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {hybridSnapshot.overloadAlert.message}
          </p>
          <DailyActionBriefBanner brief={dailyActionBrief} locale={locale} />
        </div>
        <div className="flex gap-3 text-right text-xs">
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2">
            <div className="flex items-center justify-end gap-1 text-[var(--text-muted)]">
              <span>EWMA ACWR</span>
              <MetricTooltip copy={dict.tooltips.acwr} labels={tooltipLabels} />
            </div>
            <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
              {hybridSnapshot.acwrHybrid.acwr ?? (isIt ? "Avvio (<21g)" : "Cold Start (<21d)")}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2">
            <div className="flex items-center justify-end gap-1 text-[var(--text-muted)]">
              <span>{isIt ? "Carico 7g" : "7d Strain"}</span>
              <MetricTooltip copy={dict.tooltips.trimp} labels={tooltipLabels} />
            </div>
            <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
              {hybridSnapshot.weeklyMonotony.weeklyLoad}
            </div>
          </div>
        </div>
      </article>

      <div
        className={`grid grid-cols-1 gap-3 ${
          liftingWorkouts.length > 0 ? "sm:grid-cols-2" : "sm:grid-cols-3"
        }`}
      >
        <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-sm font-medium text-[var(--text-secondary)]">
              <span>{dict.labels.sleepAndRhr}</span>
              <MetricTooltip copy={dict.tooltips.sleep_duration} labels={tooltipLabels} />
            </div>
            <MoonStar className="h-5 w-5 text-sky-500 dark:text-sky-400" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {latestSleep ? formatDuration(latestSleep.total_sleep_sec) : "—"}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {latestSleep
              ? `${latestSleep.calendar_date} · Score ${latestSleep.sleep_score ?? "—"} (${latestSleep.sleep_quality_qualifier ?? "—"})`
              : isIt
                ? "Carica sleepData.json o un file monitor .fit"
                : "Upload sleepData.json or monitor .fit"}
          </p>
          {latestSleep && <SleepStagesBar sleep={latestSleep} locale={locale} />}
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-sm font-medium text-[var(--text-secondary)]">
              <span>{isIt ? "HRV e FC a riposo" : "HRV & Resting HR"}</span>
              <MetricTooltip copy={dict.tooltips.resting_hr} labels={tooltipLabels} />
            </div>
            <HeartPulse className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {latestBio?.hrv_overnight_avg_ms
              ? `${latestBio.hrv_overnight_avg_ms} ms`
              : latestBio?.resting_hr_bpm
                ? `${latestBio.resting_hr_bpm} bpm`
                : "—"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {latestBio
              ? `${latestBio.calendar_date} · RHR ${latestBio.resting_hr_bpm ?? "—"} bpm · BB Wake ${latestBio.body_battery_wake ?? "—"}`
              : isIt
                ? "Carica UDSFile.json, hrvStatus.json o avvia Sync Garmin"
                : "Upload UDSFile.json, hrvStatus.json, or run Garmin Sync"}
          </p>
          {(windowSummary.avgHrv_ms !== null || windowSummary.avgRestingHr_bpm !== null) && (
            <p className="mt-3 text-xs tabular-nums text-emerald-700 dark:text-emerald-300">
              {trendWindow}
              {isIt ? "g Media RHR:" : "d Avg RHR:"} {windowSummary.avgRestingHr_bpm ?? "—"} bpm
              {windowSummary.avgHrv_ms !== null ? ` · HRV: ${windowSummary.avgHrv_ms} ms` : ""}
            </p>
          )}
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-sm font-medium text-[var(--text-secondary)]">
              <span>{isIt ? "Ultimo allenamento" : "Latest Workout"}</span>
              <MetricTooltip copy={dict.tooltips.trimp} labels={tooltipLabels} />
            </div>
            <Activity className="h-5 w-5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {latestWorkout
              ? latestWorkout.distance_m > 0
                ? `${(latestWorkout.distance_m / 1000).toFixed(2)} km`
                : formatDuration(latestWorkout.moving_duration_sec)
              : "—"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {latestWorkout
              ? `${latestWorkout.sport_category} · ${latestWorkout.local_date} · ${isIt ? "FC media" : "Avg HR"} ${latestWorkout.avg_hr_bpm ?? "—"} bpm · TRIMP ${latestWorkout.trimp_banister ?? "—"}`
              : isIt
                ? "Carica un allenamento .fit, .tcx o .gpx"
                : "Upload a .fit, .tcx, or .gpx workout"}
          </p>
        </article>

        {liftingWorkouts.length > 0 && (
          <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-secondary)]">
                {isIt ? "Volume di forza" : "Strength Volume Load"}
              </span>
              <Dumbbell className="h-5 w-5 text-violet-500 dark:text-violet-400" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {liftingWorkouts[0]
                ? `${liftingWorkouts[0].total_volume_load_kg.toLocaleString()} kg`
                : "—"}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {liftingWorkouts[0]
                ? `${liftingWorkouts[0].total_sets} ${isIt ? "serie" : "sets"} · ${liftingWorkouts[0].total_reps} reps`
                : isIt
                  ? "Nessuna serie di forza nei file caricati"
                  : "No strength/lifting sets in uploaded files"}
            </p>
          </article>
        )}
      </div>

      <TrainingGoalCard
        evaluation={activeGoalEvaluation}
        goals={trainingGoals}
        isAuthenticatedDb={isAuthenticatedDb}
        onGoalsChanged={onGoalsChanged}
        locale={locale}
        dict={dict}
      />

      <WeeklyReviewPanel reviews={weeklyReviews} locale={locale} dict={dict} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            <span>{dict.labels.recoveryCorrelation}</span>
            <MetricTooltip copy={dict.tooltips.recovery_correlation} labels={tooltipLabels} />
          </div>
          {recoveryCorrelations.hasSufficientSamples ? (
            <CorrelationDivergingBars summary={recoveryCorrelations} locale={locale} />
          ) : (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              {isIt
                ? `Campioni accoppiati: ${recoveryCorrelations.sampleCount}/14 richiesti prima di calcolare le correlazioni di Pearson intra-individuali.`
                : `Paired samples: ${recoveryCorrelations.sampleCount}/14 required before computing intra-individual Pearson correlations.`}
            </p>
          )}
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            <span>{dict.labels.trajectoryForecast}</span>
            <MetricTooltip copy={dict.tooltips.trajectory_forecast} labels={tooltipLabels} />
          </div>
          {trajectories.runningEfficiencyFactor ||
          trajectories.runningPaceSecPerKm ||
          trajectories.liftTrajectories.length > 0 ? (
            <div className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
              {trajectories.runningEfficiencyFactor && (
                <div className="flex items-center gap-1">
                  <span>{isIt ? "EF Corsa:" : "Running EF:"}</span>
                  <strong className="text-[var(--text-primary)]">
                    {trajectories.runningEfficiencyFactor.latestValue} →{" "}
                    {trajectories.runningEfficiencyFactor.forecasts[0]?.predicted}
                  </strong>
                  <span>m/min/bpm</span>
                  <span className="text-[var(--text-muted)]">
                    ({trajectories.runningEfficiencyFactor.slopePerWeek >= 0 ? "+" : ""}
                    {trajectories.runningEfficiencyFactor.slopePerWeek}/{isIt ? "sett" : "wk"})
                  </span>
                  <MetricTooltip copy={dict.tooltips.efficiency_factor} labels={tooltipLabels} />
                </div>
              )}
              {trajectories.runningPaceSecPerKm && (
                <div>
                  {isIt ? "Passo corsa (+28g):" : "Running Pace (+28d):"}{" "}
                  <strong className="text-[var(--text-primary)]">
                    {formatPaceSecPerKm(trajectories.runningPaceSecPerKm.latestValue)} →{" "}
                    {formatPaceSecPerKm(
                      trajectories.runningPaceSecPerKm.forecasts[0]?.predicted ?? null,
                    )}
                  </strong>{" "}
                  <span className="text-[var(--text-muted)]">
                    ({trajectories.runningPaceSecPerKm.slopePerWeek >= 0 ? "+" : ""}
                    {trajectories.runningPaceSecPerKm.slopePerWeek} s/km/{isIt ? "sett" : "wk"})
                  </span>
                </div>
              )}
              {trajectories.liftTrajectories.map((lt) => (
                <div key={lt.metricKey}>
                  {lt.metricKey.replace("e1rm_", "")}:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {lt.latestValue} → {lt.forecasts[0]?.predicted} kg
                  </strong>{" "}
                  <span className="text-[var(--text-muted)]">
                    ({lt.slopePerWeek >= 0 ? "+" : ""}
                    {lt.slopePerWeek} kg/{isIt ? "sett" : "wk"})
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              {isIt
                ? "Servono almeno 5 sessioni per modalità per proiettare le traiettorie OLS a 4–8 settimane."
                : "At least 5 sessions per modality are required to project OLS 4–8w trajectories."}
            </p>
          )}
        </article>
      </div>

      <ZoneCalibrationCard
        calibration={zoneCalibration}
        isAuthenticatedDb={isAuthenticatedDb}
        existingProfile={profileHr}
        dict={dict}
        onProfileSaved={onProfileSaved}
      />

      <RunningInsightsCards
        weeklySummary={weeklyRunning}
        driftSummary={aerobicDrift}
        benchmarks={runningBenchmarks}
        racePredictions={racePredictions}
        garminPredictions={
          latestBioWithGarminPreds
            ? {
                pred5kSec: latestBioWithGarminPreds.garmin_5k_pred_sec ?? null,
                pred10kSec: latestBioWithGarminPreds.garmin_10k_pred_sec ?? null,
                predHalfSec: latestBioWithGarminPreds.garmin_half_pred_sec ?? null,
                predMarathonSec: latestBioWithGarminPreds.garmin_marathon_pred_sec ?? null,
                lthrBpm: latestBioWithGarminPreds.lactate_threshold_hr_bpm ?? null,
                lthrPaceSecPerKm:
                  latestBioWithGarminPreds.lactate_threshold_pace_sec_per_km ?? null,
              }
            : null
        }
        locale={locale}
        dict={dict}
      />

      <BodyCompositionCard
        summary={bodyComposition}
        dict={dict}
        locale={locale}
        onOpenComposition={onOpenComposition}
      />
    </section>
  );
}
