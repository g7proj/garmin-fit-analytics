"use client";

import { Download, ShieldCheck, X } from "lucide-react";
import { useMemo } from "react";
import { HealthConnectWebhookPanel } from "@/components/dashboard/health-connect-webhook-panel";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import {
  buildPrivacySafeDailyCsv,
  buildPrivacySafeExportPayload,
  buildSyncCoverageSummary,
} from "@/domain/analytics/sync-diagnostics";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

interface SyncCoverageModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workouts: readonly (ParsedWorkoutDto & { readonly trimp_banister?: number | null })[];
  readonly sleepRecords: readonly ParsedSleepRecordDto[];
  readonly dailyBiometrics: readonly ParsedDailyBiometricDto[];
  readonly isAuthenticatedDb?: boolean;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function SyncCoverageModal({
  open,
  onClose,
  workouts,
  sleepRecords,
  dailyBiometrics,
  isAuthenticatedDb = false,
  locale,
  dict,
}: SyncCoverageModalProps) {
  const coverage = useMemo(
    () => buildSyncCoverageSummary(workouts, sleepRecords, dailyBiometrics, 84),
    [workouts, sleepRecords, dailyBiometrics],
  );

  if (!open) return null;

  function handleExportCsv() {
    const csv = buildPrivacySafeDailyCsv(workouts, sleepRecords, dailyBiometrics);
    triggerFileDownload("garmin-wellness-daily.csv", csv, "text/csv;charset=utf-8");
  }

  function handleExportJson() {
    const payload = buildPrivacySafeExportPayload(workouts, sleepRecords, dailyBiometrics);
    triggerFileDownload(
      "garmin-telemetry-aggregate.json",
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8",
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dict.labels.syncModalTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {dict.labels.syncModalTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {coverage.coveredDaysCount}/{coverage.totalWindowDays}{" "}
              {locale === "it" ? "giorni coperti nella finestra" : "days covered in window"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">
              {locale === "it" ? "Allenamenti" : "Workouts"}
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {coverage.workoutCount}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
              {coverage.latestWorkoutDate ?? "—"}
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">
              {locale === "it" ? "Sonno" : "Sleep"}
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {coverage.sleepCount}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
              {coverage.latestSleepDate ?? "—"}
            </div>
          </div>
          <div className="rounded-lg bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">
              {locale === "it" ? "Biometria" : "Biometrics"}
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {coverage.biometricCount}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
              {coverage.latestBiometricDate ?? "—"}
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-secondary)]">
              {dict.labels.coverageHeatmapTitle}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {coverage.days[0]?.calendar_date ?? ""} →{" "}
              {coverage.days[coverage.days.length - 1]?.calendar_date ?? ""}
            </span>
          </div>
          <div
            className="grid grid-cols-14 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5"
            role="img"
            aria-label={dict.labels.coverageHeatmapTitle}
          >
            {coverage.days.map((day) => {
              const colorClass =
                day.coverageCount === 3
                  ? "bg-emerald-500"
                  : day.coverageCount === 2
                    ? "bg-sky-500"
                    : day.coverageCount === 1
                      ? "bg-indigo-400/70"
                      : "bg-[var(--border-subtle)]";
              return (
                <div
                  key={day.calendar_date}
                  title={`${day.calendar_date}: ${day.coverageCount}/3 streams`}
                  className={`aspect-square w-full rounded-[2px] ${colorClass}`}
                />
              );
            })}
          </div>
        </div>

        <div className="mt-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            <span>{dict.labels.privacySafeExportNote}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--border-strong)]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{dict.labels.exportCsvBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-200"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{dict.labels.exportJsonBtn}</span>
            </button>
          </div>
        </div>

        {isAuthenticatedDb && <HealthConnectWebhookPanel locale={locale} />}
      </div>
    </div>
  );
}
