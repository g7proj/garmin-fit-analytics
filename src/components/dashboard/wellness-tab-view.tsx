"use client";

import { AlertTriangle, HeartPulse } from "lucide-react";
import { useMemo, useState } from "react";
import {
  BiometricTrendChart,
  LoadVsRecoveryChart,
  StressBreakdownBar,
} from "@/components/dashboard/biometrics-charts";
import { BodyCompositionPanel } from "@/components/dashboard/body-composition-panel";
import { RecordSelectorRail } from "@/components/dashboard/record-selector-rail";
import { formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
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
  readonly activeSubTab?: "recovery" | "composition" | undefined;
  readonly onSubTabChange?: ((tab: "recovery" | "composition") => void) | undefined;
  readonly locale?: Locale;
  readonly dict: UiDictionary;
}

export function WellnessTabView({
  sleepRecords,
  dailyBiometrics,
  workouts,
  trendSeries,
  trendWindow,
  onTrendWindowChange,
  activeSubTab,
  onSubTabChange,
  locale = "en",
  dict,
}: WellnessTabViewProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [internalSubTab, setInternalSubTab] = useState<"recovery" | "composition">("recovery");
  const currentSubTab = activeSubTab ?? internalSubTab;
  const setSubTab = onSubTabChange ?? setInternalSubTab;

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
  const latestKnownVo2Entry =
    dailyEntries.find((e) => e.biometric?.vo2max_running !== null) ?? null;
  const selectedEntry =
    (selectedDate
      ? dailyEntries.find((e) => e.calendar_date === selectedDate)
      : undefined) ??
    dailyEntries[0] ??
    null;
  const selectedBiometric = selectedEntry?.biometric ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              {dict.tabs.wellness}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label={locale === "it" ? "Sottosezioni Wellness" : "Wellness sections"}
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
          >
            {(
              [
                { key: "recovery", label: locale === "it" ? "Recupero" : "Recovery" },
                { key: "composition", label: locale === "it" ? "Composizione" : "Composition" },
              ] as const
            ).map((sub) => (
              <button
                key={sub.key}
                type="button"
                role="tab"
                aria-selected={currentSubTab === sub.key}
                onClick={() => setSubTab(sub.key)}
                className={`min-h-11 rounded-md px-3 text-xs font-semibold transition ${
                  currentSubTab === sub.key
                    ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        </div>

        {currentSubTab === "recovery" && (
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
            {([7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => onTrendWindowChange(days)}
                className={`min-h-11 rounded-md px-3 text-xs font-semibold transition ${
                  trendWindow === days
                    ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        )}
      </div>

      {currentSubTab === "composition" ? (
        <BodyCompositionPanel
          dailyBiometrics={dailyBiometrics}
          wellnessKpis={kpis}
          locale={locale}
          dict={dict}
        />
      ) : (
        <>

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
              ? `${kpis.hrv_delta_vs_30d_pct >= 0 ? "+" : ""}${kpis.hrv_delta_vs_30d_pct}% vs 30${locale === "it" ? "g" : "d"}`
              : latestBio?.hrv_status && latestBio.hrv_status !== "NONE"
                ? latestBio.hrv_status
                : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">RHR ({trendWindow}{locale === "it" ? "g" : "d"})</span>
            <MetricTooltip copy={dict.tooltips.resting_hr} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {kpis.rhr_avg_bpm !== null ? `${kpis.rhr_avg_bpm} bpm` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {kpis.rhr_delta_vs_30d_bpm !== null
              ? `${kpis.rhr_delta_vs_30d_bpm >= 0 ? "+" : ""}${kpis.rhr_delta_vs_30d_bpm} bpm vs 30${locale === "it" ? "g" : "d"}`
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
              ? `3${locale === "it" ? "g" : "d"} Δ ${kpis.respiration_delta_brpm >= 0 ? "+" : ""}${kpis.respiration_delta_brpm} vs 30${locale === "it" ? "g" : "d"}`
              : "—"}
          </div>
        </article>
      </div>

      {/* Compact Daily Biometrics Selector Rail + Selected Day Inspector */}
      <RecordSelectorRail
        title={`${dict.labels.dailyBiometrics} (${dailyEntries.length})`}
        items={dailyEntries}
        selectedKey={selectedEntry?.calendar_date ?? null}
        getKey={(e) => e.calendar_date}
        onSelect={setSelectedDate}
        prevLabel={locale === "it" ? "Giorno più recente" : "Newer day"}
        nextLabel={locale === "it" ? "Giorno precedente" : "Older day"}
        renderCard={(entry) => {
          const b = entry.biometric;
          if (!b) return null;
          const bbWake = b.body_battery_wake;
          const bbClass =
            bbWake === null
              ? "bg-[var(--bg-surface)] text-[var(--text-muted)]"
              : bbWake >= 75
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : bbWake >= 50
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-rose-500/15 text-rose-700 dark:text-rose-300";
          return (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {entry.calendar_date}
                </span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${bbClass}`}>
                  {bbWake !== null ? `BB ${bbWake}%` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums text-[var(--text-muted)]">
                <span>
                  RHR <strong className="text-[var(--text-primary)]">{b.resting_hr_bpm ?? "—"}</strong>
                </span>
                <span>
                  HRV{" "}
                  <strong className="text-[var(--text-primary)]">
                    {b.hrv_overnight_avg_ms !== null
                      ? `${Math.round(b.hrv_overnight_avg_ms)}ms`
                      : "—"}
                  </strong>
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums text-[var(--text-muted)]">
                <span>Stress {b.stress_avg ?? "—"}</span>
                <span>
                  {b.steps_count !== null
                    ? `${(b.steps_count / 1000).toFixed(1)}k`
                    : "—"}
                </span>
              </div>
            </div>
          );
        }}
      />

      {selectedEntry && selectedBiometric && (
        <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {selectedEntry.calendar_date}
            </h3>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {selectedBiometric.hrv_overnight_avg_ms !== null &&
              selectedBiometric.hrv_status &&
              selectedBiometric.hrv_status !== "NONE"
                ? `${Math.round(selectedBiometric.hrv_overnight_avg_ms)} ms · ${selectedBiometric.hrv_status}`
                : (selectedBiometric.hrv_status ?? "—")}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>RHR</span>
                <MetricTooltip copy={dict.tooltips.resting_hr} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.resting_hr_bpm !== null
                  ? `${selectedBiometric.resting_hr_bpm} bpm`
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>HRV</span>
                <MetricTooltip copy={dict.tooltips.overnight_hrv} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.hrv_overnight_avg_ms !== null
                  ? `${selectedBiometric.hrv_overnight_avg_ms} ms`
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Body Battery</span>
                <MetricTooltip copy={dict.tooltips.body_battery_wake} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.body_battery_wake !== null
                  ? `${selectedBiometric.body_battery_wake}%`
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
                {selectedEntry.body_battery_net !== null
                  ? `${selectedEntry.body_battery_net >= 0 ? "+" : ""}${selectedEntry.body_battery_net}`
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{locale === "it" ? "Stress medio" : "Stress Avg"}</span>
                <MetricTooltip copy={dict.tooltips.daily_stress} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.stress_avg ?? "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{locale === "it" ? "Passi" : "Steps"}</span>
                <MetricTooltip copy={dict.tooltips.daily_steps} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.steps_count?.toLocaleString() ?? "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{locale === "it" ? "Massa" : "Mass"}</span>
                <MetricTooltip copy={dict.tooltips.body_mass} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedBiometric.body_mass_kg !== null
                  ? `${selectedBiometric.body_mass_kg} kg${
                      selectedBiometric.body_fat_pct !== null
                        ? ` · ${selectedBiometric.body_fat_pct}%`
                        : ""
                    }`
                  : selectedBiometric.body_fat_pct !== null
                    ? `${selectedBiometric.body_fat_pct}%`
                    : "—"}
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
                {selectedBiometric.vo2max_running !== null
                  ? selectedBiometric.vo2max_running
                  : latestKnownVo2Entry?.biometric?.vo2max_running !== null &&
                      latestKnownVo2Entry?.biometric?.vo2max_running !== undefined
                    ? `${latestKnownVo2Entry.biometric.vo2max_running} (${latestKnownVo2Entry.calendar_date.slice(5)})`
                    : "—"}{" "}
                ·{" "}
                {selectedBiometric.hrv_overnight_avg_ms !== null &&
                selectedBiometric.hrv_status &&
                selectedBiometric.hrv_status !== "NONE"
                  ? `${Math.round(selectedBiometric.hrv_overnight_avg_ms)} ms (${selectedBiometric.hrv_status})`
                  : selectedBiometric.hrv_overnight_avg_ms !== null
                    ? `${Math.round(selectedBiometric.hrv_overnight_avg_ms)} ms`
                    : selectedBiometric.hrv_status && selectedBiometric.hrv_status !== "NONE"
                      ? selectedBiometric.hrv_status
                      : "—"}
              </div>
            </div>
          </div>

          {selectedEntry.stress_breakdown && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>{dict.labels.stressDistribution}</span>
                <MetricTooltip copy={dict.tooltips.stress_distribution} labels={tooltipLabels} />
              </div>
              <StressBreakdownBar breakdown={selectedEntry.stress_breakdown} locale={locale} />
            </div>
          )}

          {(selectedBiometric.snapshot_hr_bpm !== null ||
            selectedBiometric.lactate_threshold_hr_bpm !== null ||
            selectedBiometric.garmin_5k_pred_sec !== null ||
            selectedBiometric.lean_body_mass_kg !== null ||
            selectedBiometric.bone_mass_kg !== null ||
            selectedBiometric.body_water_mass_kg !== null ||
            selectedBiometric.bmr_kcal !== null) && (
            <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] tabular-nums text-[var(--text-muted)]">
              {(selectedBiometric.lean_body_mass_kg !== null ||
                selectedBiometric.bone_mass_kg !== null ||
                selectedBiometric.body_water_mass_kg !== null ||
                selectedBiometric.bmr_kcal !== null) && (
                <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-1 text-[var(--text-secondary)]">
                  {locale === "it" ? "Composizione" : "Body Comp"}:{" "}
                  {[
                    selectedBiometric.lean_body_mass_kg !== null
                      ? `${locale === "it" ? "Magra" : "Lean"} ${selectedBiometric.lean_body_mass_kg} kg`
                      : null,
                    selectedBiometric.body_water_mass_kg !== null
                      ? `${locale === "it" ? "Acqua" : "Water"} ${selectedBiometric.body_water_mass_kg} kg`
                      : null,
                    selectedBiometric.bone_mass_kg !== null
                      ? `${locale === "it" ? "Ossea" : "Bone"} ${selectedBiometric.bone_mass_kg} kg`
                      : null,
                    selectedBiometric.bmr_kcal !== null
                      ? `BMR ${selectedBiometric.bmr_kcal} kcal`
                      : null,
                  ]
                    .filter((part): part is string => part !== null)
                    .join(" · ")}
                </span>
              )}
              {selectedBiometric.lactate_threshold_hr_bpm !== null && (
                <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-1 text-[var(--text-secondary)]">
                  LTHR: <strong>{selectedBiometric.lactate_threshold_hr_bpm} bpm</strong>
                  {selectedBiometric.lactate_threshold_pace_sec_per_km !== null
                    ? ` (${formatPaceSecPerKm(selectedBiometric.lactate_threshold_pace_sec_per_km)})`
                    : ""}
                </span>
              )}
              {selectedBiometric.snapshot_hr_bpm !== null && (
                <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-1 text-[var(--text-secondary)]">
                  Health Snapshot: <strong>{selectedBiometric.snapshot_hr_bpm} bpm</strong>
                  {selectedBiometric.snapshot_hrv_ms !== null
                    ? ` · HRV ${selectedBiometric.snapshot_hrv_ms} ms`
                    : ""}
                  {selectedBiometric.snapshot_respiration_brpm !== null
                    ? ` · ${selectedBiometric.snapshot_respiration_brpm} brpm`
                    : ""}
                  {selectedBiometric.snapshot_spo2_pct !== null
                    ? ` · SpO2 ${selectedBiometric.snapshot_spo2_pct}%`
                    : ""}
                </span>
              )}
            </div>
          )}
        </article>
      )}

      {/* Biometric Trend Charts with Baseline Bands (3 on one desktop row) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <BiometricTrendChart
          title={dict.labels.overnightHrv}
          unit="ms"
          points={trendSeries}
          accessor={(p) => p.hrv_ms}
          strokeColor="#10b981"
          baselineBand={hrvBaseline}
          tooltip={dict.tooltips.overnight_hrv}
          tooltipLabels={tooltipLabels}
          locale={locale}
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
          locale={locale}
        />
        <BiometricTrendChart
          title={dict.labels.bodyBatteryWake}
          unit="%"
          points={trendSeries}
          accessor={(p) => p.bodyBatteryWake}
          strokeColor="#a78bfa"
          tooltip={dict.tooltips.body_battery_wake}
          tooltipLabels={tooltipLabels}
          locale={locale}
        />
      </div>

      {/* Load vs Next-Morning Recovery Overlay */}
      <LoadVsRecoveryChart
        title={dict.labels.loadVsRecovery}
        points={loadRecoverySeries}
        tooltip={dict.tooltips.load_vs_recovery}
        tooltipLabels={tooltipLabels}
        locale={locale}
      />
        </>
      )}
    </section>
  );
}
