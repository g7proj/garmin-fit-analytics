/**
 * Sync Diagnostics, Data Coverage Heatmap & Privacy-Safe Aggregate Exporter
 * (Layer 2: Core Biometrics & Analytics Domain).
 *
 * Strictly strips GPS polylines, raw coordinates, notes, and PII from exports.
 */

import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export interface CoverageDayCell {
  readonly calendar_date: string;
  readonly hasWorkout: boolean;
  readonly hasSleep: boolean;
  readonly hasBiometric: boolean;
  readonly coverageCount: 0 | 1 | 2 | 3;
}

export interface SyncCoverageSummary {
  readonly latestWorkoutDate: string | null;
  readonly latestSleepDate: string | null;
  readonly latestBiometricDate: string | null;
  readonly workoutCount: number;
  readonly sleepCount: number;
  readonly biometricCount: number;
  readonly coveredDaysCount: number;
  readonly totalWindowDays: number;
  readonly days: readonly CoverageDayCell[];
}

export interface PrivacySafeExportPayload {
  readonly exported_at: string;
  readonly schema_version: "1.0.0";
  readonly workouts: readonly {
    readonly local_date: string;
    readonly sport_category: string;
    readonly title: string | null;
    readonly moving_duration_sec: number;
    readonly distance_m: number;
    readonly elevation_gain_m: number | null;
    readonly avg_hr_bpm: number | null;
    readonly max_hr_bpm: number | null;
    readonly avg_speed_mps: number | null;
    readonly avg_cadence_spm: number | null;
    readonly total_volume_load_kg: number;
    readonly trimp_banister: number | null;
  }[];
  readonly sleep_records: readonly {
    readonly calendar_date: string;
    readonly total_sleep_sec: number;
    readonly deep_sleep_sec: number;
    readonly light_sleep_sec: number;
    readonly rem_sleep_sec: number;
    readonly awake_sec: number;
    readonly sleep_score: number | null;
    readonly avg_overnight_hrv_ms: number | null;
    readonly avg_respiration_brpm: number | null;
    readonly avg_spo2_pct: number | null;
  }[];
  readonly daily_biometrics: readonly {
    readonly calendar_date: string;
    readonly resting_hr_bpm: number | null;
    readonly hrv_overnight_avg_ms: number | null;
    readonly hrv_status: string | null;
    readonly body_battery_wake: number | null;
    readonly stress_avg: number | null;
    readonly steps_count: number | null;
    readonly body_mass_kg: number | null;
    readonly vo2max_running: number | null;
  }[];
}

function addDaysUtc(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes latest sync dates per data stream and an 84-day (12-week) coverage grid
 * ending on the most recent observed date (or `fallbackEndDate`).
 */
export function buildSyncCoverageSummary(
  workouts: readonly ParsedWorkoutDto[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  windowDays = 84,
  fallbackEndDate = "2026-12-01",
): SyncCoverageSummary {
  const workoutDates = new Set(workouts.map((w) => w.local_date));
  const sleepDates = new Set(sleepRecords.map((s) => s.calendar_date));
  const bioDates = new Set(dailyBiometrics.map((b) => b.calendar_date));

  const latestWorkoutDate =
    Array.from(workoutDates).sort((a, b) => b.localeCompare(a))[0] ?? null;
  const latestSleepDate =
    Array.from(sleepDates).sort((a, b) => b.localeCompare(a))[0] ?? null;
  const latestBiometricDate =
    Array.from(bioDates).sort((a, b) => b.localeCompare(a))[0] ?? null;

  const anchorCandidates = [latestWorkoutDate, latestSleepDate, latestBiometricDate].filter(
    (d): d is string => d !== null,
  );
  const endDate =
    anchorCandidates.sort((a, b) => b.localeCompare(a))[0] ?? fallbackEndDate;

  const days: CoverageDayCell[] = [];
  let coveredDaysCount = 0;

  for (let offset = -(windowDays - 1); offset <= 0; offset++) {
    const date = addDaysUtc(endDate, offset);
    const hasWorkout = workoutDates.has(date);
    const hasSleep = sleepDates.has(date);
    const hasBiometric = bioDates.has(date);
    const count = ((hasWorkout ? 1 : 0) +
      (hasSleep ? 1 : 0) +
      (hasBiometric ? 1 : 0)) as 0 | 1 | 2 | 3;
    if (count > 0) coveredDaysCount += 1;
    days.push({
      calendar_date: date,
      hasWorkout,
      hasSleep,
      hasBiometric,
      coverageCount: count,
    });
  }

  return {
    latestWorkoutDate,
    latestSleepDate,
    latestBiometricDate,
    workoutCount: workouts.length,
    sleepCount: sleepRecords.length,
    biometricCount: dailyBiometrics.length,
    coveredDaysCount,
    totalWindowDays: windowDays,
    days,
  };
}

/**
 * Builds a privacy-safe JSON export payload with GPS polylines, coordinates,
 * and personal notes stripped.
 */
export function buildPrivacySafeExportPayload(
  workouts: readonly (ParsedWorkoutDto & { readonly trimp_banister?: number | null })[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  exportedAtIso = new Date().toISOString(),
): PrivacySafeExportPayload {
  return {
    exported_at: exportedAtIso,
    schema_version: "1.0.0",
    workouts: workouts.map((w) => ({
      local_date: w.local_date,
      sport_category: w.sport_category,
      title: w.title,
      moving_duration_sec: w.moving_duration_sec,
      distance_m: w.distance_m,
      elevation_gain_m: w.elevation_gain_m,
      avg_hr_bpm: w.avg_hr_bpm,
      max_hr_bpm: w.max_hr_bpm,
      avg_speed_mps: w.avg_speed_mps,
      avg_cadence_spm: w.avg_cadence_spm,
      total_volume_load_kg: w.total_volume_load_kg,
      trimp_banister: w.trimp_banister ?? null,
    })),
    sleep_records: sleepRecords.map((s) => ({
      calendar_date: s.calendar_date,
      total_sleep_sec: s.total_sleep_sec,
      deep_sleep_sec: s.deep_sleep_sec,
      light_sleep_sec: s.light_sleep_sec,
      rem_sleep_sec: s.rem_sleep_sec,
      awake_sec: s.awake_sec,
      sleep_score: s.sleep_score,
      avg_overnight_hrv_ms: s.avg_overnight_hrv_ms,
      avg_respiration_brpm: s.avg_respiration_brpm,
      avg_spo2_pct: s.avg_spo2_pct,
    })),
    daily_biometrics: dailyBiometrics.map((b) => ({
      calendar_date: b.calendar_date,
      resting_hr_bpm: b.resting_hr_bpm,
      hrv_overnight_avg_ms: b.hrv_overnight_avg_ms,
      hrv_status: b.hrv_status,
      body_battery_wake: b.body_battery_wake,
      stress_avg: b.stress_avg,
      steps_count: b.steps_count,
      body_mass_kg: b.body_mass_kg,
      vo2max_running: b.vo2max_running,
    })),
  };
}

/**
 * Generates a daily merged CSV export (sleep + biometrics + daily workout totals)
 * without GPS coordinates or PII.
 */
export function buildPrivacySafeDailyCsv(
  workouts: readonly (ParsedWorkoutDto & { readonly trimp_banister?: number | null })[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): string {
  const sleepMap = new Map(sleepRecords.map((s) => [s.calendar_date, s]));
  const bioMap = new Map(dailyBiometrics.map((b) => [b.calendar_date, b]));
  const workoutByDate = new Map<
    string,
    { count: number; distance_m: number; duration_sec: number; trimp: number }
  >();

  for (const w of workouts) {
    const prev = workoutByDate.get(w.local_date) ?? {
      count: 0,
      distance_m: 0,
      duration_sec: 0,
      trimp: 0,
    };
    prev.count += 1;
    prev.distance_m += w.distance_m;
    prev.duration_sec += w.moving_duration_sec;
    prev.trimp += w.trimp_banister ?? 0;
    workoutByDate.set(w.local_date, prev);
  }

  const allDates = Array.from(
    new Set([...workoutByDate.keys(), ...sleepMap.keys(), ...bioMap.keys()]),
  ).sort((a, b) => b.localeCompare(a));

  const header = [
    "calendar_date",
    "workouts_count",
    "workout_distance_m",
    "workout_duration_sec",
    "workout_trimp",
    "total_sleep_sec",
    "sleep_score",
    "resting_hr_bpm",
    "hrv_overnight_avg_ms",
    "body_battery_wake",
    "stress_avg",
    "steps_count",
    "body_mass_kg",
    "vo2max_running",
  ].join(",");

  const rows = allDates.map((date) => {
    const wk = workoutByDate.get(date);
    const sl = sleepMap.get(date);
    const bio = bioMap.get(date);
    return [
      date,
      wk?.count ?? 0,
      wk ? Math.round(wk.distance_m) : 0,
      wk ? Math.round(wk.duration_sec) : 0,
      wk ? Math.round(wk.trimp * 10) / 10 : 0,
      sl?.total_sleep_sec ?? "",
      sl?.sleep_score ?? "",
      bio?.resting_hr_bpm ?? "",
      bio?.hrv_overnight_avg_ms ?? sl?.avg_overnight_hrv_ms ?? "",
      bio?.body_battery_wake ?? "",
      bio?.stress_avg ?? "",
      bio?.steps_count ?? "",
      bio?.body_mass_kg ?? "",
      bio?.vo2max_running ?? "",
    ].join(",");
  });

  return [header, ...rows].join("\n");
}
