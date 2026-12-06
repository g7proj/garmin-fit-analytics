"use client";

import {
  Award,
  Check,
  Pencil,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { RecordSelectorRail } from "@/components/dashboard/record-selector-rail";
import { RouteMap } from "@/components/dashboard/route-map";
import { RunIntervalsCard } from "@/components/dashboard/run-intervals-card";
import { RunningPrBoard } from "@/components/dashboard/running-pr-board";
import { WorkoutTimelineChart } from "@/components/dashboard/workout-timeline-chart";
import {
  formatDuration,
  formatPaceFromMps,
  formatPaceSecPerKm as formatPaceSec,
} from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { ThemePreference } from "@/components/ui/theme-language-controls";
import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import {
  computeRelativeRunningPower,
  computeWeightRunningCorrelations,
} from "@/domain/analytics/body-composition-analytics";
import {
  compareTwoRuns,
  computeGapEfficiencyFactor,
  computeGradeAdjustedPaceSecPerKm,
} from "@/domain/analytics/running-advanced";
import {
  computeHeatAdjustedMetrics,
  detectRunIntervals,
} from "@/domain/analytics/running-weather-intervals";
import { buildRunningPrBoard } from "@/domain/analytics/personal-records";
import {
  analyzeSingleRunDetail,
  classifyRunSessionType,
  type RunSessionType,
} from "@/domain/analytics/workout-detail";
import type { HrZoneRange } from "@/domain/analytics/zone-calibration";
import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type {
  ParsedWorkoutDto,
  ParsedWorkoutStreamsDto,
} from "@/domain/ingestion/workout-dto";

export interface RunningWorkoutItem extends ParsedWorkoutDto {
  readonly id?: string;
  readonly entryName: string;
  readonly trimp_banister: number | null;
  readonly notes?: string | null;
  readonly session_rpe?: number | null;
  readonly weather_temp_c?: number | null;
  readonly weather_humidity_pct?: number | null;
  readonly weather_wind_mps?: number | null;
  readonly weather_condition?: string | null;
  readonly warnings: readonly string[];
}

interface RunningTabViewProps {
  readonly workouts: readonly RunningWorkoutItem[];
  readonly calibratedZones: readonly HrZoneRange[];
  readonly dailyBiometrics?: readonly ParsedDailyBiometricDto[] | undefined;
  readonly profileBodyMassKg?: number | null | undefined;
  readonly isAuthenticatedDb: boolean;
  readonly theme: ThemePreference;
  readonly locale: Locale;
  readonly dict: UiDictionary;
  readonly onWorkoutMetadataSaved: (
    sourceFileHash: string,
    patch: { title: string | null; session_rpe: number | null; notes: string | null },
  ) => void;
}

type PeriodFilter = "30d" | "90d" | "all";
type DistanceFilter = "all" | "short" | "medium" | "long";
type SortBy = "date" | "distance" | "pace" | "ef";

function sessionBadgeMeta(
  sessionType: RunSessionType,
  locale: Locale,
): { label: string; className: string } {
  switch (sessionType) {
    case "recovery":
      return {
        label: locale === "it" ? "Rigenerante" : "Recovery",
        className: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      };
    case "easy_aerobic":
      return {
        label: locale === "it" ? "Lento Z2" : "Easy Z2",
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      };
    case "long_run":
      return {
        label: locale === "it" ? "Lungo" : "Long Run",
        className: "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
      };
    case "tempo":
      return {
        label: locale === "it" ? "Medio / Tempo" : "Tempo",
        className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      };
    case "threshold_intervals":
      return {
        label: locale === "it" ? "Soglia / Qualità" : "Threshold",
        className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
      };
  }
}

const ZONE_BAR_COLORS: Record<"Z1" | "Z2" | "Z3" | "Z4" | "Z5", string> = {
  Z1: "bg-sky-500",
  Z2: "bg-emerald-500",
  Z3: "bg-amber-500",
  Z4: "bg-orange-500",
  Z5: "bg-rose-500",
};

export function RunningTabView({
  workouts,
  calibratedZones,
  dailyBiometrics = [],
  profileBodyMassKg = null,
  isAuthenticatedDb,
  theme,
  locale,
  dict,
  onWorkoutMetadataSaved,
}: RunningTabViewProps) {
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>("all");
  const [distanceFilter, setDistanceFilter] = useState<DistanceFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("date");
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [compareHashA, setCompareHashA] = useState<string | null>(null);
  const [compareHashB, setCompareHashB] = useState<string | null>(null);

  // Journal editing state
  const [editingHash, setEditingHash] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftRpe, setDraftRpe] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [savingJournal, setSavingJournal] = useState(false);
  const [streamsById, setStreamsById] = useState<
    Record<string, ParsedWorkoutStreamsDto | null>
  >({});
  const [loadingStreamId, setLoadingStreamId] = useState<string | null>(null);

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const filteredWorkouts = useMemo(() => {
    const latestDateStr = workouts[0]?.local_date;
    const refMs = latestDateStr ? Date.parse(`${latestDateStr}T00:00:00Z`) : 0;

    const list = workouts.filter((w) => {
      if (periodFilter !== "all" && refMs > 0) {
        const days = Math.round((refMs - Date.parse(`${w.local_date}T00:00:00Z`)) / 86_400_000);
        const cap = periodFilter === "30d" ? 30 : 90;
        if (days > cap) return false;
      }
      if (distanceFilter === "short" && w.distance_m >= 6000) return false;
      if (distanceFilter === "medium" && (w.distance_m < 6000 || w.distance_m > 12_000)) {
        return false;
      }
      if (distanceFilter === "long" && w.distance_m <= 12_000) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "distance") return b.distance_m - a.distance_m;
      if (sortBy === "pace") return (b.avg_speed_mps ?? 0) - (a.avg_speed_mps ?? 0);
      if (sortBy === "ef") {
        const efA = computeAerobicEfficiencyFactor(a.avg_speed_mps, a.avg_hr_bpm) ?? 0;
        const efB = computeAerobicEfficiencyFactor(b.avg_speed_mps, b.avg_hr_bpm) ?? 0;
        return efB - efA;
      }
      return b.started_at.localeCompare(a.started_at);
    });
  }, [workouts, periodFilter, distanceFilter, sortBy]);

  const selectedWorkout = useMemo(() => {
    if (selectedHash) {
      const found = filteredWorkouts.find((w) => w.source_file_hash === selectedHash);
      if (found) return found;
    }
    return filteredWorkouts[0] ?? null;
  }, [filteredWorkouts, selectedHash]);

  const selectedWorkoutId = selectedWorkout?.id ?? null;
  const cachedWorkoutStreams = selectedWorkoutId ? streamsById[selectedWorkoutId] : undefined;

  useEffect(() => {
    if (
      !isAuthenticatedDb ||
      !selectedWorkoutId ||
      selectedWorkout?.streams ||
      cachedWorkoutStreams !== undefined
    ) {
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      if (!active) return;
      setLoadingStreamId(selectedWorkoutId);
      void fetch(`/api/v1/workouts/${encodeURIComponent(selectedWorkoutId)}/streams`, {
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : { streams: null }))
        .then((json: { streams?: ParsedWorkoutStreamsDto | null }) => {
          if (!active) return;
          setStreamsById((prev) => ({
            ...prev,
            [selectedWorkoutId]: json.streams ?? null,
          }));
        })
        .catch(() => {
          if (!active) return;
          setStreamsById((prev) => ({ ...prev, [selectedWorkoutId]: null }));
        })
        .finally(() => {
          if (active) {
            setLoadingStreamId((prev) => (prev === selectedWorkoutId ? null : prev));
          }
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isAuthenticatedDb, selectedWorkoutId, selectedWorkout?.streams, cachedWorkoutStreams]);

  const activeWorkoutStreams = selectedWorkout
    ? (selectedWorkout.streams ?? (selectedWorkout.id ? (streamsById[selectedWorkout.id] ?? null) : null))
    : null;

  const detail = useMemo(
    () =>
      selectedWorkout
        ? analyzeSingleRunDetail(selectedWorkout, workouts, calibratedZones)
        : null,
    [selectedWorkout, workouts, calibratedZones],
  );

  const selectedGapSecPerKm = useMemo(
    () =>
      selectedWorkout
        ? computeGradeAdjustedPaceSecPerKm(
            selectedWorkout.distance_m,
            selectedWorkout.moving_duration_sec,
            selectedWorkout.elevation_gain_m,
            selectedWorkout.elevation_loss_m,
          )
        : null,
    [selectedWorkout],
  );

  const selectedGapEf = useMemo(
    () =>
      selectedWorkout
        ? computeGapEfficiencyFactor(
            selectedWorkout.distance_m,
            selectedWorkout.moving_duration_sec,
            selectedWorkout.elevation_gain_m,
            selectedWorkout.elevation_loss_m,
            selectedWorkout.avg_hr_bpm,
          )
        : null,
    [selectedWorkout],
  );

  const relativePower = useMemo(
    () =>
      selectedWorkout
        ? computeRelativeRunningPower(
            selectedWorkout.avg_power_watts,
            selectedWorkout.local_date,
            dailyBiometrics,
            profileBodyMassKg,
          )
        : null,
    [selectedWorkout, dailyBiometrics, profileBodyMassKg],
  );

  const weightCorr = useMemo(
    () => computeWeightRunningCorrelations(workouts, dailyBiometrics),
    [workouts, dailyBiometrics],
  );

  const heatAdjusted = useMemo(
    () =>
      selectedWorkout
        ? computeHeatAdjustedMetrics({
            avgSpeed_mps: selectedWorkout.avg_speed_mps,
            avgHr_bpm: selectedWorkout.avg_hr_bpm,
            temp_c: selectedWorkout.weather_temp_c,
            humidity_pct: selectedWorkout.weather_humidity_pct,
          })
        : null,
    [selectedWorkout],
  );

  const intervalAnalysis = useMemo(
    () =>
      selectedWorkout
        ? detectRunIntervals(selectedWorkout, activeWorkoutStreams)
        : null,
    [selectedWorkout, activeWorkoutStreams],
  );

  const runningPrBoard = useMemo(
    () => buildRunningPrBoard(workouts),
    [workouts],
  );

  const runComparison = useMemo(() => {
    if (workouts.length < 2) return null;
    const runB =
      (compareHashB
        ? workouts.find((w) => w.source_file_hash === compareHashB)
        : undefined) ?? workouts[0];
    const runA =
      (compareHashA
        ? workouts.find((w) => w.source_file_hash === compareHashA)
        : undefined) ?? workouts[1];
    if (!runA || !runB) return null;
    return compareTwoRuns(runA, runB);
  }, [workouts, compareHashA, compareHashB]);

  function openJournalEditor(w: RunningWorkoutItem) {
    setEditingHash(w.source_file_hash);
    setDraftTitle(w.title ?? "");
    setDraftRpe(w.session_rpe !== null && w.session_rpe !== undefined ? String(w.session_rpe) : "");
    setDraftNotes(w.notes ?? "");
  }

  async function saveJournal(w: RunningWorkoutItem) {
    const parsedRpe = draftRpe.trim().length > 0 ? Number(draftRpe) : null;
    if (parsedRpe !== null && (!Number.isFinite(parsedRpe) || parsedRpe < 1 || parsedRpe > 10)) {
      return;
    }
    const patch = {
      title: draftTitle.trim().length > 0 ? draftTitle.trim() : null,
      session_rpe: parsedRpe !== null ? Math.round(parsedRpe * 10) / 10 : null,
      notes: draftNotes.trim().length > 0 ? draftNotes.trim() : null,
    };

    setSavingJournal(true);
    try {
      if (isAuthenticatedDb && w.id) {
        await fetch(`/api/v1/workouts/${w.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
      }
      onWorkoutMetadataSaved(w.source_file_hash, patch);
      setEditingHash(null);
    } finally {
      setSavingJournal(false);
    }
  }

  if (workouts.length === 0) {
    return (
      <p className="text-sm text-[var(--text-muted)]">
        {locale === "it" ? "Nessuna corsa caricata." : "No workouts decoded yet."}
      </p>
    );
  }

  const isEditingCurrent =
    selectedWorkout !== null && editingHash === selectedWorkout.source_file_hash;

  // Compute min/max pace across splits for proportional bar rendering.
  const validPaces = (detail?.splits ?? [])
    .map((s) => s.paceSecPerKm)
    .filter((p): p is number => p !== null && p > 0);
  const fastestSplitPace = validPaces.length > 0 ? Math.min(...validPaces) : 240;
  const slowestSplitPace = validPaces.length > 0 ? Math.max(...validPaces) : 420;
  const paceSpan = Math.max(15, slowestSplitPace - fastestSplitPace);

  return (
    <section className="space-y-4">
      <RecordSelectorRail
        title={`${dict.tabs.running} (${filteredWorkouts.length})`}
        items={filteredWorkouts}
        selectedKey={selectedWorkout?.source_file_hash ?? null}
        getKey={(w) => w.source_file_hash}
        onSelect={setSelectedHash}
        prevLabel={locale === "it" ? "Corsa più recente" : "Newer run"}
        nextLabel={locale === "it" ? "Corsa precedente" : "Older run"}
        controls={
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {(["30d", "90d", "all"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriodFilter(p)}
                className={`min-h-8 rounded-md border px-2 font-medium transition ${
                  periodFilter === p
                    ? "border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                {p === "all" ? (locale === "it" ? "Tutte" : "All") : p}
              </button>
            ))}

            <select
              value={distanceFilter}
              onChange={(e) => setDistanceFilter(e.target.value as DistanceFilter)}
              aria-label="Filter by distance"
              className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="all">{locale === "it" ? "Ogni dist." : "Any dist."}</option>
              <option value="short">&lt; 6 km</option>
              <option value="medium">6–12 km</option>
              <option value="long">&gt; 12 km</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              aria-label="Sort workouts"
              className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="date">{locale === "it" ? "Recenti" : "Newest"}</option>
              <option value="distance">{locale === "it" ? "Distanza" : "Distance"}</option>
              <option value="pace">{locale === "it" ? "Passo" : "Pace"}</option>
              <option value="ef">EF</option>
            </select>
          </div>
        }
        renderCard={(w) => {
          const badge = sessionBadgeMeta(classifyRunSessionType(w), locale);
          return (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {w.local_date}
                </span>
                <span
                  className={`truncate rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>
              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)]">
                <span className="truncate">
                  {w.title ?? w.sport_category.replace("_", " ")}
                </span>
                {w.weather_temp_c !== null && w.weather_temp_c !== undefined && (
                  <span className="shrink-0 tabular-nums text-sky-600 dark:text-sky-400">
                    {w.weather_temp_c}°C
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-1 tabular-nums text-[11px] text-[var(--text-muted)]">
                <strong className="text-[var(--text-primary)]">
                  {(w.distance_m / 1000).toFixed(2)} km
                </strong>
                <span>{formatPaceFromMps(w.avg_speed_mps)}</span>
                <span>{w.avg_hr_bpm ? `${w.avg_hr_bpm} bpm` : "—"}</span>
              </div>
            </div>
          );
        }}
      />

      {/* DETAIL PANEL */}
      <div className="space-y-4">
        {selectedWorkout && detail ? (
          <>
            {/* 1. Header + Subjective Journal (Title, RPE, Notes) */}
            <article className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold capitalize text-[var(--text-primary)]">
                      {selectedWorkout.title ?? selectedWorkout.sport_category.replace("_", " ")}
                    </h2>
                    <span
                      className={`rounded border px-2 py-0.5 text-xs font-semibold ${
                        sessionBadgeMeta(detail.sessionType, locale).className
                      }`}
                    >
                      {sessionBadgeMeta(detail.sessionType, locale).label}
                    </span>
                    {selectedWorkout.session_rpe !== null &&
                      selectedWorkout.session_rpe !== undefined && (
                        <span className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                          RPE {selectedWorkout.session_rpe}/10
                        </span>
                      )}
                    {(selectedWorkout.weather_temp_c !== null &&
                      selectedWorkout.weather_temp_c !== undefined) ||
                    selectedWorkout.weather_condition ||
                    (selectedWorkout.weather_humidity_pct !== null &&
                      selectedWorkout.weather_humidity_pct !== undefined) ||
                    (selectedWorkout.weather_wind_mps !== null &&
                      selectedWorkout.weather_wind_mps !== undefined) ? (
                      <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-xs font-medium tabular-nums text-sky-700 dark:text-sky-300">
                        {[
                          selectedWorkout.weather_temp_c !== null &&
                          selectedWorkout.weather_temp_c !== undefined
                            ? `${selectedWorkout.weather_temp_c}°C`
                            : null,
                          selectedWorkout.weather_humidity_pct !== null &&
                          selectedWorkout.weather_humidity_pct !== undefined
                            ? `${selectedWorkout.weather_humidity_pct}%`
                            : null,
                          selectedWorkout.weather_wind_mps !== null &&
                          selectedWorkout.weather_wind_mps !== undefined
                            ? `${selectedWorkout.weather_wind_mps} m/s`
                            : null,
                          selectedWorkout.weather_condition ?? null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    ) : null}
                    {heatAdjusted && heatAdjusted.heatBand !== "optimal" && (
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                        {locale === "it"
                          ? heatAdjusted.heatBand === "extreme"
                            ? "Caldo Estremo"
                            : heatAdjusted.heatBand === "high"
                              ? "Caldo Elevato"
                              : heatAdjusted.heatBand === "moderate"
                                ? "Caldo Moderato"
                                : "Caldo Lieve"
                          : heatAdjusted.heatBand === "extreme"
                            ? "Extreme Heat"
                            : heatAdjusted.heatBand === "high"
                              ? "High Heat"
                              : heatAdjusted.heatBand === "moderate"
                                ? "Moderate Heat"
                                : "Mild Heat"}{" "}
                        · Td {heatAdjusted.dewPoint_c}°C
                      </span>
                    )}
                    {relativePower && (
                      <span
                        title={
                          relativePower.sourceDate
                            ? `${locale === "it" ? "Peso del" : "Mass on"} ${relativePower.sourceDate}: ${relativePower.massKg} kg`
                            : `${locale === "it" ? "Peso profilo" : "Profile mass"}: ${relativePower.massKg} kg`
                        }
                        className="rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-indigo-700 dark:text-indigo-300"
                      >
                        {selectedWorkout.avg_power_watts} W · {relativePower.wattsPerKg} W/kg
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    {selectedWorkout.local_date} · {selectedWorkout.timezone_iana} ·{" "}
                    {selectedWorkout.source_format.toUpperCase()}
                  </p>
                  {selectedWorkout.notes && !isEditingCurrent && (
                    <p className="mt-2 rounded-md bg-[var(--bg-surface-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                      {selectedWorkout.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 py-1 font-mono text-xs tabular-nums text-[var(--text-primary)]">
                    <span>TRIMP {selectedWorkout.trimp_banister ?? "—"}</span>
                    <MetricTooltip copy={dict.tooltips.trimp} labels={tooltipLabels} />
                  </span>
                  {!isEditingCurrent && (
                    <button
                      type="button"
                      onClick={() => openJournalEditor(selectedWorkout)}
                      aria-label="Edit workout title, RPE, and notes"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{locale === "it" ? "Note & RPE" : "Notes & RPE"}</span>
                    </button>
                  )}
                </div>
              </div>

              {isEditingCurrent && (
                <div className="space-y-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] p-3 text-xs">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="text-[var(--text-muted)]">
                        {locale === "it" ? "Titolo uscita" : "Workout Title"}
                      </span>
                      <input
                        type="text"
                        maxLength={160}
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder={locale === "it" ? "Es. Medio 8 km" : "e.g. Tempo 8 km"}
                        className="min-h-10 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                        <span>RPE (1–10)</span>
                        <MetricTooltip copy={dict.tooltips.session_rpe} labels={tooltipLabels} />
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        step={0.5}
                        value={draftRpe}
                        onChange={(e) => setDraftRpe(e.target.value)}
                        placeholder="6.5"
                        className="min-h-10 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 tabular-nums text-[var(--text-primary)]"
                      />
                    </label>
                  </div>

                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--text-muted)]">
                      {locale === "it" ? "Sensazioni / Scarpe / Meteo" : "Notes / Shoes / Weather"}
                    </span>
                    <textarea
                      rows={2}
                      maxLength={4000}
                      value={draftNotes}
                      onChange={(e) => setDraftNotes(e.target.value)}
                      className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-[var(--text-primary)]"
                    />
                  </label>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingHash(null)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-[var(--text-secondary)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{locale === "it" ? "Annulla" : "Cancel"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingJournal}
                      onClick={() => void saveJournal(selectedWorkout)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md bg-indigo-600 px-3 font-semibold text-white hover:bg-indigo-500"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{locale === "it" ? "Salva" : "Save"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 2. Primary & Physiological KPI Grid (8 tiles) */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">
                    {locale === "it" ? "Distanza" : "Distance"}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {(selectedWorkout.distance_m / 1000).toFixed(2)} km
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    +{selectedWorkout.elevation_gain_m ?? 0}m / -{selectedWorkout.elevation_loss_m ?? 0}m
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">
                    {locale === "it" ? "Durata Attiva" : "Moving Time"}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {formatDuration(selectedWorkout.moving_duration_sec)}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    {detail.pausedDurationSec > 0
                      ? `${locale === "it" ? "Pause" : "Paused"}: ${formatDuration(detail.pausedDurationSec)}`
                      : `${selectedWorkout.kilocalories ?? "—"} kcal`}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>{locale === "it" ? "Passo Medio" : "Avg Pace"}</span>
                    <MetricTooltip copy={dict.tooltips.grade_adjusted_pace} labels={tooltipLabels} />
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {formatPaceFromMps(selectedWorkout.avg_speed_mps)}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    GAP {formatPaceSec(selectedGapSecPerKm)}
                    {selectedGapEf !== null ? ` · EF ${selectedGapEf}` : ""}
                    {heatAdjusted && heatAdjusted.slowdownPct >= 0.5
                      ? ` · ${locale === "it" ? "Caldo" : "Heat-Adj"} ${formatPaceSec(heatAdjusted.heatAdjustedPaceSecPerKm)}`
                      : ""}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">Avg / Max HR</div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {selectedWorkout.avg_hr_bpm ?? "—"} / {selectedWorkout.max_hr_bpm ?? "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">bpm</div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>Efficiency (EF)</span>
                    <MetricTooltip
                      copy={
                        heatAdjusted && heatAdjusted.slowdownPct >= 0.5
                          ? dict.tooltips.heat_adjusted_ef
                          : dict.tooltips.efficiency_factor
                      }
                      labels={tooltipLabels}
                    />
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {detail.efficiencyFactor ?? "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-emerald-700 dark:text-emerald-300">
                    {heatAdjusted &&
                    heatAdjusted.heatAdjustedEf !== null &&
                    heatAdjusted.slowdownPct >= 0.5
                      ? `${locale === "it" ? "Norm. Caldo" : "Heat-Adj EF"} ${heatAdjusted.heatAdjustedEf} (+${heatAdjusted.slowdownPct}%)`
                      : detail.efDeltaPct !== null
                        ? `${detail.efDeltaPct >= 0 ? "+" : ""}${detail.efDeltaPct}% vs 30d`
                        : "m/min/bpm"}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>{locale === "it" ? "Deriva FC" : "Cardiac Drift"}</span>
                    <MetricTooltip copy={dict.tooltips.aerobic_decoupling} labels={tooltipLabels} />
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {detail.cardiacDriftPct !== null ? `${detail.cardiacDriftPct}%` : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    {detail.driftStatus === "sensor_dropout"
                      ? locale === "it"
                        ? "Sensore FC anomalo"
                        : "HR sensor dropout"
                      : detail.driftStatus === "non_steady"
                        ? locale === "it"
                          ? "Ritmo variabile / Test"
                          : "Non-steady / Test"
                        : detail.driftStatus === "too_short"
                          ? "< 30m steady"
                          : detail.driftStatus === "coupled"
                            ? locale === "it"
                              ? "Tenuta ottima (<5%)"
                              : "Coupled (<5%)"
                            : locale === "it"
                              ? "Deriva (>5%)"
                              : "High drift (>5%)"}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">
                    {locale === "it" ? "Cadenza & Falcata" : "Cadence & Stride"}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {detail.cadenceSpm !== null ? `${detail.cadenceSpm} spm` : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    {detail.strideLength_m !== null ? `${detail.strideLength_m} m` : "—"}
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">Training Effect</div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text-primary)]">
                    {selectedWorkout.training_effect_aerobic !== null
                      ? `Ae ${selectedWorkout.training_effect_aerobic}`
                      : `${selectedWorkout.kilocalories ?? "—"} kcal`}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                    {selectedWorkout.training_effect_anaerobic !== null
                      ? `An ${selectedWorkout.training_effect_anaerobic}`
                      : locale === "it"
                        ? " Energia"
                        : "Energy"}
                  </div>
                </div>
              </div>

              {(weightCorr.pearsonMassVsEf !== null || weightCorr.pearsonMassVsVo2 !== null) && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2 text-[11px] tabular-nums text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {locale === "it" ? "Correlazione Peso ↔ Corsa:" : "Weight ↔ Run Correlation:"}
                  </span>
                  {weightCorr.pearsonMassVsEf !== null && (
                    <span>
                      {locale === "it" ? "Peso vs EF" : "Mass vs EF"}: r ={" "}
                      <strong>{weightCorr.pearsonMassVsEf}</strong> (n={weightCorr.sampleCountEf})
                    </span>
                  )}
                  {weightCorr.pearsonMassVsVo2 !== null && (
                    <span>
                      {locale === "it" ? "Peso vs VO2Max" : "Mass vs VO2Max"}: r ={" "}
                      <strong>{weightCorr.pearsonMassVsVo2}</strong> (n={weightCorr.sampleCountVo2})
                    </span>
                  )}
                </div>
              )}

              {/* 3. Interactive Route Map */}
              {selectedWorkout.route_polyline && (
                <RouteMap
                  encodedPolyline={selectedWorkout.route_polyline}
                  theme={theme}
                  locale={locale}
                />
              )}
            </article>

            {/* 3b. Intra-Run Telemetry Streams Chart */}
            {loadingStreamId === selectedWorkout.id && !activeWorkoutStreams ? (
              <div className="h-56 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]" />
            ) : (
              activeWorkoutStreams && (
                <WorkoutTimelineChart
                  streams={activeWorkoutStreams}
                  locale={locale}
                  dict={dict}
                />
              )
            )}

            {/* 3c. Automatic Interval / Repeat Analysis */}
            {intervalAnalysis && (
              <RunIntervalsCard
                analysis={intervalAnalysis}
                locale={locale}
                dict={dict}
              />
            )}

            {/* 4. Proportional HR Zone Breakdown */}
            <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {locale === "it"
                    ? "Distribuzione Zone Cardiache"
                    : "Heart Rate Zone Distribution"}
                </h3>
                <MetricTooltip copy={dict.tooltips.zone_calibration} labels={tooltipLabels} />
              </div>

              <div className="mt-3 space-y-2 text-xs">
                {detail.zoneBreakdown.map((zb) => (
                  <div key={zb.zone} className="grid grid-cols-12 items-center gap-2">
                    <div className="col-span-4 flex items-baseline justify-between pr-1 sm:col-span-3">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {zb.zone} <span className="font-normal text-[var(--text-muted)]">{zb.label}</span>
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                        {zb.minHr_bpm}–{zb.maxHr_bpm}
                      </span>
                    </div>
                    <div className="col-span-5 h-3 overflow-hidden rounded-sm bg-[var(--bg-surface-muted)] sm:col-span-6">
                      <div
                        className={`h-full ${ZONE_BAR_COLORS[zb.zone]}`}
                        style={{ width: `${Math.min(100, zb.sharePct)}%` }}
                      />
                    </div>
                    <div className="col-span-3 flex justify-end gap-2 tabular-nums text-[var(--text-secondary)]">
                      <span>{formatDuration(zb.durationSec)}</span>
                      <strong className="w-10 text-right text-[var(--text-primary)]">
                        {zb.sharePct}%
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            {/* 5. Visual Splits & Pacing Strategy */}
            {detail.splits.length > 0 && (
              <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      {locale === "it" ? "Split & Analisi Passo" : "Splits & Pacing Analysis"}
                    </h3>
                    <MetricTooltip copy={dict.tooltips.pacing_strategy} labels={tooltipLabels} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    {detail.splitStrategy && detail.splitDiffSecPerKm !== null && (
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold ${
                          detail.splitStrategy === "negative_split"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : detail.splitStrategy === "even_split"
                              ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {detail.splitStrategy === "negative_split"
                          ? "Negative Split"
                          : detail.splitStrategy === "even_split"
                            ? "Even Split"
                            : "Positive Split"}{" "}
                        ({detail.splitDiffSecPerKm >= 0 ? "+" : ""}
                        {detail.splitDiffSecPerKm} s/km)
                      </span>
                    )}
                    {detail.paceConsistencyPct !== null && (
                      <span className="rounded-md bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[var(--text-secondary)]">
                        {locale === "it" ? "Regolarità" : "Consistency"}:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {detail.paceConsistencyPct}%
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 pr-2">#</th>
                        <th className="py-2 pr-2">{locale === "it" ? "Dist" : "Dist"}</th>
                        <th className="py-2 pr-3">{locale === "it" ? "Passo" : "Pace"}</th>
                        <th className="w-36 py-2 pr-3">{locale === "it" ? "Velocità rel." : "Pace Bar"}</th>
                        <th className="py-2 pr-2">Avg / Max HR</th>
                        <th className="py-2 pr-2">Cad</th>
                        <th className="py-2 text-right">+Elev</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                      {detail.splits.map((sp) => {
                        const speedRatio =
                          sp.paceSecPerKm !== null
                            ? Math.max(
                                18,
                                Math.round(
                                  (1 - (sp.paceSecPerKm - fastestSplitPace) / paceSpan) * 100,
                                ),
                              )
                            : 0;
                        return (
                          <tr key={sp.lapIndex}>
                            <td className="py-2 pr-2 font-medium text-[var(--text-primary)]">
                              <span className="inline-flex items-center gap-1">
                                <span>{sp.lapIndex + 1}</span>
                                {sp.isBestLap && (
                                  <Award
                                    className="h-3.5 w-3.5 text-amber-500"
                                    aria-label="Fastest lap"
                                  />
                                )}
                              </span>
                            </td>
                            <td className="py-2 pr-2">{sp.distanceKm.toFixed(2)} km</td>
                            <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">
                              {formatPaceSec(sp.paceSecPerKm)}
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
                            <td className="py-2 pr-2">
                              {sp.avgHr_bpm ?? "—"}
                              {sp.maxHr_bpm ? ` / ${sp.maxHr_bpm}` : ""}
                            </td>
                            <td className="py-2 pr-2">{sp.cadenceSpm ?? "—"}</td>
                            <td className="py-2 text-right">
                              {sp.elevationGain_m !== null ? `+${Math.round(sp.elevationGain_m)}m` : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </article>
            )}

            <RunningPrBoard
              board={runningPrBoard}
              locale={locale}
              dict={dict}
              onSelectWorkout={(hash) => {
                setSelectedHash(hash);
              }}
            />

            {runComparison && (
              <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {dict.labels.runComparisonTitle}
                </h3>

                <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--text-muted)]">{dict.labels.runBaselineLabel}</span>
                    <select
                      value={runComparison.runA.source_file_hash}
                      onChange={(e) => setCompareHashA(e.target.value)}
                      className="min-h-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {workouts.map((w) => (
                        <option key={w.source_file_hash} value={w.source_file_hash}>
                          {w.local_date} · {(w.distance_m / 1000).toFixed(1)}km ·{" "}
                          {w.title ?? w.sport_category}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[var(--text-muted)]">{dict.labels.runTargetLabel}</span>
                    <select
                      value={runComparison.runB.source_file_hash}
                      onChange={(e) => setCompareHashB(e.target.value)}
                      className="min-h-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 text-xs text-[var(--text-primary)]"
                    >
                      {workouts.map((w) => (
                        <option key={w.source_file_hash} value={w.source_file_hash}>
                          {w.local_date} · {(w.distance_m / 1000).toFixed(1)}km ·{" "}
                          {w.title ?? w.sport_category}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                  <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                    <div className="text-[var(--text-muted)]">
                      {locale === "it" ? "Distanza" : "Distance"}
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                      {runComparison.distanceDeltaM >= 0 ? "+" : ""}
                      {(runComparison.distanceDeltaM / 1000).toFixed(2)} km
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                    <div className="text-[var(--text-muted)]">
                      {locale === "it" ? "Δ Passo" : "Pace Δ"}
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                      {runComparison.paceDeltaSecPerKm !== null
                        ? `${runComparison.paceDeltaSecPerKm > 0 ? "+" : ""}${runComparison.paceDeltaSecPerKm} s/km`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                    <div className="text-[var(--text-muted)]">Δ GAP</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                      {runComparison.gapDeltaSecPerKm !== null
                        ? `${runComparison.gapDeltaSecPerKm > 0 ? "+" : ""}${runComparison.gapDeltaSecPerKm} s/km`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                    <div className="text-[var(--text-muted)]">Δ HR</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                      {runComparison.hrDeltaBpm !== null
                        ? `${runComparison.hrDeltaBpm > 0 ? "+" : ""}${runComparison.hrDeltaBpm} bpm`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
                    <div className="text-[var(--text-muted)]">Δ EF</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                      {runComparison.efDelta !== null
                        ? `${runComparison.efDelta > 0 ? "+" : ""}${runComparison.efDelta}`
                        : "—"}
                    </div>
                  </div>
                </div>
              </article>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
