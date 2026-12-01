"use client";

import { Check, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { HrZoneCalibrationSummary } from "@/domain/analytics/zone-calibration";

export interface ProfileDefaults {
  readonly display_name?: string;
  readonly default_timezone?: string;
  readonly unit_preference?: "metric" | "imperial";
  readonly sex_biological?: "male" | "female" | "unspecified";
  readonly max_hr_bpm: number | null;
  readonly resting_hr_fallback_bpm: number | null;
  readonly lactate_threshold_hr_bpm?: number | null;
  readonly ftp_watts?: number | null;
  readonly body_mass_kg?: number | null;
}

interface ZoneCalibrationCardProps {
  readonly calibration: HrZoneCalibrationSummary;
  readonly isAuthenticatedDb: boolean;
  readonly existingProfile?: ProfileDefaults;
  readonly dict: UiDictionary;
  readonly onProfileSaved: (nextMaxHr: number, nextRestHr: number) => void;
}

export function ZoneCalibrationCard({
  calibration,
  isAuthenticatedDb,
  existingProfile,
  dict,
  onProfileSaved,
}: ZoneCalibrationCardProps) {
  const [maxHrOverride, setMaxHrOverride] = useState<string | null>(null);
  const [restHrOverride, setRestHrOverride] = useState<string | null>(null);
  const [zoneMode, setZoneMode] = useState<"karvonen" | "lthr">(
    calibration.lthrZones ? "lthr" : "karvonen",
  );
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const maxHrInput = maxHrOverride ?? String(calibration.effectiveMaxHr_bpm);
  const restHrInput = restHrOverride ?? String(calibration.effectiveRestingHr_bpm);

  const activeZones =
    zoneMode === "lthr" && calibration.lthrZones
      ? calibration.lthrZones
      : calibration.karvonenZones;

  async function handleSaveProfile() {
    setErrorMessage(null);
    const parsedMax = Number(maxHrInput);
    const parsedRest = Number(restHrInput);
    if (
      !Number.isFinite(parsedMax) ||
      parsedMax < 100 ||
      parsedMax > 240 ||
      !Number.isFinite(parsedRest) ||
      parsedRest < 20 ||
      parsedRest > 140 ||
      parsedRest >= parsedMax
    ) {
      setErrorMessage("Max HR must be 100–240 bpm and higher than Rest HR (20–140 bpm).");
      setSaveState("error");
      return;
    }

    if (!isAuthenticatedDb) {
      onProfileSaved(Math.round(parsedMax), Math.round(parsedRest));
      setMaxHrOverride(null);
      setRestHrOverride(null);
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 2000);
      return;
    }

    setSaveState("saving");
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await fetch("/api/v1/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: existingProfile?.display_name ?? "Athlete",
          defaultTimezone: existingProfile?.default_timezone ?? browserTz,
          unitPreference: existingProfile?.unit_preference ?? "metric",
          sexBiological: existingProfile?.sex_biological ?? "unspecified",
          restingHrFallback_bpm: Math.round(parsedRest),
          maxHr_bpm: Math.round(parsedMax),
          lactateThresholdHr_bpm:
            existingProfile?.lactate_threshold_hr_bpm ?? calibration.estimatedLthr_bpm ?? null,
          ftp_watts: existingProfile?.ftp_watts ?? null,
          bodyMass_kg: existingProfile?.body_mass_kg ?? null,
        }),
      });
      if (!res.ok) {
        let serverMsg = `Unable to save profile (HTTP ${res.status}).`;
        try {
          const errJson: unknown = await res.json();
          if (
            typeof errJson === "object" &&
            errJson !== null &&
            "error" in errJson &&
            typeof errJson.error === "object" &&
            errJson.error !== null &&
            "message" in errJson.error &&
            typeof errJson.error.message === "string"
          ) {
            serverMsg = errJson.error.message;
          }
        } catch {
          // Keep HTTP fallback message.
        }
        setErrorMessage(serverMsg);
        setSaveState("error");
        return;
      }
      onProfileSaved(Math.round(parsedMax), Math.round(parsedRest));
      setMaxHrOverride(null);
      setRestHrOverride(null);
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 2000);
    } catch {
      setErrorMessage("Network error while saving profile.");
      setSaveState("error");
    }
  }

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal
            className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {dict.labels.zoneCalibration}
          </h3>
          <MetricTooltip copy={dict.tooltips.zone_calibration} labels={tooltipLabels} />
        </div>

        <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setZoneMode("karvonen")}
            className={`min-h-8 rounded px-2.5 font-medium transition ${
              zoneMode === "karvonen"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)]"
            }`}
          >
            Karvonen
          </button>
          <button
            type="button"
            disabled={!calibration.lthrZones}
            onClick={() => setZoneMode("lthr")}
            className={`min-h-8 rounded px-2.5 font-medium transition disabled:opacity-40 ${
              zoneMode === "lthr"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)]"
            }`}
          >
            % LTHR
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">Observed Max</div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
            {calibration.observedMaxHr_bpm ?? "—"} bpm
          </div>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">Mean RHR</div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
            {calibration.meanRestingHr_bpm ?? "—"} bpm
          </div>
        </div>
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">Est. LTHR</div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--text-primary)]">
            {calibration.estimatedLthr_bpm ?? "—"} bpm
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-1.5 text-center text-xs">
        {activeZones.map((z) => (
          <div
            key={z.zone}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1 py-2"
          >
            <div className="font-semibold text-emerald-600 dark:text-emerald-400">{z.zone}</div>
            <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">{z.label}</div>
            <div className="mt-1 font-mono text-[11px] font-medium tabular-nums text-[var(--text-primary)]">
              {z.minHr_bpm}–{z.maxHr_bpm}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-[var(--text-muted)]">Max HR (bpm)</span>
          <input
            type="number"
            min={120}
            max={230}
            value={maxHrInput}
            onChange={(e) => setMaxHrOverride(e.target.value)}
            className="min-h-10 w-24 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2.5 tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[var(--text-muted)]">Rest HR (bpm)</span>
          <input
            type="number"
            min={30}
            max={120}
            value={restHrInput}
            onChange={(e) => setRestHrOverride(e.target.value)}
            className="min-h-10 w-24 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2.5 tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <button
          type="button"
          onClick={() => void handleSaveProfile()}
          disabled={saveState === "saving"}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60 dark:bg-emerald-500 dark:text-slate-950"
        >
          {saveState === "saved" && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>
            {saveState === "saving"
              ? dict.labels.savingProfile
              : saveState === "saved"
                ? dict.labels.savedProfile
                : dict.labels.saveProfile}
          </span>
        </button>
        {saveState === "error" && (
          <span className="text-rose-600 dark:text-rose-400">
            {errorMessage ?? "Invalid HR range"}
          </span>
        )}
      </div>
    </article>
  );
}
