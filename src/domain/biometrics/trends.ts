/**
 * Pure Biometric & Cross-Domain Summary Aggregators for Dashboard Trends (7d / 30d).
 * Deterministic across server and client runtimes (Layer 2: Core Biometrics Domain).
 */

import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import {
  computeEstimated1RmKg,
  computeSessionVolumeLoadKg,
} from "@/domain/analytics/workload";
import type { ParsedStrengthSetDto, ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";
import type { SetType } from "@/domain/types/common";

export interface BiometricWindowSummary {
  readonly windowDays: 7 | 30;
  readonly avgSleepSec: number | null;
  readonly avgSleepScore: number | null;
  readonly avgRestingHr_bpm: number | null;
  readonly avgHrv_ms: number | null;
  readonly avgBodyBatteryWake: number | null;
  readonly avgStress: number | null;
}

export interface DailyTrendPoint {
  readonly calendar_date: string;
  readonly sleepHours: number | null;
  readonly sleepScore: number | null;
  readonly restingHr_bpm: number | null;
  readonly hrv_ms: number | null;
  readonly bodyBatteryWake: number | null;
  readonly estOdi3PerHour: number | null;
}

function meanOfValid(values: readonly (number | null | undefined)[], decimals = 1): number | null {
  const nums = values.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  if (nums.length === 0) return null;
  const avg = nums.reduce((acc, n) => acc + n, 0) / nums.length;
  const factor = 10 ** decimals;
  return Math.round(avg * factor) / factor;
}

/**
 * Computes rolling 7-day or 30-day averages across sleep and daily biometric series.
 * Expects records sorted or unsorted; selects the most recent `windowDays` distinct calendar dates.
 */
export function summarizeBiometricWindow(
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  windowDays: 7 | 30,
): BiometricWindowSummary {
  const sortedSleep = [...sleepRecords]
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date))
    .slice(0, windowDays);
  const sortedBio = [...dailyBiometrics]
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date))
    .slice(0, windowDays);

  const avgSleepRaw = meanOfValid(
    sortedSleep.map((s) => s.total_sleep_sec),
    0,
  );
  const avgScoreRaw = meanOfValid(
    sortedSleep.map((s) => s.sleep_score),
    0,
  );
  const avgRhrRaw = meanOfValid(
    sortedBio.map((b) => b.resting_hr_bpm),
    1,
  );
  const avgHrvRaw = meanOfValid(
    sortedBio.map((b) => b.hrv_overnight_avg_ms),
    1,
  );
  const avgBbRaw = meanOfValid(
    sortedBio.map((b) => b.body_battery_wake),
    0,
  );
  const avgStressRaw = meanOfValid(
    sortedBio.map((b) => b.stress_avg),
    0,
  );

  return {
    windowDays,
    avgSleepSec: avgSleepRaw,
    avgSleepScore: avgScoreRaw,
    avgRestingHr_bpm: avgRhrRaw,
    avgHrv_ms: avgHrvRaw,
    avgBodyBatteryWake: avgBbRaw,
    avgStress: avgStressRaw,
  };
}

/**
 * Builds a chronologically ordered (`oldest -> newest`) aligned series of up to `limitDays`
 * dates combining `sleep_records` and `daily_biometrics` for responsive chart rendering.
 */
export function buildAlignedBiometricTrendSeries(
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  limitDays: 7 | 30,
): DailyTrendPoint[] {
  const sleepMap = new Map(sleepRecords.map((s) => [s.calendar_date, s]));
  const bioMap = new Map(dailyBiometrics.map((b) => [b.calendar_date, b]));

  const allDates = Array.from(new Set([...sleepMap.keys(), ...bioMap.keys()]))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, limitDays)
    .reverse();

  return allDates.map((date) => {
    const sleep = sleepMap.get(date);
    const bio = bioMap.get(date);
    return {
      calendar_date: date,
      sleepHours:
        sleep !== undefined ? Math.round((sleep.total_sleep_sec / 3600) * 100) / 100 : null,
      sleepScore: sleep?.sleep_score ?? null,
      restingHr_bpm: bio?.resting_hr_bpm ?? null,
      hrv_ms: bio?.hrv_overnight_avg_ms ?? sleep?.avg_overnight_hrv_ms ?? null,
      bodyBatteryWake: bio?.body_battery_wake ?? null,
      estOdi3PerHour: sleep?.est_odi3_per_hour ?? null,
    };
  });
}

export interface StrengthSetPatch {
  readonly set_order: number;
  readonly exercise_slug?: string;
  readonly set_type?: SetType;
  readonly repetitions?: number;
  readonly weight_kg?: number;
}

/**
 * Applies an inline athlete edit to a workout's `strength_sets` array (e.g. correcting a Garmin
 * watch auto-detected exercise name or entering barbell weight) and deterministically recomputes
 * `estimated_1rm_kg`, `total_volume_load_kg`, `total_sets`, and `total_reps`.
 */
export function applyStrengthSetEdit<T extends ParsedWorkoutDto>(
  workout: T,
  patch: StrengthSetPatch,
): T {
  const normalizedSlug =
    patch.exercise_slug !== undefined
      ? patch.exercise_slug
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "") || "unknown_exercise"
      : undefined;

  const updatedSets: ParsedStrengthSetDto[] = workout.strength_sets.map((s) => {
    if (s.set_order !== patch.set_order) {
      return s;
    }

    const nextReps =
      patch.repetitions !== undefined
        ? Math.max(0, Math.min(1000, Math.round(patch.repetitions)))
        : s.repetitions;
    const nextWeight =
      patch.weight_kg !== undefined
        ? Math.max(0, Math.min(1500, Math.round(patch.weight_kg * 100) / 100))
        : s.weight_kg;
    const nextType = patch.set_type ?? s.set_type;

    return {
      ...s,
      set_type: nextType,
      exercise_slug: normalizedSlug ?? s.exercise_slug,
      repetitions: nextReps,
      weight_kg: nextWeight,
      estimated_1rm_kg: computeEstimated1RmKg(nextWeight, nextReps),
    };
  });

  const totalVolumeLoadKg = computeSessionVolumeLoadKg(
    updatedSets.map((s) => ({
      setType: s.set_type,
      repetitions: s.repetitions,
      weight_kg: s.weight_kg,
    })),
  );
  const totalReps = updatedSets.reduce((sum, s) => sum + s.repetitions, 0);

  return {
    ...workout,
    strength_sets: updatedSets,
    total_volume_load_kg: totalVolumeLoadKg,
    total_sets: updatedSets.length,
    total_reps: totalReps,
  };
}
