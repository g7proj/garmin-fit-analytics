"use client";

import { AlertTriangle, HeartPulse } from "lucide-react";
import { useMemo, useState } from "react";
import {
  BiometricTrendChart,
  LoadVsRecoveryChart,
  StressBreakdownBar,
} from "@/components/dashboard/biometrics-charts";
import type { UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { DailyTrendPoint } from "@/domain/biometrics/trends";
import {
  buildDailyWellnessEntries,
  buildLoadRecoverySeries,
  computeHrvBaselineBand,
  computeRhrBaselineBand,
  summarizeWellnessKpis,
  type WorkoutLoadInput,
} from "@/domain/biometrics/wellness-insights";

interface WellnessTabViewProps {
  readonly sleepRecords: readonly ParsedSleepRecordDto[];
  readonly dailyBiometrics: readonly ParsedDailyBiometricDto[];
  readonly workouts: readonly WorkoutLoadInput[];
  readonly trendSeries: readonly DailyTrendPoint[];
  readonly trendWindow: 7 | 30;
  readonly onTrendWindowChange: (days: 7 | 30) => void;
  readonly dict: UiDictionary;
}

const INITIAL_VISIBLE_DAYS = 7;

export function WellnessTabView({
  sleepRecords,
  dailyBiometrics,
  workouts,
  trendSeries,
  trendWindow,
  onTrendWindowChange,
  dict,
}: WellnessTabViewProps) {
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_DAYS);

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const kpis = useMemo(
    () => summarizeWellnessKpis(sleepRecords, dailyBiometrics, trendWindow),
    [sleepRecords, dailyBiometrics, trendWindow],
  );

  const hrvBaseline = useMemo(
    () => computeHrvBaselineBand(sleepRecords, dailyBiometrics),
    [sleepRecords, dailyBiometrics],
  );

  const rhrBaseline = useMemo(
    () => computeRhrBaselineBand(dailyBiometrics),
    [dailyBiometrics],
  );

  const loadRecoverySeries = useMemo(
    () =>
      buildLoadRecoverySeries(
        workouts,
        sleepRecords,
        dailyBiometrics,
        trendWindow,
      ),
    [workouts, sleepRecords, dailyBiometrics, trendWindow],
  );

  const dailyEntries = useMemo(
    () =>
      buildDailyWellnessEntries(sleepRecords, dailyBiometrics).filter(
        (e) => e.biometric !== null,
      ),
    [sleepRecords, dailyBiometrics],
  );

  if (dailyBiometrics.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">{dict.labels.noBiometricsData}</p>;
  }

  const latestBio = dailyEntries[0]?.biometric ?? null;
  const visibleEntries = dailyEntries.slice(0, visibleCount);
  const remainingCount = Math.max(0, dailyEntries.length - visibleEntries.length);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeartPulse className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {dict.tabs.wellness} ({trendWindow}d)
          </h2>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          {([7, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onTrendWindowChange(days)}
              className={`min-h-8 rounded-md px-3 text-xs font-semibold transition ${
                trendWindow === days
                  ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {days}d
            </button>
          ))}
        </div>
      </div>

      {/* Autonomic & Recovery KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">HRV ({trendWindow}d)</span>
            <MetricTooltip copy={dict.tooltips.overnight_hrv} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {kpis.hrv_avg_ms !== null ? `${kpis.hrv_avg_ms} ms` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {kpis.hrv_delta_vs_30d_pct !== null
              ? `${kpis.hrv_delta_vs_30d_pct >= 0 ? "+" : ""}${kpis.hrv_delta_vs_30d_pct}% vs 30d`
              : latestBio?.hrv_status ?? "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">RHR ({trendWindow}d)</span>
            <MetricTooltip copy={dict.tooltips.resting_hr} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {kpis.rhr_avg_bpm !== null ? `${kpis.rhr_avg_bpm} bpm` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {kpis.rhr_delta_vs_30d_bpm !== null
              ? `${kpis.rhr_delta_vs_30d_bpm >= 0 ? "+" : ""}${kpis.rhr_delta_vs_30d_bpm} bpm vs 30d`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.bodyBatteryWake}</span>
            <MetricTooltip copy={dict.tooltips.body_battery_wake} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {latestBio?.body_battery_wake !== null && latestBio?.body_battery_wake !== undefined
              ? `${latestBio.body_battery_wake}%`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            Stress: {latestBio?.stress_avg ?? "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.overnightRespiration}</span>
            <MetricTooltip
              copy={dict.tooltips.overnight_respiration}
              labels={tooltipLabels}
              align="right"
            />
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {kpis.respiration_avg_brpm !== null ? `${kpis.respiration_avg_brpm} brpm` : "—"}
            </span>
            {kpis.respiration_alert && (
              <span
                title={dict.labels.respirationAlertBadge}
                className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300"
              >
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {kpis.respiration_delta_brpm !== null
              ? `3d Δ ${kpis.respiration_delta_brpm >= 0 ? "+" : ""}${kpis.respiration_delta_brpm} vs 30d`
              : "—"}
          </div>
        </article>
      </div>

      {/* Biometric Trend Charts with Baseline Bands */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <BiometricTrendChart
          title={dict.labels.overnightHrv}
          unit="ms"
          points={trendSeries}
          accessor={(p) => p.hrv_ms}
          strokeColor="#10b981"
          baselineBand={hrvBaseline}
          tooltip={dict.tooltips.overnight_hrv}
          tooltipLabels={tooltipLabels}
        />
        <BiometricTrendChart
          title={dict.labels.restingHeartRate}
          unit="bpm"
          points={trendSeries}
          accessor={(p) => p.restingHr_bpm}
          strokeColor="#f59e0b"
          baselineBand={rhrBaseline}
          tooltip={dict.tooltips.resting_hr}
          tooltipLabels={tooltipLabels}
        />
        <BiometricTrendChart
          title={dict.labels.bodyBatteryWake}
          unit="%"
          points={trendSeries}
          accessor={(p) => p.bodyBatteryWake}
          strokeColor="#a78bfa"
          tooltip={dict.tooltips.body_battery_wake}
          tooltipLabels={tooltipLabels}
        />
      </div>

      {/* Load vs Next-Morning Recovery Overlay */}
      <LoadVsRecoveryChart
        title={dict.labels.loadVsRecovery}
        points={loadRecoverySeries}
        tooltip={dict.tooltips.load_vs_recovery}
        tooltipLabels={tooltipLabels}
      />

      {/* Daily Biometrics Log */}
      <div className="space-y-3 pt-1">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {dict.labels.dailyBiometrics} ({dailyEntries.length})
        </h3>

        {visibleEntries.map((entry) => {
          const biometric = entry.biometric;
          if (!biometric) return null;
          return (
            <article
              key={entry.calendar_date}
              className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  {entry.calendar_date}
                </h4>
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  {biometric.hrv_status ?? "—"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>RHR</span>
                    <MetricTooltip copy={dict.tooltips.resting_hr} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.resting_hr_bpm !== null ? `${biometric.resting_hr_bpm} bpm` : "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>HRV</span>
                    <MetricTooltip copy={dict.tooltips.overnight_hrv} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.hrv_overnight_avg_ms !== null
                      ? `${biometric.hrv_overnight_avg_ms} ms`
                      : "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>Body Battery</span>
                    <MetricTooltip copy={dict.tooltips.body_battery_wake} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.body_battery_wake !== null
                      ? `${biometric.body_battery_wake}%`
                      : "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>BB Net</span>
                    <MetricTooltip
                      copy={dict.tooltips.body_battery_net}
                      labels={tooltipLabels}
                      align="right"
                    />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {entry.body_battery_net !== null
                      ? `${entry.body_battery_net >= 0 ? "+" : ""}${entry.body_battery_net}`
                      : "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>Stress Avg</span>
                    <MetricTooltip copy={dict.tooltips.daily_stress} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.stress_avg ?? "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>Steps</span>
                    <MetricTooltip copy={dict.tooltips.daily_steps} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.steps_count?.toLocaleString() ?? "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>Mass</span>
                    <MetricTooltip copy={dict.tooltips.body_mass} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.body_mass_kg !== null ? `${biometric.body_mass_kg} kg` : "—"}
                  </div>
                </div>

                <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                  <div className="flex items-center gap-1 text-[var(--text-muted)]">
                    <span>VO2Max / HRV</span>
                    <MetricTooltip
                      copy={dict.tooltips.vo2max_running}
                      labels={tooltipLabels}
                      align="right"
                    />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {biometric.vo2max_running ?? "—"} ·{" "}
                    {biometric.hrv_overnight_avg_ms !== null &&
                    biometric.hrv_status &&
                    biometric.hrv_status !== "NONE"
                      ? `${Math.round(biometric.hrv_overnight_avg_ms)} ms (${biometric.hrv_status})`
                      : biometric.hrv_overnight_avg_ms !== null
                        ? `${Math.round(biometric.hrv_overnight_avg_ms)} ms`
                        : (biometric.hrv_status ?? "—")}
                  </div>
                </div>
              </div>

              {entry.stress_breakdown && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                    <span>{dict.labels.stressDistribution}</span>
                    <MetricTooltip copy={dict.tooltips.stress_distribution} labels={tooltipLabels} />
                  </div>
                  <StressBreakdownBar breakdown={entry.stress_breakdown} />
                </div>
              )}

              {(biometric.snapshot_hr_bpm !== null ||
                biometric.lactate_threshold_hr_bpm !== null ||
                biometric.garmin_5k_pred_sec !== null) && (
                <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {biometric.lactate_threshold_hr_bpm !== null && (
                    <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-1 text-[var(--text-secondary)]">
                      LTHR: <strong>{biometric.lactate_threshold_hr_bpm} bpm</strong>
                      {biometric.lactate_threshold_pace_sec_per_km !== null
                        ? ` (${Math.floor(biometric.lactate_threshold_pace_sec_per_km / 60)}:${String(
                            biometric.lactate_threshold_pace_sec_per_km % 60,
                          ).padStart(2, "0")} /km)`
                        : ""}
                    </span>
                  )}
                  {biometric.snapshot_hr_bpm !== null && (
                    <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-1 text-[var(--text-secondary)]">
                      Health Snapshot: <strong>{biometric.snapshot_hr_bpm} bpm</strong>
                      {biometric.snapshot_hrv_ms !== null
                        ? ` · HRV ${biometric.snapshot_hrv_ms} ms`
                        : ""}
                      {biometric.snapshot_respiration_brpm !== null
                        ? ` · ${biometric.snapshot_respiration_brpm} brpm`
                        : ""}
                      {biometric.snapshot_spo2_pct !== null
                        ? ` · SpO2 ${biometric.snapshot_spo2_pct}%`
                        : ""}
                    </span>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {remainingCount > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 14)}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-strong)]"
            >
              {dict.labels.showMoreDays} ({Math.min(14, remainingCount)})
            </button>
            {remainingCount > 14 && (
              <button
                type="button"
                onClick={() => setVisibleCount(dailyEntries.length)}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                {dict.labels.showAllDays} ({dailyEntries.length})
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
