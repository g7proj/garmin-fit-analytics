"use client";

import { AlertTriangle } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  BiometricTrendChart,
  LoadVsRecoveryChart,
  SleepStagesBar,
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

const SLEEP_TARGET_STORAGE_KEY = "gfa_sleep_target_hours";
const SLEEP_TARGET_EVENT = "gfa_sleep_target_change";
const INITIAL_VISIBLE_DAYS = 7;

function subscribeSleepTarget(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(SLEEP_TARGET_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SLEEP_TARGET_EVENT, callback);
  };
}

function getSleepTargetSnapshot(): 7 | 7.5 | 8 {
  try {
    const saved = window.localStorage.getItem(SLEEP_TARGET_STORAGE_KEY);
    if (saved === "7" || saved === "7.5" || saved === "8") {
      return Number(saved) as 7 | 7.5 | 8;
    }
  } catch {
    // Ignore storage access errors in private mode.
  }
  return 7.5;
}

function getSleepTargetServerSnapshot(): 7 | 7.5 | 8 {
  return 7.5;
}

function formatDuration(sec: number): string {
  const abs = Math.abs(Math.round(sec));
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

function formatSleepDebt(debtSec: number | null): string {
  if (debtSec === null) return "—";
  if (Math.abs(debtSec) < 60) return "0m";
  const prefix = debtSec > 0 ? "+" : "−";
  return `${prefix}${formatDuration(debtSec)}`;
}

export function WellnessTabView({
  sleepRecords,
  dailyBiometrics,
  workouts,
  trendSeries,
  trendWindow,
  onTrendWindowChange,
  dict,
}: WellnessTabViewProps) {
  const targetHours = useSyncExternalStore(
    subscribeSleepTarget,
    getSleepTargetSnapshot,
    getSleepTargetServerSnapshot,
  );
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_DAYS);

  function updateSleepTarget(hours: 7 | 7.5 | 8) {
    try {
      window.localStorage.setItem(SLEEP_TARGET_STORAGE_KEY, String(hours));
      window.dispatchEvent(new Event(SLEEP_TARGET_EVENT));
    } catch {
      // Ignore storage access errors.
    }
  }

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const targetSleepSec = Math.round(targetHours * 3600);

  const kpis = useMemo(
    () =>
      summarizeWellnessKpis(
        sleepRecords,
        dailyBiometrics,
        trendWindow,
        targetSleepSec,
      ),
    [sleepRecords, dailyBiometrics, trendWindow, targetSleepSec],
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
    () => buildDailyWellnessEntries(sleepRecords, dailyBiometrics),
    [sleepRecords, dailyBiometrics],
  );

  if (sleepRecords.length === 0 && dailyBiometrics.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">{dict.labels.noWellnessData}</p>;
  }

  const visibleEntries = dailyEntries.slice(0, visibleCount);
  const remainingCount = Math.max(0, dailyEntries.length - visibleEntries.length);

  const debtColorClass =
    kpis.sleep_debt_7d_sec === null
      ? "text-[var(--text-primary)]"
      : kpis.sleep_debt_7d_sec <= 0
        ? "text-emerald-600 dark:text-emerald-400"
        : kpis.sleep_debt_7d_sec <= 10_800
          ? "text-amber-600 dark:text-amber-400"
          : "text-rose-600 dark:text-rose-400";

  const circadianBadge = (() => {
    switch (kpis.circadian.status) {
      case "consistent":
        return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
      case "moderate":
        return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
      case "irregular":
        return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
      default:
        return "bg-[var(--bg-surface-muted)] text-[var(--text-muted)]";
    }
  })();

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          {dict.labels.biometricTrends} ({trendWindow}d)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs">
            <span className="text-[var(--text-muted)]">{dict.labels.sleepTargetLabel}:</span>
            {([7, 7.5, 8] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => updateSleepTarget(h)}
                className={`min-h-8 rounded px-2 font-semibold transition ${
                  targetHours === h
                    ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {h}h
              </button>
            ))}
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
      </div>

      {/* KPI Summary Strip (7d / 30d vs 30d baseline) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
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
              : "—"}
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
            <span className="truncate">{dict.labels.sleepEfficiency}</span>
            <MetricTooltip copy={dict.tooltips.sleep_efficiency} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {kpis.sleep_efficiency_avg_pct !== null ? `${kpis.sleep_efficiency_avg_pct}%` : "—"}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-muted)]">
            <span>
              {dict.labels.restorativeSleep}:{" "}
              {kpis.restorative_sleep_avg_pct !== null
                ? `${kpis.restorative_sleep_avg_pct}%`
                : "—"}
            </span>
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.sleepDebt7d}</span>
            <MetricTooltip copy={dict.tooltips.sleep_debt_7d} labels={tooltipLabels} />
          </div>
          <div className={`mt-1 text-lg font-bold tabular-nums ${debtColorClass}`}>
            {formatSleepDebt(kpis.sleep_debt_7d_sec)}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {kpis.sleep_debt_days_count}d · target {targetHours}h
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.circadianConsistency}</span>
            <MetricTooltip copy={dict.tooltips.circadian_consistency} labels={tooltipLabels} />
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {kpis.circadian.combined_sd_min !== null
                ? `±${kpis.circadian.combined_sd_min}m`
                : "—"}
            </span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${circadianBadge}`}>
              {kpis.circadian.status}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            Bed ±{kpis.circadian.bedtime_sd_min ?? "—"}m · Wake ±
            {kpis.circadian.waketime_sd_min ?? "—"}m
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

      {/* 2x2 Biometric Trend Charts with Baseline Bands */}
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
          title={dict.labels.sleepDuration}
          unit="h"
          points={trendSeries}
          accessor={(p) => p.sleepHours}
          strokeColor="#38bdf8"
          tooltip={dict.tooltips.sleep_duration}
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

      {/* Unified Daily Wellness Log */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {dict.labels.dailyWellnessLog} ({dailyEntries.length})
          </h3>
        </div>

        {visibleEntries.map((entry) => {
          const { sleep, biometric } = entry;
          return (
            <article
              key={entry.calendar_date}
              className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                  {entry.calendar_date}
                </h4>
                {sleep && (
                  <div className="flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-300">
                    <span>
                      Score {sleep.sleep_score ?? "—"} ({sleep.sleep_quality_qualifier ?? "—"})
                    </span>
                    <MetricTooltip
                      copy={dict.tooltips.sleep_score}
                      labels={tooltipLabels}
                      align="right"
                    />
                  </div>
                )}
              </div>

              {sleep && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <div className="flex items-center gap-1">
                      <span className="font-medium text-[var(--text-secondary)]">
                        {dict.labels.sleepStages}
                      </span>
                      <MetricTooltip
                        copy={dict.tooltips.sleep_stages}
                        labels={tooltipLabels}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span>
                        Total {formatDuration(sleep.total_sleep_sec)}
                        {sleep.nap_total_sec > 0
                          ? ` · Naps ${formatDuration(sleep.nap_total_sec)}`
                          : ""}
                      </span>
                      <MetricTooltip
                        copy={dict.tooltips.sleep_duration}
                        labels={tooltipLabels}
                        align="right"
                      />
                    </div>
                  </div>

                  <SleepStagesBar sleep={sleep} />

                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>{dict.labels.sleepEfficiency}</span>
                        <MetricTooltip
                          copy={dict.tooltips.sleep_efficiency}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {entry.sleep_efficiency_pct !== null
                          ? `${entry.sleep_efficiency_pct}%`
                          : "—"}
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>{dict.labels.restorativeSleep}</span>
                        <MetricTooltip
                          copy={dict.tooltips.restorative_sleep}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {entry.restorative_sleep_pct !== null
                          ? `${entry.restorative_sleep_pct}%`
                          : "—"}
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>Resp</span>
                        <MetricTooltip
                          copy={dict.tooltips.overnight_respiration}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {sleep.avg_respiration_brpm !== null
                          ? `${sleep.avg_respiration_brpm} brpm`
                          : "—"}
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>SpO2</span>
                        <MetricTooltip
                          copy={dict.tooltips.overnight_spo2}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {sleep.avg_spo2_pct !== null ? `${sleep.avg_spo2_pct}%` : "—"}
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>Restless</span>
                        <MetricTooltip
                          copy={dict.tooltips.restless_moments}
                          labels={tooltipLabels}
                          align="right"
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {sleep.restless_moments_count ?? "—"}
                        {sleep.lowest_overnight_hr_bpm !== null
                          ? ` · Min ${sleep.lowest_overnight_hr_bpm} bpm`
                          : ""}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {biometric && (
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-2.5">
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
                        <MetricTooltip
                          copy={dict.tooltips.overnight_hrv}
                          labels={tooltipLabels}
                        />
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
                        <MetricTooltip
                          copy={dict.tooltips.body_battery_wake}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {biometric.body_battery_wake !== null
                          ? `${biometric.body_battery_wake}%`
                          : "—"}
                        {entry.body_battery_net !== null && (
                          <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                            ({entry.body_battery_net >= 0 ? "+" : ""}
                            {entry.body_battery_net})
                          </span>
                        )}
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
                        <MetricTooltip
                          copy={dict.tooltips.daily_stress}
                          labels={tooltipLabels}
                        />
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
                        {biometric.vo2max_running ?? "—"} · {biometric.hrv_status ?? "—"}
                      </div>
                    </div>
                  </div>

                  {entry.stress_breakdown && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                        <span>{dict.labels.stressDistribution}</span>
                        <MetricTooltip
                          copy={dict.tooltips.stress_distribution}
                          labels={tooltipLabels}
                        />
                      </div>
                      <StressBreakdownBar breakdown={entry.stress_breakdown} />
                    </div>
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
