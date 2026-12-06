/**
 * Canonical Sleep & Daily Biometrics DTOs and Non-Destructive Partial-Merge Engine
 * (Layer 2: Core Biometrics Domain).
 */

import { z } from "zod";
import {
  HrvStatusSchema,
  type HrvStatus,
  SleepQualityQualifierSchema,
  type SleepQualityQualifier,
} from "@/domain/types/common";

export const CalendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const HypnogramStageSchema = z
  .object({
    start_offset_sec: z.number().int().nonnegative(),
    stage: z.enum(["deep", "light", "rem", "awake"]),
  })
  .strict();
export type HypnogramStageDto = z.infer<typeof HypnogramStageSchema>;

export const BreathingDisruptionEventSchema = z
  .object({
    start_offset_sec: z.number().int().nonnegative(),
    end_offset_sec: z.number().int().nonnegative(),
    value: z.number().nullable(),
  })
  .strict();
export type BreathingDisruptionEventDto = z.infer<typeof BreathingDisruptionEventSchema>;

export const SleepStreamsDtoSchema = z
  .object({
    hr_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    hr_bpm: z.array(z.number().int().min(20).max(220)).default([]),
    spo2_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    spo2_pct: z.array(z.number().int().min(50).max(100)).default([]),
    spo2_confidence: z.array(z.number().int().min(0).max(100)).default([]),
    resp_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    resp_brpm: z.array(z.number().min(4).max(50)).default([]),
    movement_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    movement_level: z.array(z.number().min(0).max(1000)).default([]),
    hrv_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    hrv_ms: z.array(z.number().min(1).max(400)).default([]),
    stress_offset_sec: z.array(z.number().int().nonnegative()).default([]),
    stress_level: z.array(z.number().int().min(0).max(100)).default([]),
    breathing_disruption_events: z.array(BreathingDisruptionEventSchema).default([]),
    parser_version: z.string().min(1).default("1.0.0"),
  })
  .strict();
export type SleepStreamsDto = z.infer<typeof SleepStreamsDtoSchema>;

export const ParsedSleepRecordDtoSchema = z
  .object({
    calendar_date: CalendarDateSchema,
    sleep_start_at: z.string().datetime(),
    sleep_end_at: z.string().datetime(),
    timezone_iana: z.string().min(1),
    total_sleep_sec: z.number().int().min(0).max(86_400),
    deep_sleep_sec: z.number().int().nonnegative(),
    light_sleep_sec: z.number().int().nonnegative(),
    rem_sleep_sec: z.number().int().nonnegative(),
    awake_sec: z.number().int().nonnegative(),
    nap_total_sec: z.number().int().nonnegative(),
    sleep_score: z.number().int().min(0).max(100).nullable(),
    sleep_quality_qualifier: SleepQualityQualifierSchema.nullable(),
    avg_overnight_hr_bpm: z.number().min(20).max(220).nullable(),
    lowest_overnight_hr_bpm: z.number().int().min(20).max(220).nullable(),
    avg_overnight_hrv_ms: z.number().min(1).max(350).nullable(),
    avg_respiration_brpm: z.number().min(4).max(50).nullable(),
    avg_spo2_pct: z.number().min(50).max(100).nullable(),
    restless_moments_count: z.number().int().nonnegative().nullable(),
    hypnogram_stages: z.array(HypnogramStageSchema),
    source_payload_hash: z.string().length(64),
    est_odi3_per_hour: z.number().min(0).max(200).nullable().optional(),
    est_odi4_per_hour: z.number().min(0).max(200).nullable().optional(),
    spo2_min_pct: z.number().min(50).max(100).nullable().optional(),
    spo2_t90_sec: z.number().int().min(0).max(86_400).nullable().optional(),
    cvhr_index_per_hour: z.number().min(0).max(200).nullable().optional(),
    valid_spo2_sec: z.number().int().min(0).max(86_400).nullable().optional(),
    respiratory_algorithm_version: z.string().nullable().optional(),
    streams: SleepStreamsDtoSchema.nullable().optional(),
  })
  .strict();
export type ParsedSleepRecordDto = z.infer<typeof ParsedSleepRecordDtoSchema>;

export const ParsedDailyBiometricDtoSchema = z
  .object({
    calendar_date: CalendarDateSchema,
    resting_hr_bpm: z.number().int().min(20).max(220).nullable(),
    seven_day_avg_rhr_bpm: z.number().min(20).max(220).nullable(),
    min_hr_bpm: z.number().int().min(20).max(220).nullable(),
    max_hr_bpm: z.number().int().min(25).max(255).nullable(),
    hrv_overnight_avg_ms: z.number().min(1).max(350).nullable(),
    hrv_5min_high_ms: z.number().min(1).max(400).nullable(),
    hrv_7d_baseline_ms: z.number().min(1).max(350).nullable(),
    hrv_baseline_low_ms: z.number().nonnegative().nullable(),
    hrv_baseline_high_ms: z.number().nonnegative().nullable(),
    hrv_status: HrvStatusSchema.nullable(),
    stress_avg: z.number().int().min(0).max(100).nullable(),
    stress_max: z.number().int().min(0).max(100).nullable(),
    stress_rest_sec: z.number().int().nonnegative().nullable(),
    stress_low_sec: z.number().int().nonnegative().nullable(),
    stress_medium_sec: z.number().int().nonnegative().nullable(),
    stress_high_sec: z.number().int().nonnegative().nullable(),
    body_battery_charged: z.number().int().min(0).max(100).nullable(),
    body_battery_drained: z.number().int().min(0).max(100).nullable(),
    body_battery_high: z.number().int().min(0).max(100).nullable(),
    body_battery_low: z.number().int().min(0).max(100).nullable(),
    body_battery_wake: z.number().int().min(0).max(100).nullable(),
    steps_count: z.number().int().nonnegative().nullable(),
    floors_climbed: z.number().nonnegative().nullable(),
    active_kilocalories: z.number().int().nonnegative().nullable(),
    total_kilocalories: z.number().int().nonnegative().nullable(),
    moderate_intensity_min: z.number().int().nonnegative().nullable(),
    vigorous_intensity_min: z.number().int().nonnegative().nullable(),
    body_mass_kg: z.number().min(20).max(300).nullable(),
    body_fat_pct: z.number().min(1).max(75).nullable(),
    lean_body_mass_kg: z.number().min(10).max(250).nullable().optional().default(null),
    bone_mass_kg: z.number().min(0.5).max(20).nullable().optional().default(null),
    body_water_mass_kg: z.number().min(5).max(200).nullable().optional().default(null),
    bmr_kcal: z.number().int().min(500).max(6000).nullable().optional().default(null),
    vo2max_running: z.number().min(10).max(99).nullable(),
    lactate_threshold_hr_bpm: z.number().int().min(80).max(220).nullable().optional().default(null),
    lactate_threshold_pace_sec_per_km: z.number().int().min(120).max(900).nullable().optional().default(null),
    garmin_5k_pred_sec: z.number().int().min(600).max(7200).nullable().optional().default(null),
    garmin_10k_pred_sec: z.number().int().min(1200).max(14400).nullable().optional().default(null),
    garmin_half_pred_sec: z.number().int().min(2700).max(28800).nullable().optional().default(null),
    garmin_marathon_pred_sec: z.number().int().min(6000).max(57600).nullable().optional().default(null),
    snapshot_hr_bpm: z.number().int().min(25).max(220).nullable().optional().default(null),
    snapshot_hrv_ms: z.number().min(1).max(350).nullable().optional().default(null),
    snapshot_respiration_brpm: z.number().min(4).max(50).nullable().optional().default(null),
    snapshot_spo2_pct: z.number().min(50).max(100).nullable().optional().default(null),
    snapshot_stress: z.number().int().min(0).max(100).nullable().optional().default(null),
  })
  .strict();
export type ParsedDailyBiometricDto = z.infer<typeof ParsedDailyBiometricDtoSchema>;

export function createEmptyDailyBiometricDto(calendarDate: string): ParsedDailyBiometricDto {
  return {
    calendar_date: calendarDate,
    resting_hr_bpm: null,
    seven_day_avg_rhr_bpm: null,
    min_hr_bpm: null,
    max_hr_bpm: null,
    hrv_overnight_avg_ms: null,
    hrv_5min_high_ms: null,
    hrv_7d_baseline_ms: null,
    hrv_baseline_low_ms: null,
    hrv_baseline_high_ms: null,
    hrv_status: null,
    stress_avg: null,
    stress_max: null,
    stress_rest_sec: null,
    stress_low_sec: null,
    stress_medium_sec: null,
    stress_high_sec: null,
    body_battery_charged: null,
    body_battery_drained: null,
    body_battery_high: null,
    body_battery_low: null,
    body_battery_wake: null,
    steps_count: null,
    floors_climbed: null,
    active_kilocalories: null,
    total_kilocalories: null,
    moderate_intensity_min: null,
    vigorous_intensity_min: null,
    body_mass_kg: null,
    body_fat_pct: null,
    lean_body_mass_kg: null,
    bone_mass_kg: null,
    body_water_mass_kg: null,
    bmr_kcal: null,
    vo2max_running: null,
    lactate_threshold_hr_bpm: null,
    lactate_threshold_pace_sec_per_km: null,
    garmin_5k_pred_sec: null,
    garmin_10k_pred_sec: null,
    garmin_half_pred_sec: null,
    garmin_marathon_pred_sec: null,
    snapshot_hr_bpm: null,
    snapshot_hrv_ms: null,
    snapshot_respiration_brpm: null,
    snapshot_spo2_pct: null,
    snapshot_stress: null,
  };
}

/**
 * Non-destructively merges an incoming `ParsedDailyBiometricDto` over an existing record
 * for the same `calendar_date` (`COALESCE(incoming, existing)` semantics).
 */
export function mergeDailyBiometricDtos(
  existing: ParsedDailyBiometricDto,
  incoming: Partial<ParsedDailyBiometricDto> & { calendar_date: string },
): ParsedDailyBiometricDto {
  return ParsedDailyBiometricDtoSchema.parse({
    calendar_date: existing.calendar_date,
    resting_hr_bpm: incoming.resting_hr_bpm ?? existing.resting_hr_bpm,
    seven_day_avg_rhr_bpm: incoming.seven_day_avg_rhr_bpm ?? existing.seven_day_avg_rhr_bpm,
    min_hr_bpm: incoming.min_hr_bpm ?? existing.min_hr_bpm,
    max_hr_bpm: incoming.max_hr_bpm ?? existing.max_hr_bpm,
    hrv_overnight_avg_ms: incoming.hrv_overnight_avg_ms ?? existing.hrv_overnight_avg_ms,
    hrv_5min_high_ms: incoming.hrv_5min_high_ms ?? existing.hrv_5min_high_ms,
    hrv_7d_baseline_ms: incoming.hrv_7d_baseline_ms ?? existing.hrv_7d_baseline_ms,
    hrv_baseline_low_ms: incoming.hrv_baseline_low_ms ?? existing.hrv_baseline_low_ms,
    hrv_baseline_high_ms: incoming.hrv_baseline_high_ms ?? existing.hrv_baseline_high_ms,
    hrv_status: incoming.hrv_status ?? existing.hrv_status,
    stress_avg: incoming.stress_avg ?? existing.stress_avg,
    stress_max: incoming.stress_max ?? existing.stress_max,
    stress_rest_sec: incoming.stress_rest_sec ?? existing.stress_rest_sec,
    stress_low_sec: incoming.stress_low_sec ?? existing.stress_low_sec,
    stress_medium_sec: incoming.stress_medium_sec ?? existing.stress_medium_sec,
    stress_high_sec: incoming.stress_high_sec ?? existing.stress_high_sec,
    body_battery_charged: incoming.body_battery_charged ?? existing.body_battery_charged,
    body_battery_drained: incoming.body_battery_drained ?? existing.body_battery_drained,
    body_battery_high: incoming.body_battery_high ?? existing.body_battery_high,
    body_battery_low: incoming.body_battery_low ?? existing.body_battery_low,
    body_battery_wake: incoming.body_battery_wake ?? existing.body_battery_wake,
    steps_count: incoming.steps_count ?? existing.steps_count,
    floors_climbed: incoming.floors_climbed ?? existing.floors_climbed,
    active_kilocalories: incoming.active_kilocalories ?? existing.active_kilocalories,
    total_kilocalories: incoming.total_kilocalories ?? existing.total_kilocalories,
    moderate_intensity_min: incoming.moderate_intensity_min ?? existing.moderate_intensity_min,
    vigorous_intensity_min: incoming.vigorous_intensity_min ?? existing.vigorous_intensity_min,
    body_mass_kg: incoming.body_mass_kg ?? existing.body_mass_kg,
    body_fat_pct: incoming.body_fat_pct ?? existing.body_fat_pct,
    lean_body_mass_kg: incoming.lean_body_mass_kg ?? existing.lean_body_mass_kg,
    bone_mass_kg: incoming.bone_mass_kg ?? existing.bone_mass_kg,
    body_water_mass_kg: incoming.body_water_mass_kg ?? existing.body_water_mass_kg,
    bmr_kcal: incoming.bmr_kcal ?? existing.bmr_kcal,
    vo2max_running: incoming.vo2max_running ?? existing.vo2max_running,
    lactate_threshold_hr_bpm:
      incoming.lactate_threshold_hr_bpm ?? existing.lactate_threshold_hr_bpm,
    lactate_threshold_pace_sec_per_km:
      incoming.lactate_threshold_pace_sec_per_km ?? existing.lactate_threshold_pace_sec_per_km,
    garmin_5k_pred_sec: incoming.garmin_5k_pred_sec ?? existing.garmin_5k_pred_sec,
    garmin_10k_pred_sec: incoming.garmin_10k_pred_sec ?? existing.garmin_10k_pred_sec,
    garmin_half_pred_sec: incoming.garmin_half_pred_sec ?? existing.garmin_half_pred_sec,
    garmin_marathon_pred_sec:
      incoming.garmin_marathon_pred_sec ?? existing.garmin_marathon_pred_sec,
    snapshot_hr_bpm: incoming.snapshot_hr_bpm ?? existing.snapshot_hr_bpm,
    snapshot_hrv_ms: incoming.snapshot_hrv_ms ?? existing.snapshot_hrv_ms,
    snapshot_respiration_brpm:
      incoming.snapshot_respiration_brpm ?? existing.snapshot_respiration_brpm,
    snapshot_spo2_pct: incoming.snapshot_spo2_pct ?? existing.snapshot_spo2_pct,
    snapshot_stress: incoming.snapshot_stress ?? existing.snapshot_stress,
  });
}

/**
 * Determines whether a sleep episode is a daytime nap (`< 3h` duration starting between
 * `10:00` and `18:00` local time) rather than a primary overnight sleep session.
 */
export function isDaytimeNapEpisode(
  sleepStartUtcIso: string,
  durationSec: number,
  timezoneIana: string,
): boolean {
  if (durationSec <= 0 || durationSec >= 10_800) {
    return false;
  }

  let hourLocal = new Date(sleepStartUtcIso).getUTCHours();
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezoneIana.trim() || "UTC",
      hour: "numeric",
      hour12: false,
    }).format(new Date(sleepStartUtcIso));
    const parsedHour = Number(hourStr);
    if (Number.isFinite(parsedHour)) {
      hourLocal = parsedHour % 24;
    }
  } catch {
    // Fallback to UTC hour if invalid timezone
  }

  return hourLocal >= 10 && hourLocal < 18;
}

function coalesceField<T>(a: T | null | undefined, b: T | null | undefined): T | null {
  return a ?? b ?? null;
}

/**
 * Merges two sleep episodes mapped to the same `calendar_date`:
 * - If one is a daytime nap, adds its duration to `nap_total_sec` on the primary overnight record.
 * - Otherwise keeps the longer primary sleep window while coalescing optional metrics (`sleep_score`, `hrv`, etc.).
 */
export function mergeSleepRecordDtos(
  existing: ParsedSleepRecordDto,
  incoming: ParsedSleepRecordDto,
): ParsedSleepRecordDto {
  if (existing.source_payload_hash === incoming.source_payload_hash) {
    const hasNewStreams = Boolean(incoming.streams && !existing.streams);
    const hasNewResp = Boolean(
      incoming.respiratory_algorithm_version && !existing.respiratory_algorithm_version,
    );
    if (!hasNewStreams && !hasNewResp) {
      return existing;
    }
    return {
      ...existing,
      est_odi3_per_hour: coalesceField(incoming.est_odi3_per_hour, existing.est_odi3_per_hour),
      est_odi4_per_hour: coalesceField(incoming.est_odi4_per_hour, existing.est_odi4_per_hour),
      spo2_min_pct: coalesceField(incoming.spo2_min_pct, existing.spo2_min_pct),
      spo2_t90_sec: coalesceField(incoming.spo2_t90_sec, existing.spo2_t90_sec),
      cvhr_index_per_hour: coalesceField(incoming.cvhr_index_per_hour, existing.cvhr_index_per_hour),
      valid_spo2_sec: coalesceField(incoming.valid_spo2_sec, existing.valid_spo2_sec),
      respiratory_algorithm_version: coalesceField(
        incoming.respiratory_algorithm_version,
        existing.respiratory_algorithm_version,
      ),
      streams: coalesceField(incoming.streams, existing.streams),
    };
  }

  const incomingIsNap = isDaytimeNapEpisode(
    incoming.sleep_start_at,
    incoming.total_sleep_sec,
    incoming.timezone_iana,
  );
  const existingIsNap = isDaytimeNapEpisode(
    existing.sleep_start_at,
    existing.total_sleep_sec,
    existing.timezone_iana,
  );

  if (incomingIsNap && !existingIsNap) {
    return {
      ...existing,
      nap_total_sec: existing.nap_total_sec + incoming.total_sleep_sec + incoming.nap_total_sec,
    };
  }

  if (existingIsNap && !incomingIsNap) {
    return {
      ...incoming,
      nap_total_sec: incoming.nap_total_sec + existing.total_sleep_sec + existing.nap_total_sec,
    };
  }

  const incomingHasStages =
    incoming.deep_sleep_sec > 0 || incoming.rem_sleep_sec > 0 || incoming.awake_sec > 0;
  const existingHasStages =
    existing.deep_sleep_sec > 0 || existing.rem_sleep_sec > 0 || existing.awake_sec > 0;

  const primary =
    incomingHasStages && !existingHasStages
      ? incoming
      : !incomingHasStages && existingHasStages
        ? existing
        : incoming.total_sleep_sec >= existing.total_sleep_sec
          ? incoming
          : existing;
  const secondary = primary === incoming ? existing : incoming;

  return ParsedSleepRecordDtoSchema.parse({
    ...primary,
    nap_total_sec: Math.max(primary.nap_total_sec, secondary.nap_total_sec),
    sleep_score: primary.sleep_score ?? secondary.sleep_score,
    sleep_quality_qualifier:
      primary.sleep_quality_qualifier ?? secondary.sleep_quality_qualifier,
    avg_overnight_hr_bpm: primary.avg_overnight_hr_bpm ?? secondary.avg_overnight_hr_bpm,
    lowest_overnight_hr_bpm:
      primary.lowest_overnight_hr_bpm ?? secondary.lowest_overnight_hr_bpm,
    avg_overnight_hrv_ms: primary.avg_overnight_hrv_ms ?? secondary.avg_overnight_hrv_ms,
    avg_respiration_brpm: primary.avg_respiration_brpm ?? secondary.avg_respiration_brpm,
    avg_spo2_pct: primary.avg_spo2_pct ?? secondary.avg_spo2_pct,
    restless_moments_count:
      primary.restless_moments_count ?? secondary.restless_moments_count,
    hypnogram_stages:
      primary.hypnogram_stages.length > 0
        ? primary.hypnogram_stages
        : secondary.hypnogram_stages,
    est_odi3_per_hour: coalesceField(primary.est_odi3_per_hour, secondary.est_odi3_per_hour),
    est_odi4_per_hour: coalesceField(primary.est_odi4_per_hour, secondary.est_odi4_per_hour),
    spo2_min_pct: coalesceField(primary.spo2_min_pct, secondary.spo2_min_pct),
    spo2_t90_sec: coalesceField(primary.spo2_t90_sec, secondary.spo2_t90_sec),
    cvhr_index_per_hour: coalesceField(primary.cvhr_index_per_hour, secondary.cvhr_index_per_hour),
    valid_spo2_sec: coalesceField(primary.valid_spo2_sec, secondary.valid_spo2_sec),
    respiratory_algorithm_version: coalesceField(
      primary.respiratory_algorithm_version,
      secondary.respiratory_algorithm_version,
    ),
    streams: coalesceField(primary.streams, secondary.streams),
  });
}

export function normalizeHrvStatus(raw: unknown): HrvStatus | null {
  if (typeof raw !== "string") return null;
  const upper = raw.trim().toUpperCase();
  if (
    upper === "BALANCED" ||
    upper === "UNBALANCED" ||
    upper === "LOW" ||
    upper === "POOR" ||
    upper === "NONE"
  ) {
    return upper;
  }
  return null;
}

export function normalizeSleepQualifier(
  raw: unknown,
  fallbackScore: number | null = null,
): SleepQualityQualifier | null {
  if (typeof raw === "string") {
    const upper = raw.trim().toUpperCase();
    if (
      upper === "EXCELLENT" ||
      upper === "GOOD" ||
      upper === "FAIR" ||
      upper === "POOR"
    ) {
      return upper;
    }
  }
  if (fallbackScore !== null) {
    if (fallbackScore >= 90) return "EXCELLENT";
    if (fallbackScore >= 80) return "GOOD";
    if (fallbackScore >= 60) return "FAIR";
    return "POOR";
  }
  return null;
}
