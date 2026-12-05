"use client";

import { MoonStar } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  BiometricTrendChart,
  SleepStagesBar,
} from "@/components/dashboard/biometrics-charts";
import { RecordSelectorRail } from "@/components/dashboard/record-selector-rail";
import { SleepHypnogramChart } from "@/components/dashboard/sleep-hypnogram-chart";
import { SleepTimelineChart } from "@/components/dashboard/sleep-timeline-chart";
import { formatDuration as formatBaseDuration } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type {
  ParsedSleepRecordDto,
  SleepStreamsDto,
} from "@/domain/biometrics/biometric-dto";
import {
  analyzeSleepRespiratoryEvents,
  type RespiratorySeverityBand,
} from "@/domain/biometrics/respiratory-events";
import {
  analyzeSleepArchitecture,
  summarizeSleepChronobiology,
} from "@/domain/biometrics/sleep-architecture";
import type { DailyTrendPoint } from "@/domain/biometrics/trends";
import {
  computeSleepEfficiencyPct,
  summarizeWellnessKpis,
} from "@/domain/biometrics/wellness-insights";

interface SleepTabViewProps {
  readonly sleepRecords: readonly ParsedSleepRecordDto[];
  readonly trendSeries: readonly DailyTrendPoint[];
  readonly trendWindow: 7 | 30;
  readonly onTrendWindowChange: (days: 7 | 30) => void;
  readonly isAuthenticatedDb?: boolean;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

const SLEEP_TARGET_STORAGE_KEY = "gfa_sleep_target_hours";
const SLEEP_TARGET_EVENT = "gfa_sleep_target_change";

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
    // Ignore storage errors
  }
  return 7.5;
}

function getSleepTargetServerSnapshot(): 7 | 7.5 | 8 {
  return 7.5;
}

function formatDuration(sec: number): string {
  return formatBaseDuration(Math.abs(sec), false);
}

function formatSleepDebt(debtSec: number | null): string {
  if (debtSec === null) return "—";
  if (Math.abs(debtSec) < 60) return "0m";
  const prefix = debtSec > 0 ? "+" : "−";
  return `${prefix}${formatDuration(debtSec)}`;
}

export function SleepTabView({
  sleepRecords,
  trendSeries,
  trendWindow,
  onTrendWindowChange,
  isAuthenticatedDb = false,
  locale,
  dict,
}: SleepTabViewProps) {
  const targetHours = useSyncExternalStore(
    subscribeSleepTarget,
    getSleepTargetSnapshot,
    getSleepTargetServerSnapshot,
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [streamsByDate, setStreamsByDate] = useState<
    Record<string, SleepStreamsDto | null>
  >({});
  const [loadingStreamsDate, setLoadingStreamsDate] = useState<string | null>(null);

  function updateSleepTarget(hours: 7 | 7.5 | 8) {
    try {
      window.localStorage.setItem(SLEEP_TARGET_STORAGE_KEY, String(hours));
      window.dispatchEvent(new Event(SLEEP_TARGET_EVENT));
    } catch {
      // Ignore storage errors
    }
  }

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const sortedNights = useMemo(
    () => [...sleepRecords].sort((a, b) => b.calendar_date.localeCompare(a.calendar_date)),
    [sleepRecords],
  );

  const selectedNight = useMemo(() => {
    if (selectedDate) {
      const found = sortedNights.find((s) => s.calendar_date === selectedDate);
      if (found) return found;
    }
    return sortedNights[0] ?? null;
  }, [sortedNights, selectedDate]);

  const targetSleepSec = Math.round(targetHours * 3600);

  const sleepKpis = useMemo(
    () => summarizeWellnessKpis(sleepRecords, [], trendWindow, targetSleepSec),
    [sleepRecords, trendWindow, targetSleepSec],
  );

  const chrono = useMemo(
    () => summarizeSleepChronobiology(sleepRecords, trendWindow, targetSleepSec),
    [sleepRecords, trendWindow, targetSleepSec],
  );

  const hasAnyStages = useMemo(
    () =>
      sleepRecords.some(
        (s) => s.deep_sleep_sec > 0 || s.rem_sleep_sec > 0 || s.awake_sec > 0,
      ),
    [sleepRecords],
  );

  const selectedArch = useMemo(
    () => (selectedNight ? analyzeSleepArchitecture(selectedNight) : null),
    [selectedNight],
  );

  const selectedDateKey = selectedNight?.calendar_date ?? null;
  const selectedStreamCacheKey = selectedNight
    ? `${selectedNight.calendar_date}:${selectedNight.source_payload_hash}:${selectedNight.respiratory_algorithm_version ?? "none"}`
    : null;
  const cachedStreams = selectedStreamCacheKey ? streamsByDate[selectedStreamCacheKey] : undefined;

  useEffect(() => {
    if (!isAuthenticatedDb || !selectedDateKey || !selectedStreamCacheKey || cachedStreams !== undefined) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setLoadingStreamsDate(selectedDateKey);
      void fetch(`/api/v1/sleep/${encodeURIComponent(selectedDateKey)}/streams`, {
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : { streams: null }))
        .then((json: { streams?: SleepStreamsDto | null }) => {
          if (!active) return;
          setStreamsByDate((prev) => ({
            ...prev,
            [selectedStreamCacheKey]: json.streams ?? null,
          }));
        })
        .catch(() => {
          if (!active) return;
          setStreamsByDate((prev) => ({
            ...prev,
            [selectedStreamCacheKey]: null,
          }));
        })
        .finally(() => {
          if (active) setLoadingStreamsDate(null);
        });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isAuthenticatedDb, selectedDateKey, selectedStreamCacheKey, cachedStreams]);

  const activeStreams: SleepStreamsDto | null =
    selectedNight?.streams ?? (selectedStreamCacheKey ? streamsByDate[selectedStreamCacheKey] ?? null : null);

  const respiratory = useMemo(
    () =>
      selectedNight && activeStreams
        ? analyzeSleepRespiratoryEvents({
            streams: activeStreams,
            hypnogramStages: selectedNight.hypnogram_stages,
          })
        : null,
    [selectedNight, activeStreams],
  );

  function severityBadgeMeta(band: RespiratorySeverityBand): {
    label: string;
    className: string;
  } {
    switch (band) {
      case "normal":
        return {
          label: locale === "it" ? "Nella norma (<5/h)" : "Normal (<5/h)",
          className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        };
      case "mild":
        return {
          label: locale === "it" ? "Lieve (5–15/h)" : "Mild (5–15/h)",
          className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        };
      case "moderate":
        return {
          label: locale === "it" ? "Moderato (15–30/h)" : "Moderate (15–30/h)",
          className: "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300",
        };
      case "severe":
        return {
          label: locale === "it" ? "Elevato (>=30/h)" : "Elevated (>=30/h)",
          className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
        };
      case "insufficient_data":
        return {
          label: locale === "it" ? "Copertura <4h" : "Coverage <4h",
          className: "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]",
        };
    }
  }

  if (sortedNights.length === 0) {
    return <p className="text-sm text-[var(--text-muted)]">{dict.labels.noSleepData}</p>;
  }

  const debtColorClass =
    chrono.sleep_debt_7d_sec === null
      ? "text-[var(--text-primary)]"
      : chrono.sleep_debt_7d_sec <= 0
        ? "text-emerald-600 dark:text-emerald-400"
        : chrono.sleep_debt_7d_sec <= 10_800
          ? "text-amber-600 dark:text-amber-400"
          : "text-rose-600 dark:text-rose-400";

  const jetlagBadgeClass = (() => {
    switch (chrono.social_jetlag_status) {
      case "aligned":
        return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
      case "moderate":
        return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
      case "high":
        return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
      default:
        return "bg-[var(--bg-surface-muted)] text-[var(--text-muted)]";
    }
  })();

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MoonStar className="h-4 w-4 text-sky-500 dark:text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {dict.tabs.sleep} ({trendWindow}d)
          </h2>
        </div>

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

      {/* Sleep & Chronobiology KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.sleepDuration}</span>
            <MetricTooltip copy={dict.tooltips.sleep_duration} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {sleepKpis.sleep_avg_sec !== null ? formatDuration(sleepKpis.sleep_avg_sec) : "—"}
          </div>
          <div className={`mt-0.5 text-[11px] font-semibold tabular-nums ${debtColorClass}`}>
            {dict.labels.sleepDebt7d}: {formatSleepDebt(chrono.sleep_debt_7d_sec)}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.sleepEfficiency}</span>
            <MetricTooltip copy={dict.tooltips.sleep_efficiency} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {sleepKpis.sleep_efficiency_avg_pct !== null
              ? `${sleepKpis.sleep_efficiency_avg_pct}%`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            WASO{" "}
            {hasAnyStages && chrono.avg_waso_min !== null ? `${chrono.avg_waso_min}m` : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.restorativeSleep}</span>
            <MetricTooltip copy={dict.tooltips.restorative_sleep} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {sleepKpis.restorative_sleep_avg_pct !== null
              ? `${sleepKpis.restorative_sleep_avg_pct}%`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {hasAnyStages
              ? `Deep ${chrono.avg_deep_min ?? "—"}m · REM ${chrono.avg_rem_min ?? "—"}m`
              : locale === "it"
                ? "Solo durata (Intervals.icu)"
                : "Duration only (Intervals.icu)"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.sleepCyclesLabel}</span>
            <MetricTooltip copy={dict.tooltips.sleep_hypnogram} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {selectedArch?.completed_cycles_count ?? "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {selectedArch?.avg_cycle_min !== null && selectedArch?.avg_cycle_min !== undefined
              ? `~${selectedArch.avg_cycle_min}m / cycle`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.circadianConsistency}</span>
            <MetricTooltip copy={dict.tooltips.circadian_consistency} labels={tooltipLabels} />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {sleepKpis.circadian.combined_sd_min !== null
              ? `±${sleepKpis.circadian.combined_sd_min}m`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            MSF {chrono.avg_midpoint_hhmm ?? "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="truncate">{dict.labels.socialJetlagLabel}</span>
            <MetricTooltip
              copy={dict.tooltips.social_jetlag}
              labels={tooltipLabels}
              align="right"
            />
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {chrono.social_jetlag_min !== null ? `${chrono.social_jetlag_min}m` : "—"}
            </span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${jetlagBadgeClass}`}>
              {chrono.social_jetlag_status}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {chrono.weekday_midpoint_hhmm ?? "—"} vs {chrono.weekend_midpoint_hhmm ?? "—"}
          </div>
        </article>
      </div>

      {/* Compact Night Selector Rail */}
      <RecordSelectorRail
        title={`${dict.tabs.sleep} (${sortedNights.length})`}
        items={sortedNights}
        selectedKey={selectedNight?.calendar_date ?? null}
        getKey={(s) => s.calendar_date}
        onSelect={setSelectedDate}
        prevLabel={locale === "it" ? "Notte più recente" : "Newer night"}
        nextLabel={locale === "it" ? "Notte precedente" : "Older night"}
        renderCard={(sleep) => {
          const totalStages =
            sleep.deep_sleep_sec +
            sleep.light_sleep_sec +
            sleep.rem_sleep_sec +
            sleep.awake_sec;
          const eff = totalStages > 0 ? computeSleepEfficiencyPct(sleep) : null;
          return (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {sleep.calendar_date}
                </span>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                  {sleep.sleep_score !== null ? `Score ${sleep.sleep_score}` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums text-[var(--text-muted)]">
                <strong className="text-[var(--text-primary)]">
                  {formatDuration(sleep.total_sleep_sec)}
                </strong>
                <span>{eff !== null ? `Eff ${eff}%` : "—"}</span>
                <span>
                  {sleep.avg_spo2_pct !== null ? `${sleep.avg_spo2_pct}%` : "—"}
                </span>
              </div>
              {totalStages > 0 && (
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                  {[
                    { sec: sleep.deep_sleep_sec, cls: "bg-indigo-500" },
                    { sec: sleep.light_sleep_sec, cls: "bg-sky-500" },
                    { sec: sleep.rem_sleep_sec, cls: "bg-emerald-400" },
                    { sec: sleep.awake_sec, cls: "bg-amber-400" },
                  ].map((seg, idx) =>
                    seg.sec > 0 ? (
                      <div
                        key={idx}
                        style={{ width: `${((seg.sec / totalStages) * 100).toFixed(1)}%` }}
                        className={seg.cls}
                      />
                    ) : null,
                  )}
                </div>
              )}
            </div>
          );
        }}
      />

      {/* PSG Hypnogram & Biometric Inspector for Selected Night */}
      {selectedNight && selectedArch && (
        <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <span>
                {dict.labels.sleepHypnogramTitle} · {selectedNight.calendar_date}
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_hypnogram} labels={tooltipLabels} />
            </div>
            <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {formatDuration(selectedNight.total_sleep_sec)}
              {selectedNight.nap_total_sec > 0
                ? ` (+${formatDuration(selectedNight.nap_total_sec)} nap)`
                : ""}
            </span>
          </div>

          {activeStreams ? (
            <SleepTimelineChart
              streams={activeStreams}
              events={respiratory?.events ?? []}
              hypnogramSegments={selectedArch.segments}
              totalWindowSec={selectedArch.total_window_sec}
              sleepStartIso={selectedArch.sleep_start_at}
              timezoneIana={selectedArch.timezone_iana}
              locale={locale}
              dict={dict}
            />
          ) : selectedArch.segments.length > 0 ? (
            <SleepHypnogramChart
              segments={selectedArch.segments}
              totalWindowSec={selectedArch.total_window_sec}
              sleepStartIso={selectedArch.sleep_start_at}
              timezoneIana={selectedArch.timezone_iana}
            />
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              {locale === "it"
                ? "Ipnogramma dettagliato non presente per questa notte; mostrati i riepiloghi fasi."
                : "Detailed hypnogram stages unavailable for this night; showing stage totals."}
            </p>
          )}

          <SleepStagesBar sleep={selectedNight} locale={locale} />

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{dict.labels.remLatencyLabel}</span>
                <MetricTooltip copy={dict.tooltips.rem_latency} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedArch.rem_latency_min !== null
                  ? `${selectedArch.rem_latency_min} min`
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{dict.labels.wasoLabel}</span>
                <MetricTooltip copy={dict.tooltips.sleep_waso} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedArch.waso_min !== null ? `${selectedArch.waso_min} min` : "—"}
                {selectedArch.awakening_index_per_h !== null
                  ? ` · ${selectedArch.awakening_index_per_h}/h`
                  : ""}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{dict.labels.fragmentationLabel}</span>
                <MetricTooltip copy={dict.tooltips.sleep_fragmentation} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedArch.transitions_per_h !== null
                  ? `${selectedArch.transitions_per_h} /h`
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>{dict.labels.deepContinuityLabel}</span>
                <MetricTooltip copy={dict.tooltips.deep_continuity} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedArch.avg_deep_bout_min !== null
                  ? `${selectedArch.avg_deep_bout_min}m`
                  : "—"}
                {selectedArch.longest_deep_bout_min !== null
                  ? ` (max ${selectedArch.longest_deep_bout_min}m)`
                  : ""}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">
                {locale === "it" ? "1ª/2ª Metà" : "1st/2nd Half"}
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                Deep {selectedArch.first_half_deep_pct ?? "—"}% · REM{" "}
                {selectedArch.second_half_rem_pct ?? "—"}%
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs sm:grid-cols-4">
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="text-[var(--text-muted)]">
                {locale === "it" ? "FC Notturna" : "Overnight HR"}
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedNight.avg_overnight_hr_bpm ?? "—"} bpm (min{" "}
                {selectedNight.lowest_overnight_hr_bpm ?? "—"})
              </div>
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>Resp</span>
                <MetricTooltip copy={dict.tooltips.overnight_respiration} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedNight.avg_respiration_brpm !== null
                  ? `${selectedNight.avg_respiration_brpm} brpm`
                  : "—"}
              </div>
            </div>
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
              <div className="flex items-center gap-1 text-[var(--text-muted)]">
                <span>SpO2</span>
                <MetricTooltip copy={dict.tooltips.overnight_spo2} labels={tooltipLabels} />
              </div>
              <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                {selectedNight.avg_spo2_pct !== null ? `${selectedNight.avg_spo2_pct}%` : "—"}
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
                {selectedNight.restless_moments_count ?? "—"}
              </div>
            </div>
          </div>

          {/* Respiratory Screening Summary Card */}
          {(respiratory ||
            selectedNight.respiratory_algorithm_version ||
            loadingStreamsDate === selectedNight.calendar_date) && (
            <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <span>
                    {locale === "it"
                      ? "Screening Respiratorio Multi-Segnale"
                      : "Multi-Signal Respiratory Screening"}
                  </span>
                  <MetricTooltip
                    copy={dict.tooltips.resp_screening_overview}
                    labels={tooltipLabels}
                  />
                </div>
                {respiratory && (
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                      severityBadgeMeta(respiratory.severity_band).className
                    }`}
                  >
                    {severityBadgeMeta(respiratory.severity_band).label}
                  </span>
                )}
              </div>

              {loadingStreamsDate === selectedNight.calendar_date && !activeStreams ? (
                <div className="h-24 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>eODI₃ / eODI₄</span>
                        <MetricTooltip
                          copy={dict.tooltips.resp_event_odi}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {(respiratory?.est_odi3_per_hour ?? selectedNight.est_odi3_per_hour) ?? "—"}
                        {" / "}
                        {(respiratory?.est_odi4_per_hour ?? selectedNight.est_odi4_per_hour) ?? "—"}{" "}
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">/h</span>
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>T90 · Min SpO₂</span>
                        <MetricTooltip
                          copy={dict.tooltips.resp_spo2_t90}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {Math.round(
                          (respiratory?.spo2_t90_sec ?? selectedNight.spo2_t90_sec ?? 0) / 60,
                        )}{" "}
                        min · {(respiratory?.spo2_min_pct ?? selectedNight.spo2_min_pct) ?? "—"}%
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="flex items-center gap-1 text-[var(--text-muted)]">
                        <span>CVHR</span>
                        <MetricTooltip
                          copy={dict.tooltips.resp_cvhr}
                          labels={tooltipLabels}
                        />
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {(respiratory?.cvhr_index_per_hour ?? selectedNight.cvhr_index_per_hour) ??
                          "—"}{" "}
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">/h</span>
                      </div>
                    </div>

                    <div className="rounded-md bg-[var(--bg-surface-muted)] p-2">
                      <div className="text-[var(--text-muted)]">
                        {locale === "it" ? "Copertura SpO₂" : "SpO₂ Coverage"}
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                        {(
                          (respiratory?.valid_spo2_sec ?? selectedNight.valid_spo2_sec ?? 0) / 3600
                        ).toFixed(1)}{" "}
                        h
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {locale === "it"
                      ? "Nota: screening esplorativo basato su ossimetria da polso (~1 campione/min), variazioni FC e movimento. Non misura il flusso aereo e non sostituisce una polisonnografia diagnostica."
                      : "Note: exploratory screening from wrist pulse oximetry (~1 sample/min), HR surges, and actigraphy. Does not measure airflow and is not a clinical diagnosis."}
                  </p>
                </>
              )}
            </div>
          )}
        </article>
      )}

      {/* Sleep Trend Charts */}
      <div
        className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          trendSeries.some((p) => p.estOdi3PerHour !== null) ? "lg:grid-cols-3" : ""
        }`}
      >
        <BiometricTrendChart
          title={dict.labels.sleepDuration}
          unit="h"
          points={trendSeries}
          accessor={(p) => p.sleepHours}
          strokeColor="#38bdf8"
          tooltip={dict.tooltips.sleep_duration}
          tooltipLabels={tooltipLabels}
          locale={locale}
        />
        <BiometricTrendChart
          title={dict.labels.sleepScoreLabel}
          unit="pts"
          points={trendSeries}
          accessor={(p) => p.sleepScore}
          strokeColor="#6366f1"
          tooltip={dict.tooltips.sleep_score}
          tooltipLabels={tooltipLabels}
          locale={locale}
        />
        {trendSeries.some((p) => p.estOdi3PerHour !== null) && (
          <BiometricTrendChart
            title="eODI₃"
            unit="/h"
            points={trendSeries}
            accessor={(p) => p.estOdi3PerHour}
            strokeColor="#f43f5e"
            tooltip={dict.tooltips.resp_event_odi}
            tooltipLabels={tooltipLabels}
            locale={locale}
          />
        )}
      </div>
    </section>
  );
}
