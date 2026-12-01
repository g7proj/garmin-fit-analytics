"use client";

import {
  Activity,
  AlertTriangle,
  Check,
  Dumbbell,
  FileWarning,
  HeartPulse,
  LogIn,
  LogOut,
  MoonStar,
  Pencil,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import Link from "next/link";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  BiometricTrendChart,
  SleepStagesBar,
} from "@/components/dashboard/biometrics-charts";
import { RunningInsightsCards } from "@/components/dashboard/running-insights-cards";
import { buildSampleHybridWeek } from "@/components/dashboard/sample-hybrid-week";
import { ZoneCalibrationCard } from "@/components/dashboard/zone-calibration-card";
import { UI_TRANSLATIONS } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import {
  LanguageToggle,
  ThemeToggle,
  useLocalePreference,
  useThemePreference,
} from "@/components/ui/theme-language-controls";
import {
  buildPerformanceTrajectories,
  buildRecoveryCorrelationSummary,
} from "@/domain/analytics/correlation-forecast";
import {
  buildHybridAnalyticsSnapshot,
} from "@/domain/analytics/hybrid-readiness";
import {
  buildAerobicDriftSummary,
  buildRunningBenchmarks,
  buildWeeklyRunningSummary,
} from "@/domain/analytics/running-insights";
import { buildHrZoneCalibration } from "@/domain/analytics/zone-calibration";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import {
  applyStrengthSetEdit,
  buildAlignedBiometricTrendSeries,
  summarizeBiometricWindow,
} from "@/domain/biometrics/trends";
import { decodeGooglePolyline } from "@/domain/ingestion/polyline";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

interface PreviewWorkout extends ParsedWorkoutDto {
  readonly id?: string;
  readonly entryName: string;
  readonly trimp_banister: number | null;
  readonly warnings: readonly string[];
}

interface PreviewError {
  readonly entryName: string;
  readonly errorCode: string;
  readonly message: string;
}

interface PreviewPayload {
  readonly workouts: PreviewWorkout[];
  readonly sleepRecords: ParsedSleepRecordDto[];
  readonly dailyBiometrics: ParsedDailyBiometricDto[];
  readonly skippedMetadataCount?: number;
  readonly errors: PreviewError[];
}

type TabKey = "today" | "workouts" | "lifting" | "sleep";

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

function formatPaceFromSeconds(secPerKm: number | null): string {
  if (!secPerKm || secPerKm <= 0) return "—";
  const min = Math.floor(secPerKm / 60);
  const sec = Math.round(secPerKm % 60);
  return `${min}:${String(sec).padStart(2, "0")} /km`;
}

function formatPacePerKm(speedMps: number | null): string {
  if (!speedMps || speedMps <= 0) return "—";
  return formatPaceFromSeconds(1000 / speedMps);
}

function PolylineSvgPreview({ encoded }: { readonly encoded: string }) {
  const pathData = useMemo(() => {
    const coords = decodeGooglePolyline(encoded);
    if (coords.length < 2) return null;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const [lat, lng] of coords) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }

    const latSpan = Math.max(0.0001, maxLat - minLat);
    const lngSpan = Math.max(0.0001, maxLng - minLng);
    const pad = 10;
    const width = 220;
    const height = 100;

    const points = coords.map(([lat, lng]) => {
      const x = pad + ((lng - minLng) / lngSpan) * (width - pad * 2);
      const y = height - pad - ((lat - minLat) / latSpan) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    return `M ${points.join(" L ")}`;
  }, [encoded]);

  if (!pathData) return null;

  return (
    <svg
      viewBox="0 0 220 100"
      className="h-24 w-full rounded-xl border border-slate-800 bg-slate-950/80"
      role="img"
      aria-label="Workout GPS route polyline"
    >
      <path
        d={pathData}
        fill="none"
        stroke="#10b981"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function TelemetryInspector() {
  const [theme, setTheme] = useThemePreference();
  const [locale, setLocale] = useLocalePreference();
  const dict = UI_TRANSLATIONS[locale];
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("today");
  const [trendWindow, setTrendWindow] = useState<7 | 30>(7);
  const [selectedWorkoutIdx, setSelectedWorkoutIdx] = useState(0);
  const [isAuthenticatedDb, setIsAuthenticatedDb] = useState(false);
  const [profileHr, setProfileHr] = useState<{
    max_hr_bpm: number | null;
    resting_hr_fallback_bpm: number | null;
  }>({ max_hr_bpm: null, resting_hr_fallback_bpm: null });
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [editingSetKey, setEditingSetKey] = useState<string | null>(null);
  const [editSlug, setEditSlug] = useState("");
  const [editReps, setEditReps] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [data, setData] = useState<PreviewPayload>({
    workouts: [],
    sleepRecords: [],
    dailyBiometrics: [],
    errors: [],
  });

  async function refreshDashboardFromDb(): Promise<boolean> {
    const res = await fetch("/api/v1/dashboard", { cache: "no-store" });
    if (!res.ok) return false;
    const json: unknown = await res.json();
    if (
      typeof json === "object" &&
      json !== null &&
      "authenticated" in json &&
      json.authenticated === true
    ) {
      const dbPayload = json as unknown as PreviewPayload;
      setIsAuthenticatedDb(true);
      setData({
        workouts: dbPayload.workouts ?? [],
        sleepRecords: dbPayload.sleepRecords ?? [],
        dailyBiometrics: dbPayload.dailyBiometrics ?? [],
        errors: [],
      });
      return true;
    }
    return false;
  }

  useEffect(() => {
    let active = true;
    async function loadAuthenticatedDashboard() {
      try {
        const res = await fetch("/api/v1/dashboard", { cache: "no-store" });
        if (!res.ok || !active) return;
        const json: unknown = await res.json();
        if (
          typeof json === "object" &&
          json !== null &&
          "authenticated" in json &&
          json.authenticated === true
        ) {
          const dbPayload = json as unknown as PreviewPayload;
          if (!active) return;
          setIsAuthenticatedDb(true);
          setData({
            workouts: dbPayload.workouts ?? [],
            sleepRecords: dbPayload.sleepRecords ?? [],
            dailyBiometrics: dbPayload.dailyBiometrics ?? [],
            errors: [],
          });
          const profRes = await fetch("/api/v1/profile", { cache: "no-store" }).catch(() => null);
          if (profRes?.ok && active) {
            const profJson: unknown = await profRes.json();
            if (
              typeof profJson === "object" &&
              profJson !== null &&
              "profile" in profJson &&
              typeof profJson.profile === "object" &&
              profJson.profile !== null
            ) {
              const p = profJson.profile as {
                max_hr_bpm?: number | null;
                resting_hr_fallback_bpm?: number | null;
              };
              setProfileHr({
                max_hr_bpm: p.max_hr_bpm ?? null,
                resting_hr_fallback_bpm: p.resting_hr_fallback_bpm ?? null,
              });
            }
          }
        }
      } catch {
        // Local preview mode remains available if dashboard API is unreachable.
      }
    }
    void loadAuthenticatedDashboard();
    return () => {
      active = false;
    };
  }, []);

  async function handleSignOut() {
    await fetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    setIsAuthenticatedDb(false);
    setData({ workouts: [], sleepRecords: [], dailyBiometrics: [], errors: [] });
    setEditingSetKey(null);
  }

  const hasAnyData =
    data.workouts.length > 0 ||
    data.sleepRecords.length > 0 ||
    data.dailyBiometrics.length > 0;

  async function persistFileToDb(file: File): Promise<{ ok: boolean; error?: string }> {
    const lower = file.name.trim().toLowerCase();
    const isBiometricOnly = lower.endsWith(".json") || lower.endsWith(".csv");
    const primaryEndpoint = isBiometricOnly
      ? "/api/v1/ingest/biometrics"
      : "/api/v1/ingest/workout";

    const sendToEndpoint = async (endpoint: string): Promise<Response> => {
      const fd = new FormData();
      fd.append("file", file);
      return fetch(endpoint, { method: "POST", body: fd });
    };

    let response = await sendToEndpoint(primaryEndpoint);
    if (!response.ok && lower.endsWith(".zip") && response.status === 422) {
      response = await sendToEndpoint("/api/v1/ingest/biometrics");
    }

    if (response.ok) {
      return { ok: true };
    }

    let message = `HTTP ${response.status} while saving ${file.name}.`;
    try {
      const errJson: unknown = await response.json();
      if (
        typeof errJson === "object" &&
        errJson !== null &&
        "error" in errJson &&
        typeof errJson.error === "object" &&
        errJson.error !== null &&
        "message" in errJson.error &&
        typeof errJson.error.message === "string"
      ) {
        message = errJson.error.message;
      }
    } catch {
      // Non-JSON error response (e.g., 413 payload limit at edge proxy).
    }
    return { ok: false, error: message };
  }

  async function handleFilesSelected(selectedFiles: File[]) {
    if (selectedFiles.length === 0) return;
    setIsUploading(true);
    setUploadError(null);

    try {
      if (isAuthenticatedDb) {
        const failures: { entryName: string; errorCode: string; message: string }[] = [];
        for (const file of selectedFiles) {
          const result = await persistFileToDb(file);
          if (!result.ok) {
            failures.push({
              entryName: file.name,
              errorCode: "INGEST_FAILED",
              message: result.error ?? "Failed to persist file.",
            });
          }
        }
        await refreshDashboardFromDb();
        if (failures.length > 0) {
          setData((prev) => ({ ...prev, errors: failures }));
        }
        setSelectedWorkoutIdx(0);
        setEditingSetKey(null);
        return;
      }

      const formData = new FormData();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      formData.append("timezone", tz);
      for (const file of selectedFiles) {
        formData.append("files", file);
      }

      const response = await fetch("/api/v1/ingest/preview", {
        method: "POST",
        body: formData,
      });

      const json: unknown = await response.json();
      if (!response.ok) {
        const msg =
          typeof json === "object" &&
          json !== null &&
          "error" in json &&
          typeof json.error === "object" &&
          json.error !== null &&
          "message" in json.error &&
          typeof json.error.message === "string"
            ? json.error.message
            : "Failed to decode uploaded Garmin files.";
        setUploadError(msg);
        return;
      }

      const payload = json as PreviewPayload;
      setData(payload);
      setSelectedWorkoutIdx(0);
      setEditingSetKey(null);
      if (payload.workouts.length > 0) {
        const hasSets = payload.workouts.some((w) => w.strength_sets.length > 0);
        setActiveTab(hasSets && payload.sleepRecords.length === 0 ? "lifting" : "today");
      } else if (payload.sleepRecords.length > 0 || payload.dailyBiometrics.length > 0) {
        setActiveTab("sleep");
      }
    } catch {
      setUploadError("Network error while uploading files to local preview parser.");
    } finally {
      setIsUploading(false);
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = "";
    void handleFilesSelected(picked);
  }

  function onDropZoneDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }

  function onDropZoneDragLeave(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(false);
  }

  function onDropZoneDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const dropped = event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
    void handleFilesSelected(dropped);
  }

  function startSetEdit(workoutHash: string, setOrder: number, slug: string, reps: number, weight: number) {
    setEditingSetKey(`${workoutHash}:${setOrder}`);
    setEditSlug(slug);
    setEditReps(String(reps));
    setEditWeight(String(weight));
  }

  async function saveSetEdit(workout: PreviewWorkout, setOrder: number) {
    const repsNum = Number(editReps);
    const weightNum = Number(editWeight);
    if (!Number.isFinite(repsNum) || !Number.isFinite(weightNum)) {
      setEditingSetKey(null);
      return;
    }

    const updatedWorkout = applyStrengthSetEdit(workout, {
      set_order: setOrder,
      exercise_slug: editSlug,
      repetitions: repsNum,
      weight_kg: weightNum,
    });

    setData((prev) => ({
      ...prev,
      workouts: prev.workouts.map((w) =>
        w.source_file_hash === workout.source_file_hash ? updatedWorkout : w,
      ),
    }));
    setEditingSetKey(null);

    if (isAuthenticatedDb && workout.id) {
      await fetch(`/api/v1/workouts/${workout.id}/sets`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          set_order: setOrder,
          exercise_slug: editSlug,
          repetitions: Math.round(repsNum),
          weight_kg: weightNum,
        }),
      }).catch(() => {
        // Local optimistic update remains visible if offline.
      });
    }
  }

  const latestSleep = data.sleepRecords[0] ?? null;
  const latestBio = data.dailyBiometrics[0] ?? null;
  const latestWorkout = data.workouts[0] ?? null;
  const liftingWorkouts = data.workouts.filter((w) => w.strength_sets.length > 0);
  const selectedWorkout = data.workouts[selectedWorkoutIdx] ?? latestWorkout;

  const windowSummary = useMemo(
    () => summarizeBiometricWindow(data.sleepRecords, data.dailyBiometrics, trendWindow),
    [data.sleepRecords, data.dailyBiometrics, trendWindow],
  );
  const trendSeries = useMemo(
    () => buildAlignedBiometricTrendSeries(data.sleepRecords, data.dailyBiometrics, trendWindow),
    [data.sleepRecords, data.dailyBiometrics, trendWindow],
  );
  const hybridSnapshot = useMemo(
    () =>
      buildHybridAnalyticsSnapshot(
        data.workouts,
        data.sleepRecords,
        data.dailyBiometrics,
      ),
    [data.workouts, data.sleepRecords, data.dailyBiometrics],
  );
  const recoveryCorrelations = useMemo(
    () =>
      buildRecoveryCorrelationSummary(
        data.workouts,
        data.sleepRecords,
        data.dailyBiometrics,
      ),
    [data.workouts, data.sleepRecords, data.dailyBiometrics],
  );
  const trajectories = useMemo(
    () => buildPerformanceTrajectories(data.workouts),
    [data.workouts],
  );
  const zoneCalibration = useMemo(
    () => buildHrZoneCalibration(data.workouts, data.dailyBiometrics, profileHr),
    [data.workouts, data.dailyBiometrics, profileHr],
  );
  const weeklyRunning = useMemo(
    () => buildWeeklyRunningSummary(data.workouts, 8),
    [data.workouts],
  );
  const aerobicDrift = useMemo(
    () => buildAerobicDriftSummary(data.workouts),
    [data.workouts],
  );
  const runningBenchmarks = useMemo(
    () => buildRunningBenchmarks(data.workouts),
    [data.workouts],
  );

  const visibleTabs = useMemo(() => {
    const base = [
      { key: "today" as const, label: dict.tabs.today, icon: HeartPulse },
      {
        key: "workouts" as const,
        label: `${dict.tabs.running} (${data.workouts.length})`,
        icon: Activity,
      },
      {
        key: "sleep" as const,
        label: `${dict.tabs.sleep} (${data.sleepRecords.length})`,
        icon: MoonStar,
      },
    ];
    if (liftingWorkouts.length > 0) {
      return [
        ...base,
        {
          key: "lifting" as const,
          label: `${dict.tabs.lifting} (${liftingWorkouts.length})`,
          icon: Dumbbell,
        },
      ];
    }
    return base;
  }, [dict.tabs, data.workouts.length, data.sleepRecords.length, liftingWorkouts.length]);

  return (
    <div
      onDragOver={onDropZoneDragOver}
      onDrop={onDropZoneDrop}
      className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 pb-24 pt-6 sm:px-6 lg:px-8"
    >
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isAuthenticatedDb
                ? "Authenticated · PostgreSQL RLS"
                : "Self-Hosted · Local Preview & RLS Ready"}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Garmin FIT Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {dict.headerSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LanguageToggle locale={locale} onChange={setLocale} />
          <ThemeToggle
            theme={theme}
            onChange={setTheme}
            labels={{
              system: dict.labels.themeSystem,
              dark: dict.labels.themeDark,
              light: dict.labels.themeLight,
            }}
          />

          {isAuthenticatedDb ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-sm font-medium text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-200"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dict.signOut}</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--border-strong)]"
            >
              <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dict.signIn}</span>
            </Link>
          )}

          <label
            htmlFor="garmin-file-upload"
            className={`relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 ${
              isUploading ? "pointer-events-none opacity-60" : ""
            }`}
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isUploading ? dict.decoding : dict.importFiles}</span>
            <input
              id="garmin-file-upload"
              ref={fileInputRef}
              type="file"
              multiple
              disabled={isUploading}
              accept=".fit,.tcx,.gpx,.json,.csv,.zip"
              onChange={onFileInputChange}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Upload Garmin export files"
            />
          </label>

          {hasAnyData && !isAuthenticatedDb && (
            <button
              type="button"
              onClick={() => {
                setData({ workouts: [], sleepRecords: [], dailyBiometrics: [], errors: [] });
                setEditingSetKey(null);
              }}
              aria-label={dict.clearPreview}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[var(--text-muted)] hover:text-rose-500"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Dashboard sections"
        className={`mt-4 hidden gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 sm:grid ${
          visibleTabs.length === 4 ? "grid-cols-4" : "grid-cols-3"
        }`}
      >
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={activeTab === item.key}
              onClick={() => setActiveTab(item.key)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md text-sm font-medium transition ${
                activeTab === item.key
                  ? "bg-[var(--bg-surface-muted)] text-emerald-700 dark:text-emerald-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <main className="mt-5 flex-1 space-y-5">
        {uploadError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
        )}

        {data.skippedMetadataCount !== undefined && data.skippedMetadataCount > 0 && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-2.5 text-xs text-slate-400">
            Skipped {data.skippedMetadataCount.toLocaleString()} non-workout Garmin metadata FIT
            files (device, settings, totals, goals).
          </div>
        )}

        {data.errors.length > 0 && (
          <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <FileWarning className="h-4 w-4" aria-hidden="true" />
              <span>Rejected / Unrecognized Entries ({data.errors.length})</span>
            </h2>
            <ul className="mt-2 space-y-1 text-xs text-amber-100/90">
              {data.errors.slice(0, 30).map((err, idx) => (
                <li key={`${err.entryName}-${idx}`}>
                  <strong>{err.entryName}</strong> [{err.errorCode}]: {err.message}
                </li>
              ))}
              {data.errors.length > 30 && (
                <li className="text-amber-300">
                  ...and {data.errors.length - 30} more entries.
                </li>
              )}
            </ul>
          </section>
        )}

        {!hasAnyData && (
          <section
            onDragOver={onDropZoneDragOver}
            onDragLeave={onDropZoneDragLeave}
            onDrop={onDropZoneDrop}
            className={`rounded-2xl border border-dashed p-6 text-center transition ${
              isDragging
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-slate-700 bg-slate-900/40"
            }`}
          >
            <UploadCloud className="mx-auto h-10 w-10 text-emerald-400" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-slate-100">
              Ready to Inspect Your Garmin Data
            </h2>
            <p className="mx-auto mt-1 max-w-lg text-sm text-slate-400">
              Click <strong>Import Garmin Files</strong> above or drag &amp; drop{" "}
              <code>.fit</code>, <code>.tcx</code>, <code>.gpx</code>, <code>.json</code>,{" "}
              <code>.csv</code>, or <code>.zip</code> exports. Nothing leaves your instance.
            </p>
            <button
              type="button"
              onClick={() => {
                const sample = buildSampleHybridWeek();
                setData({ ...sample, errors: [] });
                setSelectedWorkoutIdx(0);
              }}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
            >
              <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Load Sample Hybrid Week</span>
            </button>
          </section>
        )}

        {activeTab === "today" && hasAnyData && (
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
              </div>
              <div className="flex gap-3 text-right text-xs">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="flex items-center justify-end gap-1 text-[var(--text-muted)]">
                    <span>EWMA ACWR</span>
                    <MetricTooltip copy={dict.tooltips.acwr} labels={tooltipLabels} />
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
                    {hybridSnapshot.acwrHybrid.acwr ?? "Cold Start (<21d)"}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="flex items-center justify-end gap-1 text-[var(--text-muted)]">
                    <span>7d Strain</span>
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
                    : "Upload sleepData.json or monitor .fit"}
                </p>
                {latestSleep && <SleepStagesBar sleep={latestSleep} />}
              </article>

              <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-sm font-medium text-[var(--text-secondary)]">
                    <span>HRV &amp; Resting HR</span>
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
                    : "Upload UDSFile.json, hrvStatus.json, or sync Intervals.icu"}
                </p>
                {(windowSummary.avgHrv_ms !== null || windowSummary.avgRestingHr_bpm !== null) && (
                  <p className="mt-3 text-xs tabular-nums text-emerald-700 dark:text-emerald-300">
                    {trendWindow}d Avg RHR: {windowSummary.avgRestingHr_bpm ?? "—"} bpm
                    {windowSummary.avgHrv_ms !== null ? ` · HRV: ${windowSummary.avgHrv_ms} ms` : ""}
                  </p>
                )}
              </article>

              <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-sm font-medium text-[var(--text-secondary)]">
                    <span>Latest Workout</span>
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
                    ? `${latestWorkout.sport_category} · ${latestWorkout.local_date} · Avg HR ${latestWorkout.avg_hr_bpm ?? "—"} bpm · TRIMP ${latestWorkout.trimp_banister ?? "—"}`
                    : "Upload a .fit, .tcx, or .gpx workout"}
                </p>
              </article>

              {liftingWorkouts.length > 0 && (
                <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--text-secondary)]">
                      Strength Volume Load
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
                      ? `${liftingWorkouts[0].total_sets} sets · ${liftingWorkouts[0].total_reps} reps`
                      : "No strength/lifting sets in uploaded files"}
                  </p>
                </article>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <span>{dict.labels.recoveryCorrelation}</span>
                  <MetricTooltip copy={dict.tooltips.recovery_correlation} labels={tooltipLabels} />
                </div>
                {recoveryCorrelations.hasSufficientSamples ? (
                  <div className="mt-2 space-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                    {recoveryCorrelations.pearsonHrvVsEf !== null && (
                      <div>
                        HRV vs. Running EF:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonHrvVsEf}
                        </strong>
                      </div>
                    )}
                    {recoveryCorrelations.pearsonSleepVsEf !== null && (
                      <div>
                        Sleep Score vs. EF:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonSleepVsEf}
                        </strong>
                      </div>
                    )}
                    {recoveryCorrelations.pearsonSleepDurationVsEf !== null && (
                      <div>
                        Sleep Duration vs. EF:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonSleepDurationVsEf}
                        </strong>
                      </div>
                    )}
                    {recoveryCorrelations.pearsonRhrVsEf !== null && (
                      <div>
                        Resting HR vs. EF:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonRhrVsEf}
                        </strong>
                      </div>
                    )}
                    {recoveryCorrelations.pearsonBodyBatteryVsEf !== null && (
                      <div>
                        Body Battery vs. EF:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonBodyBatteryVsEf}
                        </strong>
                      </div>
                    )}
                    {recoveryCorrelations.pearsonHrvVsE1rm !== null && (
                      <div>
                        HRV vs. Peak e1RM:{" "}
                        <strong className="text-[var(--text-primary)]">
                          r = {recoveryCorrelations.pearsonHrvVsE1rm}
                        </strong>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Paired samples: {recoveryCorrelations.sampleCount}/14 required before computing
                    intra-individual Pearson correlations.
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
                        <span>Running EF:</span>
                        <strong className="text-[var(--text-primary)]">
                          {trajectories.runningEfficiencyFactor.latestValue} →{" "}
                          {trajectories.runningEfficiencyFactor.forecasts[0]?.predicted}
                        </strong>
                        <span>m/min/bpm</span>
                        <span className="text-[var(--text-muted)]">
                          ({trajectories.runningEfficiencyFactor.slopePerWeek >= 0 ? "+" : ""}
                          {trajectories.runningEfficiencyFactor.slopePerWeek}/wk)
                        </span>
                        <MetricTooltip
                          copy={dict.tooltips.efficiency_factor}
                          labels={tooltipLabels}
                        />
                      </div>
                    )}
                    {trajectories.runningPaceSecPerKm && (
                      <div>
                        Running Pace (+28d):{" "}
                        <strong className="text-[var(--text-primary)]">
                          {formatPaceFromSeconds(trajectories.runningPaceSecPerKm.latestValue)} →{" "}
                          {formatPaceFromSeconds(
                            trajectories.runningPaceSecPerKm.forecasts[0]?.predicted ?? null,
                          )}
                        </strong>{" "}
                        <span className="text-[var(--text-muted)]">
                          ({trajectories.runningPaceSecPerKm.slopePerWeek >= 0 ? "+" : ""}
                          {trajectories.runningPaceSecPerKm.slopePerWeek} s/km/wk)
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
                          {lt.slopePerWeek} kg/wk)
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    At least 5 sessions per modality are required to project OLS 4–8w trajectories.
                  </p>
                )}
              </article>
            </div>

            <ZoneCalibrationCard
              calibration={zoneCalibration}
              isAuthenticatedDb={isAuthenticatedDb}
              dict={dict}
              onProfileSaved={(nextMaxHr, nextRestHr) =>
                setProfileHr({
                  max_hr_bpm: nextMaxHr,
                  resting_hr_fallback_bpm: nextRestHr,
                })
              }
            />

            <RunningInsightsCards
              weeklySummary={weeklyRunning}
              driftSummary={aerobicDrift}
              benchmarks={runningBenchmarks}
              dict={dict}
            />
          </section>
        )}

        {activeTab === "workouts" && (
          <section className="space-y-4">
            {data.workouts.length === 0 ? (
              <p className="text-sm text-slate-400">No workouts decoded yet.</p>
            ) : (
              <>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {data.workouts.map((w, idx) => (
                    <button
                      key={w.source_file_hash}
                      type="button"
                      onClick={() => setSelectedWorkoutIdx(idx)}
                      className={`min-h-11 shrink-0 rounded-xl border px-3.5 py-2 text-left text-xs transition ${
                        selectedWorkout?.source_file_hash === w.source_file_hash
                          ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-200"
                          : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="font-semibold capitalize">
                        {w.sport_category.replace("_", " ")}
                      </div>
                      <div className="text-slate-400">
                        {w.local_date} · {w.entryName}
                      </div>
                    </button>
                  ))}
                </div>

                {selectedWorkout && (
                  <article className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-semibold capitalize text-slate-50">
                          {selectedWorkout.title ??
                            selectedWorkout.sport_category.replace("_", " ")}
                        </h2>
                        <p className="text-xs text-slate-400">
                          {selectedWorkout.started_at} ({selectedWorkout.timezone_iana}) ·{" "}
                          {selectedWorkout.source_format.toUpperCase()}
                        </p>
                      </div>
                      <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-xs text-slate-300">
                        TRIMP {selectedWorkout.trimp_banister ?? "—"}
                      </span>
                    </div>

                    {selectedWorkout.warnings.length > 0 && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                        Warnings: {selectedWorkout.warnings.join(", ")}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl bg-slate-950/70 p-3">
                        <div className="text-xs text-slate-400">Duration</div>
                        <div className="mt-1 font-semibold text-slate-100">
                          {formatDuration(selectedWorkout.moving_duration_sec)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-950/70 p-3">
                        <div className="text-xs text-slate-400">Distance</div>
                        <div className="mt-1 font-semibold text-slate-100">
                          {(selectedWorkout.distance_m / 1000).toFixed(2)} km
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-950/70 p-3">
                        <div className="text-xs text-slate-400">Avg Pace</div>
                        <div className="mt-1 font-semibold text-slate-100">
                          {formatPacePerKm(selectedWorkout.avg_speed_mps)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-950/70 p-3">
                        <div className="text-xs text-slate-400">Avg / Max HR</div>
                        <div className="mt-1 font-semibold text-slate-100">
                          {selectedWorkout.avg_hr_bpm ?? "—"} /{" "}
                          {selectedWorkout.max_hr_bpm ?? "—"} bpm
                        </div>
                      </div>
                    </div>

                    {selectedWorkout.route_polyline && (
                      <PolylineSvgPreview encoded={selectedWorkout.route_polyline} />
                    )}

                    <div className="grid grid-cols-5 gap-1.5 text-center text-xs">
                      {(["z1", "z2", "z3", "z4", "z5"] as const).map((zone) => (
                        <div
                          key={zone}
                          className="rounded-lg border border-slate-800 bg-slate-950/70 py-2"
                        >
                          <div className="uppercase text-slate-500">{zone}</div>
                          <div className="mt-0.5 font-medium text-slate-200">
                            {formatDuration(selectedWorkout.hr_zone_seconds[zone])}
                          </div>
                        </div>
                      ))}
                    </div>

                    {selectedWorkout.laps.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-800 text-slate-400">
                            <tr>
                              <th className="py-2 pr-3">Lap</th>
                              <th className="py-2 pr-3">Dist</th>
                              <th className="py-2 pr-3">Time</th>
                              <th className="py-2 pr-3">Pace</th>
                              <th className="py-2">Avg HR</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-slate-200">
                            {selectedWorkout.laps.map((lap) => (
                              <tr key={lap.lap_index}>
                                <td className="py-2 pr-3">
                                  #{lap.lap_index + 1} ({lap.intensity_type})
                                </td>
                                <td className="py-2 pr-3">{lap.distance_m.toFixed(0)} m</td>
                                <td className="py-2 pr-3">{formatDuration(lap.duration_sec)}</td>
                                <td className="py-2 pr-3">
                                  {formatPacePerKm(lap.avg_speed_mps)}
                                </td>
                                <td className="py-2">{lap.avg_hr_bpm ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </article>
                )}
              </>
            )}
          </section>
        )}

        {activeTab === "lifting" && (
          <section className="space-y-4">
            {hybridSnapshot.liftProgressions.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {hybridSnapshot.liftProgressions.slice(0, 6).map((lift) => (
                  <article
                    key={lift.exercise_slug}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5"
                  >
                    <div className="font-mono text-xs text-emerald-300">
                      {lift.exercise_slug}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-xl font-bold text-slate-50">
                        {lift.best_e1rm_kg} kg
                      </span>
                      <span className="text-xs text-slate-400">
                        Best e1RM ({lift.points.length}d)
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {liftingWorkouts.length === 0 ? (
              <p className="text-sm text-slate-400">
                No strength or Olympic weightlifting `set` messages found in uploaded files.
              </p>
            ) : (
              liftingWorkouts.map((w) => (
                <article
                  key={w.source_file_hash}
                  className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-base font-semibold capitalize text-slate-100">
                      {w.title ?? w.sport_category.replace("_", " ")} · {w.local_date}
                    </h2>
                    <span className="text-sm font-semibold text-violet-300">
                      Volume Load: {w.total_volume_load_kg.toLocaleString()} kg ({w.total_reps} reps)
                    </span>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2 pr-2">#</th>
                          <th className="py-2 pr-2">Exercise</th>
                          <th className="py-2 pr-2">Reps</th>
                          <th className="py-2 pr-2">Load</th>
                          <th className="py-2 pr-2">e1RM</th>
                          <th className="py-2 pr-2">Rest</th>
                          <th className="py-2 text-right">Edit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 text-slate-200">
                        {w.strength_sets.map((s) => {
                          const rowKey = `${w.source_file_hash}:${s.set_order}`;
                          const isEditing = editingSetKey === rowKey;
                          return (
                            <tr key={s.set_order}>
                              <td className="py-2 pr-2">{s.set_order}</td>
                              <td className="py-2 pr-2 font-mono text-emerald-300">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editSlug}
                                    onChange={(e) => setEditSlug(e.target.value)}
                                    aria-label="Edit exercise slug"
                                    className="min-h-10 w-36 rounded-lg border border-slate-600 bg-slate-950 px-2 text-xs text-slate-100"
                                  />
                                ) : (
                                  s.exercise_slug
                                )}
                              </td>
                              <td className="py-2 pr-2">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    min={0}
                                    max={1000}
                                    value={editReps}
                                    onChange={(e) => setEditReps(e.target.value)}
                                    aria-label="Edit repetitions"
                                    className="min-h-10 w-16 rounded-lg border border-slate-600 bg-slate-950 px-2 text-xs text-slate-100"
                                  />
                                ) : (
                                  s.repetitions
                                )}
                              </td>
                              <td className="py-2 pr-2">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    min={0}
                                    max={1500}
                                    step={0.5}
                                    value={editWeight}
                                    onChange={(e) => setEditWeight(e.target.value)}
                                    aria-label="Edit weight kg"
                                    className="min-h-10 w-20 rounded-lg border border-slate-600 bg-slate-950 px-2 text-xs text-slate-100"
                                  />
                                ) : (
                                  `${s.weight_kg} kg`
                                )}
                              </td>
                              <td className="py-2 pr-2">
                                {s.estimated_1rm_kg ? `${s.estimated_1rm_kg} kg` : "—"}
                              </td>
                              <td className="py-2 pr-2">
                                {s.rest_duration_sec ? `${s.rest_duration_sec}s` : "—"}
                              </td>
                              <td className="py-2 text-right">
                                {isEditing ? (
                                  <div className="inline-flex gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void saveSetEdit(w, s.set_order)}
                                      aria-label="Save set edit"
                                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                                    >
                                      <Check className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingSetKey(null)}
                                      aria-label="Cancel set edit"
                                      className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg bg-slate-800 text-slate-400 hover:text-slate-200"
                                    >
                                      <X className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startSetEdit(
                                        w.source_file_hash,
                                        s.set_order,
                                        s.exercise_slug,
                                        s.repetitions,
                                        s.weight_kg,
                                      )
                                    }
                                    aria-label={`Edit set ${s.set_order}`}
                                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))
            )}
          </section>
        )}

        {activeTab === "sleep" && (
          <section className="space-y-4">
            {data.sleepRecords.length === 0 && data.dailyBiometrics.length === 0 ? (
              <p className="text-sm text-slate-400">
                No sleep or daily biometric records decoded yet.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                    Biometric Trends ({trendWindow}d Window)
                  </h2>
                  <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
                    {([7, 30] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setTrendWindow(days)}
                        className={`min-h-10 rounded-lg px-3 text-xs font-semibold transition ${
                          trendWindow === days
                            ? "bg-slate-800 text-emerald-300"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <BiometricTrendChart
                    title="Overnight HRV (rMSSD)"
                    unit="ms"
                    points={trendSeries}
                    accessor={(p) => p.hrv_ms}
                    strokeColor="#10b981"
                  />
                  <BiometricTrendChart
                    title="Resting Heart Rate"
                    unit="bpm"
                    points={trendSeries}
                    accessor={(p) => p.restingHr_bpm}
                    strokeColor="#f59e0b"
                  />
                  <BiometricTrendChart
                    title="Sleep Duration"
                    unit="h"
                    points={trendSeries}
                    accessor={(p) => p.sleepHours}
                    strokeColor="#38bdf8"
                  />
                  <BiometricTrendChart
                    title="Body Battery at Wake"
                    unit="%"
                    points={trendSeries}
                    accessor={(p) => p.bodyBatteryWake}
                    strokeColor="#a78bfa"
                  />
                </div>

                {data.sleepRecords.map((sleep) => (
                  <article
                    key={sleep.calendar_date}
                    className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-base font-semibold text-slate-100">
                        Sleep · {sleep.calendar_date}
                      </h3>
                      <span className="text-sm font-semibold text-sky-300">
                        Score {sleep.sleep_score ?? "—"} ({sleep.sleep_quality_qualifier ?? "—"})
                      </span>
                    </div>
                    <SleepStagesBar sleep={sleep} />
                    <p className="text-xs text-slate-400">
                      Total {formatDuration(sleep.total_sleep_sec)}
                      {sleep.nap_total_sec > 0
                        ? ` · Naps ${formatDuration(sleep.nap_total_sec)}`
                        : ""}
                    </p>
                  </article>
                ))}

                {data.dailyBiometrics.map((bio) => (
                  <article
                    key={bio.calendar_date}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <h3 className="text-sm font-semibold text-slate-100">
                      Daily Biometrics · {bio.calendar_date}
                    </h3>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-300 sm:grid-cols-4">
                      <div>RHR: {bio.resting_hr_bpm ?? "—"} bpm</div>
                      <div>HRV: {bio.hrv_overnight_avg_ms ?? "—"} ms</div>
                      <div>Stress Avg: {bio.stress_avg ?? "—"}</div>
                      <div>Body Battery Wake: {bio.body_battery_wake ?? "—"}</div>
                      <div>Steps: {bio.steps_count?.toLocaleString() ?? "—"}</div>
                      <div>Mass: {bio.body_mass_kg ?? "—"} kg</div>
                      <div>VO2Max: {bio.vo2max_running ?? "—"}</div>
                      <div>HRV Status: {bio.hrv_status ?? "—"}</div>
                    </div>
                  </article>
                ))}
              </>
            )}
          </section>
        )}
      </main>

      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2 py-1.5 backdrop-blur sm:hidden"
      >
        <div
          className={`mx-auto grid max-w-md gap-1 ${
            visibleTabs.length === 4 ? "grid-cols-4" : "grid-cols-3"
          }`}
        >
          {visibleTabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex min-h-11 flex-col items-center justify-center rounded-md text-xs font-medium ${
                  activeTab === item.key
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="mt-0.5 truncate">{item.label.replace(/\s*\(\d+\)$/, "")}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
