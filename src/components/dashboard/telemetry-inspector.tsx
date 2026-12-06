"use client";

import {
  Activity,
  AlertTriangle,
  Database,
  Dumbbell,
  FileWarning,
  HeartPulse,
  Loader2,
  LogIn,
  LogOut,
  MoonStar,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ChangeEvent, type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { LiftingTabView } from "@/components/dashboard/lifting-tab-view";
import { AccountPrivacyModal } from "@/components/dashboard/account-privacy-modal";
import {
  RunningTabView,
  type RunningWorkoutItem,
} from "@/components/dashboard/running-tab-view";
import { buildSampleHybridWeek } from "@/components/dashboard/sample-hybrid-week";
import { SleepTabView } from "@/components/dashboard/sleep-tab-view";
import { SyncButton } from "@/components/dashboard/sync-button";
import { SyncCoverageModal } from "@/components/dashboard/sync-coverage-modal";
import { TodayTabView } from "@/components/dashboard/today-tab-view";
import { WellnessTabView } from "@/components/dashboard/wellness-tab-view";
import type { ProfileDefaults } from "@/components/dashboard/zone-calibration-card";
import { UI_TRANSLATIONS } from "@/components/ui/i18n";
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
import { buildBodyCompositionAnalytics } from "@/domain/analytics/body-composition-analytics";
import {
  buildHybridAnalyticsSnapshot,
} from "@/domain/analytics/hybrid-readiness";
import {
  buildBodyCompositionSummary,
  buildDailyActionBrief,
} from "@/domain/analytics/overview-insights";
import { predictRaceTimes } from "@/domain/analytics/running-advanced";
import {
  buildAerobicDriftSummary,
  buildRunningBenchmarks,
  buildWeeklyRunningSummary,
  isRunningWorkout,
} from "@/domain/analytics/running-insights";
import {
  buildWeeklyReviews,
  evaluateActiveTrainingGoal,
  type TrainingGoalDto,
} from "@/domain/analytics/weekly-review-goals";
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
import { summarizeWellnessKpis } from "@/domain/biometrics/wellness-insights";

type PreviewWorkout = RunningWorkoutItem;

interface PreviewError {
  readonly entryName: string;
  readonly errorCode: string;
  readonly message: string;
}

interface PreviewPayload {
  readonly workouts: PreviewWorkout[];
  readonly sleepRecords: ParsedSleepRecordDto[];
  readonly dailyBiometrics: ParsedDailyBiometricDto[];
  readonly trainingGoals?: TrainingGoalDto[];
  readonly skippedMetadataCount?: number;
  readonly errors: PreviewError[];
}

type TabKey = "today" | "workouts" | "sleep" | "wellness" | "lifting";

export function TelemetryInspector() {
  const router = useRouter();
  const [theme, setTheme] = useThemePreference();
  const [locale, setLocale] = useLocalePreference();
  const dict = UI_TRANSLATIONS[locale];

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("today");
  const [wellnessSubTab, setWellnessSubTab] = useState<"recovery" | "composition">("recovery");
  const [trendWindow, setTrendWindow] = useState<7 | 30>(7);
  const [isAuthenticatedDb, setIsAuthenticatedDb] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [profileHr, setProfileHr] = useState<ProfileDefaults>({
    max_hr_bpm: null,
    resting_hr_fallback_bpm: null,
  });
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [editingSetKey, setEditingSetKey] = useState<string | null>(null);
  const [editSlug, setEditSlug] = useState("");
  const [editReps, setEditReps] = useState("");
  const [editWeight, setEditWeight] = useState("");
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [trainingGoals, setTrainingGoals] = useState<TrainingGoalDto[]>([]);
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
      setTrainingGoals(dbPayload.trainingGoals ?? []);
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
          setTrainingGoals(dbPayload.trainingGoals ?? []);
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
              const p = profJson.profile as ProfileDefaults;
              setProfileHr(p);
            }
          }
        }
      } catch {
        // Local preview mode remains available if dashboard API is unreachable.
      } finally {
        if (active) setIsInitialLoading(false);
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
    setTrainingGoals([]);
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
      setEditingSetKey(null);
      if (payload.workouts.length > 0) {
        const hasSets = payload.workouts.some((w) => w.strength_sets.length > 0);
        setActiveTab(hasSets && payload.sleepRecords.length === 0 ? "lifting" : "today");
      } else if (payload.sleepRecords.length > 0) {
        setActiveTab("sleep");
      } else if (payload.dailyBiometrics.length > 0) {
        setActiveTab("wellness");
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
  const runningWorkouts = useMemo(
    () => data.workouts.filter(isRunningWorkout),
    [data.workouts],
  );
  const latestWorkout = runningWorkouts[0] ?? data.workouts[0] ?? null;
  const liftingWorkouts = data.workouts.filter((w) => w.strength_sets.length > 0);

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
  const wellnessKpis7d = useMemo(
    () => summarizeWellnessKpis(data.sleepRecords, data.dailyBiometrics, 7),
    [data.sleepRecords, data.dailyBiometrics],
  );
  const bodyCompAnalytics30d = useMemo(
    () =>
      buildBodyCompositionAnalytics(data.dailyBiometrics, {
        windowDays: 30,
        hrvDeltaVs30dPct: wellnessKpis7d.hrv_delta_vs_30d_pct,
      }),
    [data.dailyBiometrics, wellnessKpis7d.hrv_delta_vs_30d_pct],
  );
  const bodyComposition = useMemo(
    () => buildBodyCompositionSummary(data.dailyBiometrics, 30),
    [data.dailyBiometrics],
  );
  const weeklyReviews = useMemo(
    () => buildWeeklyReviews(data.workouts, data.sleepRecords, data.dailyBiometrics, { maxWeeks: 8 }),
    [data.workouts, data.sleepRecords, data.dailyBiometrics],
  );
  const latestBioWithGarminPreds = useMemo(
    () =>
      data.dailyBiometrics.find(
        (b) =>
          b.garmin_5k_pred_sec !== null ||
          b.garmin_10k_pred_sec !== null ||
          b.lactate_threshold_hr_bpm !== null,
      ) ?? null,
    [data.dailyBiometrics],
  );
  const latestVo2MaxRunning = useMemo(
    () => data.dailyBiometrics.find((b) => b.vo2max_running !== null)?.vo2max_running ?? null,
    [data.dailyBiometrics],
  );
  const racePredictions = useMemo(
    () => predictRaceTimes(runningBenchmarks, latestVo2MaxRunning),
    [runningBenchmarks, latestVo2MaxRunning],
  );
  const activeGoalEvaluation = useMemo(
    () =>
      evaluateActiveTrainingGoal(
        trainingGoals,
        racePredictions,
        latestBioWithGarminPreds
          ? {
              pred5kSec: latestBioWithGarminPreds.garmin_5k_pred_sec ?? null,
              pred10kSec: latestBioWithGarminPreds.garmin_10k_pred_sec ?? null,
              predHalfSec: latestBioWithGarminPreds.garmin_half_pred_sec ?? null,
              predMarathonSec: latestBioWithGarminPreds.garmin_marathon_pred_sec ?? null,
            }
          : null,
        new Date().toISOString().slice(0, 10),
      ),
    [trainingGoals, racePredictions, latestBioWithGarminPreds],
  );
  const dailyActionBrief = useMemo(
    () =>
      buildDailyActionBrief(
        hybridSnapshot.readiness,
        hybridSnapshot.acwrHybrid,
        wellnessKpis7d,
        {
          aggressiveDeficitAlert: bodyCompAnalytics30d.energyBalance.aggressiveDeficitAlert,
          goalTaperActive: activeGoalEvaluation?.taperGuardrailActive ?? false,
        },
      ),
    [
      hybridSnapshot.readiness,
      hybridSnapshot.acwrHybrid,
      wellnessKpis7d,
      bodyCompAnalytics30d.energyBalance.aggressiveDeficitAlert,
      activeGoalEvaluation?.taperGuardrailActive,
    ],
  );

  const visibleTabs = useMemo(() => {
    const base = [
      { key: "today" as const, label: dict.tabs.today, icon: Sparkles },
      {
        key: "workouts" as const,
        label: `${dict.tabs.running} (${runningWorkouts.length})`,
        icon: Activity,
      },
      {
        key: "sleep" as const,
        label: `${dict.tabs.sleep} (${data.sleepRecords.length})`,
        icon: MoonStar,
      },
      {
        key: "wellness" as const,
        label: `${dict.tabs.wellness} (${data.dailyBiometrics.length})`,
        icon: HeartPulse,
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
  }, [
    dict.tabs,
    runningWorkouts.length,
    data.sleepRecords.length,
    data.dailyBiometrics.length,
    liftingWorkouts.length,
  ]);

  return (
    <div
      onDragOver={onDropZoneDragOver}
      onDrop={onDropZoneDrop}
      className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 pb-24 pt-6 sm:px-6 lg:px-8"
    >
      <header className="flex flex-col gap-3.5 border-b border-[var(--border-subtle)] pb-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 whitespace-nowrap rounded-sm border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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

          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
              <>
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(true)}
                  aria-label={locale === "it" ? "Account e Privacy" : "Account & Privacy"}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <Shield className="h-4 w-4 shrink-0 text-indigo-500" aria-hidden="true" />
                  <span className="hidden sm:inline">Account &amp; Privacy</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3.5 py-2.5 text-sm font-medium text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-200"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{dict.signOut}</span>
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--text-primary)] transition hover:border-[var(--border-strong)]"
              >
                <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{dict.signIn}</span>
              </Link>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SyncButton
            isAuthenticatedDb={isAuthenticatedDb}
            dict={dict}
            onSyncCompleted={refreshDashboardFromDb}
          />

          <label
            htmlFor="garmin-file-upload"
            className={`relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] ${
              isUploading ? "pointer-events-none opacity-60" : ""
            }`}
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">
              {isUploading ? dict.decoding : dict.importFiles}
            </span>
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

          {hasAnyData && (
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              aria-label={dict.labels.syncAndExportBtn}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{dict.labels.syncAndExportBtn}</span>
            </button>
          )}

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
          visibleTabs.length === 5 ? "grid-cols-5" : "grid-cols-4"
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
                  ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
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

        {isInitialLoading && !hasAnyData && (
          <section
            aria-busy="true"
            aria-label="Loading dashboard telemetry"
            className="space-y-4"
          >
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]">
              <Loader2
                className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400"
                aria-hidden="true"
              />
              <span>
                {locale === "it"
                  ? "Caricamento allenamenti e biometria..."
                  : "Loading workouts & biometrics..."}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-28 animate-pulse rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                />
              ))}
            </div>
          </section>
        )}

        {!isInitialLoading && !hasAnyData && (
          <section
            onDragOver={onDropZoneDragOver}
            onDragLeave={onDropZoneDragLeave}
            onDrop={onDropZoneDrop}
            className={`rounded-lg border border-dashed p-6 text-center transition ${
              isDragging
                ? "border-emerald-500 bg-emerald-500/10"
                : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
            }`}
          >
            <UploadCloud className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
              {dict.emptyTitle}
            </h2>
            <p className="mx-auto mt-1 max-w-lg text-sm text-[var(--text-secondary)]">
              {dict.emptyBody}
            </p>
            <button
              type="button"
              onClick={() => {
                const sample = buildSampleHybridWeek();
                setData({ ...sample, errors: [] });
              }}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:border-emerald-500/50"
            >
              <Sparkles className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <span>{dict.loadSampleWeek}</span>
            </button>
          </section>
        )}

        {activeTab === "today" && hasAnyData && (
          <TodayTabView
            hybridSnapshot={hybridSnapshot}
            dailyActionBrief={dailyActionBrief}
            latestSleep={latestSleep}
            latestBio={latestBio}
            latestWorkout={latestWorkout}
            liftingWorkouts={liftingWorkouts}
            windowSummary={windowSummary}
            trendWindow={trendWindow}
            recoveryCorrelations={recoveryCorrelations}
            trajectories={trajectories}
            zoneCalibration={zoneCalibration}
            isAuthenticatedDb={isAuthenticatedDb}
            profileHr={profileHr}
            onProfileSaved={(nextMaxHr, nextRestHr) =>
              setProfileHr((prev) => ({
                ...prev,
                max_hr_bpm: nextMaxHr,
                resting_hr_fallback_bpm: nextRestHr,
              }))
            }
            weeklyRunning={weeklyRunning}
            aerobicDrift={aerobicDrift}
            runningBenchmarks={runningBenchmarks}
            racePredictions={racePredictions}
            latestBioWithGarminPreds={latestBioWithGarminPreds}
            bodyComposition={bodyComposition}
            weeklyReviews={weeklyReviews}
            trainingGoals={trainingGoals}
            activeGoalEvaluation={activeGoalEvaluation}
            onGoalsChanged={setTrainingGoals}
            onOpenComposition={() => {
              setWellnessSubTab("composition");
              setActiveTab("wellness");
            }}
            locale={locale}
            dict={dict}
          />
        )}

        {activeTab === "workouts" && (
          <RunningTabView
            workouts={runningWorkouts}
            calibratedZones={
              zoneCalibration.lthrZones ?? zoneCalibration.karvonenZones
            }
            dailyBiometrics={data.dailyBiometrics}
            profileBodyMassKg={profileHr.body_mass_kg ?? null}
            isAuthenticatedDb={isAuthenticatedDb}
            theme={theme}
            locale={locale}
            dict={dict}
            onWorkoutMetadataSaved={(sourceFileHash, patch) => {
              setData((prev) => ({
                ...prev,
                workouts: prev.workouts.map((w) =>
                  w.source_file_hash === sourceFileHash
                    ? {
                        ...w,
                        title: patch.title,
                        session_rpe: patch.session_rpe,
                        notes: patch.notes,
                      }
                    : w,
                ),
              }));
            }}
          />
        )}

        {activeTab === "lifting" && (
          <LiftingTabView
            liftingWorkouts={liftingWorkouts}
            dailyBiometrics={data.dailyBiometrics}
            profileBodyMassKg={profileHr.body_mass_kg ?? null}
            profileSex={profileHr.sex_biological ?? "unspecified"}
            editingSetKey={editingSetKey}
            editSlug={editSlug}
            editReps={editReps}
            editWeight={editWeight}
            onEditSlugChange={setEditSlug}
            onEditRepsChange={setEditReps}
            onEditWeightChange={setEditWeight}
            onStartSetEdit={startSetEdit}
            onSaveSetEdit={(workout, setOrder) => {
              void saveSetEdit(workout, setOrder);
            }}
            onCancelSetEdit={() => setEditingSetKey(null)}
            locale={locale}
            dict={dict}
          />
        )}

        {activeTab === "sleep" && (
          <SleepTabView
            sleepRecords={data.sleepRecords}
            trendSeries={trendSeries}
            trendWindow={trendWindow}
            onTrendWindowChange={setTrendWindow}
            isAuthenticatedDb={isAuthenticatedDb}
            locale={locale}
            dict={dict}
          />
        )}

        {activeTab === "wellness" && (
          <WellnessTabView
            sleepRecords={data.sleepRecords}
            dailyBiometrics={data.dailyBiometrics}
            workouts={data.workouts}
            trendSeries={trendSeries}
            trendWindow={trendWindow}
            onTrendWindowChange={setTrendWindow}
            activeSubTab={wellnessSubTab}
            onSubTabChange={setWellnessSubTab}
            locale={locale}
            dict={dict}
          />
        )}
      </main>

      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2 py-1.5 backdrop-blur sm:hidden"
      >
        <div
          className={`mx-auto grid max-w-md gap-1 ${
            visibleTabs.length === 5 ? "grid-cols-5" : "grid-cols-4"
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
                    ? "text-indigo-600 dark:text-indigo-400"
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
      <SyncCoverageModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        workouts={data.workouts}
        sleepRecords={data.sleepRecords}
        dailyBiometrics={data.dailyBiometrics}
        isAuthenticatedDb={isAuthenticatedDb}
        locale={locale}
        dict={dict}
      />
      <AccountPrivacyModal
        isOpen={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        locale={locale}
        dict={dict}
        onAccountDeleted={() => {
          router.push("/login");
        }}
      />
    </div>
  );
}
