import { describe, expect, it } from "vitest";
import {
  buildPrivacySafeDailyCsv,
  buildPrivacySafeExportPayload,
  buildSyncCoverageSummary,
} from "@/domain/analytics/sync-diagnostics";
import {
  createEmptyDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

const SAMPLE_WORKOUT: ParsedWorkoutDto & { readonly trimp_banister: number } = {
  source_file_hash: "a".repeat(64),
  source_format: "fit",
  parser_version: PARSER_ENGINE_VERSION,
  title: "Morning Run",
  sport_category: "running",
  garmin_sport_raw: "running",
  garmin_sub_sport_raw: "street",
  started_at: "2026-11-29T07:00:00.000Z",
  ended_at: "2026-11-29T07:45:00.000Z",
  local_date: "2026-11-29",
  timezone_iana: "Europe/Rome",
  elapsed_duration_sec: 2700,
  moving_duration_sec: 2700,
  distance_m: 10_000,
  elevation_gain_m: 50,
  elevation_loss_m: 50,
  avg_hr_bpm: 152,
  max_hr_bpm: 171,
  avg_speed_mps: 3.7,
  max_speed_mps: 4.3,
  avg_cadence_spm: 178,
  avg_stride_length_m: 1.2,
  avg_vertical_oscillation_mm: null,
  avg_ground_contact_time_ms: null,
  avg_power_watts: null,
  normalized_power_watts: null,
  kilocalories: 600,
  training_effect_aerobic: 3.5,
  training_effect_anaerobic: 0.5,
  total_volume_load_kg: 0,
  total_sets: 0,
  total_reps: 0,
  hr_zone_seconds: { z1: 300, z2: 1800, z3: 400, z4: 200, z5: 0 },
  route_polyline: "secret_polyline_coordinates",
  laps: [],
  strength_sets: [],
  streams: null,
  trimp_banister: 82,
};

const SAMPLE_SLEEP: ParsedSleepRecordDto = {
  calendar_date: "2026-11-29",
  sleep_start_at: "2026-11-28T22:30:00.000Z",
  sleep_end_at: "2026-11-29T06:30:00.000Z",
  timezone_iana: "Europe/Rome",
  total_sleep_sec: 28_800,
  deep_sleep_sec: 6_000,
  light_sleep_sec: 16_000,
  rem_sleep_sec: 6_800,
  awake_sec: 900,
  nap_total_sec: 0,
  sleep_score: 88,
  sleep_quality_qualifier: "GOOD",
  avg_overnight_hr_bpm: 48,
  lowest_overnight_hr_bpm: 44,
  avg_overnight_hrv_ms: 72,
  avg_respiration_brpm: 14.1,
  avg_spo2_pct: 97,
  restless_moments_count: 2,
  hypnogram_stages: [],
  source_payload_hash: "b".repeat(64),
};

describe("Sync Diagnostics & Privacy-Safe Exports", () => {
  it("computes latest sync dates and 84-day coverage grid", () => {
    const bio = {
      ...createEmptyDailyBiometricDto("2026-11-29"),
      resting_hr_bpm: 46,
      hrv_overnight_avg_ms: 72,
    };

    const summary = buildSyncCoverageSummary([SAMPLE_WORKOUT], [SAMPLE_SLEEP], [bio], 84);
    expect(summary.latestWorkoutDate).toBe("2026-11-29");
    expect(summary.latestSleepDate).toBe("2026-11-29");
    expect(summary.latestBiometricDate).toBe("2026-11-29");
    expect(summary.coveredDaysCount).toBe(1);
    expect(summary.days).toHaveLength(84);
    expect(summary.days[83]?.coverageCount).toBe(3);

    const empty = buildSyncCoverageSummary([], [], [], 14, "2026-11-30");
    expect(empty.latestWorkoutDate).toBeNull();
    expect(empty.coveredDaysCount).toBe(0);
    expect(empty.days).toHaveLength(14);
  });

  it("generates privacy-safe JSON and CSV exports without GPS polylines", () => {
    const bio = {
      ...createEmptyDailyBiometricDto("2026-11-29"),
      resting_hr_bpm: 46,
      hrv_overnight_avg_ms: 72,
      body_battery_wake: 90,
      stress_avg: 22,
    };

    const jsonPayload = buildPrivacySafeExportPayload(
      [SAMPLE_WORKOUT],
      [SAMPLE_SLEEP],
      [bio],
      "2026-12-01T00:00:00.000Z",
    );
    expect(JSON.stringify(jsonPayload)).not.toContain("secret_polyline_coordinates");
    expect(jsonPayload.workouts[0]?.trimp_banister).toBe(82);

    const csv = buildPrivacySafeDailyCsv([SAMPLE_WORKOUT], [SAMPLE_SLEEP], [bio]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("calendar_date,workouts_count");
    expect(lines[1]).toContain("2026-11-29,1,10000,2700,82,28800,88,46,72,90,22");

    // Sparse days: workout-only (2 workouts same day, one without trimp), sleep-only, bio-only
    const workoutNoTrimp = {
      ...SAMPLE_WORKOUT,
      local_date: "2026-11-28",
      trimp_banister: undefined,
    } as unknown as typeof SAMPLE_WORKOUT;
    const workoutWithTrimp = {
      ...SAMPLE_WORKOUT,
      local_date: "2026-11-28",
      trimp_banister: 40,
    };
    const sparseSleep = {
      ...SAMPLE_SLEEP,
      calendar_date: "2026-11-27",
      sleep_score: null,
      avg_overnight_hrv_ms: null,
    };
    const sparseBio = createEmptyDailyBiometricDto("2026-11-26");

    const sparseJson = buildPrivacySafeExportPayload(
      [workoutNoTrimp],
      [sparseSleep],
      [sparseBio],
    );
    expect(sparseJson.workouts[0]?.trimp_banister).toBeNull();

    const sparseCsv = buildPrivacySafeDailyCsv(
      [workoutNoTrimp, workoutWithTrimp],
      [sparseSleep],
      [sparseBio],
    );
    expect(sparseCsv.split("\n")).toHaveLength(4);
  });
});
