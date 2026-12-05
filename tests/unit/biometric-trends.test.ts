import { describe, expect, it } from "vitest";
import {
  createEmptyDailyBiometricDto,
  mergeSleepRecordDtos,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import {
  applyStrengthSetEdit,
  buildAlignedBiometricTrendSeries,
  summarizeBiometricWindow,
} from "@/domain/biometrics/trends";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeSleep(date: string, hours: number, score: number | null, hrv: number | null): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T22:30:00.000Z`,
    sleep_end_at: `${date}T23:30:00.000Z`,
    timezone_iana: "Europe/Rome",
    total_sleep_sec: Math.round(hours * 3600),
    deep_sleep_sec: 5400,
    light_sleep_sec: 14_400,
    rem_sleep_sec: 5400,
    awake_sec: 900,
    nap_total_sec: 0,
    sleep_score: score,
    sleep_quality_qualifier: score !== null && score >= 85 ? "GOOD" : null,
    avg_overnight_hr_bpm: 48,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: hrv,
    avg_respiration_brpm: 14,
    avg_spo2_pct: 97,
    restless_moments_count: 2,
    hypnogram_stages: [],
    source_payload_hash: "1".repeat(64),
  };
}

describe("Biometric Window Summary & Aligned Trend Series", () => {
  it("computes rolling 7d/30d averages and handles empty inputs cleanly", () => {
    const empty = summarizeBiometricWindow([], [], 7);
    expect(empty).toEqual({
      windowDays: 7,
      avgSleepSec: null,
      avgSleepScore: null,
      avgRestingHr_bpm: null,
      avgHrv_ms: null,
      avgBodyBatteryWake: null,
      avgStress: null,
    });

    const sleep = [
      makeSleep("2026-11-27", 7.5, null, null),
      { ...makeSleep("2026-11-28", 8, 88, 70), est_odi3_per_hour: 3.4 },
      makeSleep("2026-11-29", 7, 82, 66),
    ];
    const bio = [
      {
        ...createEmptyDailyBiometricDto("2026-11-28"),
        resting_hr_bpm: 46,
        hrv_overnight_avg_ms: 70,
        body_battery_wake: 90,
        stress_avg: 24,
      },
      {
        ...createEmptyDailyBiometricDto("2026-11-29"),
        resting_hr_bpm: 48,
        hrv_overnight_avg_ms: 66,
        body_battery_wake: 82,
        stress_avg: 30,
      },
      {
        ...createEmptyDailyBiometricDto("2026-11-30"),
        resting_hr_bpm: 45,
      },
    ];

    const summary = summarizeBiometricWindow(sleep, bio, 7);
    expect(summary.avgSleepSec).toBe(27_000);
    expect(summary.avgSleepScore).toBe(85);
    expect(summary.avgRestingHr_bpm).toBe(46.3);
    expect(summary.avgHrv_ms).toBe(68);
    expect(summary.avgBodyBatteryWake).toBe(86);
    expect(summary.avgStress).toBe(27);

    const series = buildAlignedBiometricTrendSeries(sleep, bio, 30);
    expect(series.map((p) => p.calendar_date)).toEqual([
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
      "2026-11-30",
    ]);
    expect(series[0]?.hrv_ms).toBeNull();
    expect(series[0]?.estOdi3PerHour).toBeNull();
    expect(series[1]?.sleepHours).toBe(8);
    expect(series[1]?.estOdi3PerHour).toBe(3.4);
    expect(series[2]?.hrv_ms).toBe(66);
    expect(series[3]?.sleepHours).toBeNull();
    expect(series[3]?.estOdi3PerHour).toBeNull();
  });

  it("recalculates Volume Load, e1RM, and reps on inline strength-set edits", () => {
    const workout: ParsedWorkoutDto = {
      source_file_hash: "c".repeat(64),
      source_format: "fit",
      parser_version: PARSER_ENGINE_VERSION,
      title: "Olympic Lifting",
      sport_category: "olympic_lifting",
      garmin_sport_raw: "training",
      garmin_sub_sport_raw: "strengthTraining",
      started_at: "2026-11-29T16:00:00.000Z",
      ended_at: "2026-11-29T17:00:00.000Z",
      local_date: "2026-11-29",
      timezone_iana: "Europe/Rome",
      elapsed_duration_sec: 3600,
      moving_duration_sec: 3600,
      distance_m: 0,
      elevation_gain_m: null,
      elevation_loss_m: null,
      avg_hr_bpm: 120,
      max_hr_bpm: 150,
      avg_speed_mps: null,
      max_speed_mps: null,
      avg_cadence_spm: null,
      avg_stride_length_m: null,
      avg_vertical_oscillation_mm: null,
      avg_ground_contact_time_ms: null,
      avg_power_watts: null,
      normalized_power_watts: null,
      kilocalories: 320,
      training_effect_aerobic: null,
      training_effect_anaerobic: null,
      total_volume_load_kg: 300,
      total_sets: 2,
      total_reps: 6,
      hr_zone_seconds: { z1: 1200, z2: 1200, z3: 0, z4: 0, z5: 0 },
      route_polyline: null,
      laps: [],
      strength_sets: [
        {
          set_order: 1,
          set_type: "working",
          exercise_slug: "unknown_exercise",
          garmin_category_id: null,
          garmin_subcategory_id: null,
          garmin_exercise_name_raw: null,
          repetitions: 3,
          weight_kg: 50,
          is_bodyweight_plus_load: false,
          active_duration_sec: 15,
          rest_duration_sec: 90,
          estimated_1rm_kg: 55,
        },
        {
          set_order: 2,
          set_type: "working",
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 3,
          weight_kg: 50,
          is_bodyweight_plus_load: false,
          active_duration_sec: 15,
          rest_duration_sec: null,
          estimated_1rm_kg: 55,
        },
      ],
      streams: null,
    };

    const edited = applyStrengthSetEdit(workout, {
      set_order: 1,
      exercise_slug: "Power Clean!",
      repetitions: 2,
      weight_kg: 100,
    });

    expect(edited.strength_sets[0]?.exercise_slug).toBe("power_clean");
    expect(edited.strength_sets[0]?.estimated_1rm_kg).toBe(106.67);
    expect(edited.total_volume_load_kg).toBe(2 * 100 + 3 * 50);
    expect(edited.total_reps).toBe(5);

    const warmupFallback = applyStrengthSetEdit(edited, {
      set_order: 2,
      set_type: "warmup",
      exercise_slug: "!!!",
    });
    expect(warmupFallback.strength_sets[1]?.exercise_slug).toBe("unknown_exercise");
    expect(warmupFallback.strength_sets[1]?.set_type).toBe("warmup");
    expect(warmupFallback.total_volume_load_kg).toBe(200);

    const noSlugPatch = applyStrengthSetEdit(warmupFallback, {
      set_order: 1,
      repetitions: 3,
    });
    expect(noSlugPatch.strength_sets[0]?.exercise_slug).toBe("power_clean");
    expect(noSlugPatch.total_volume_load_kg).toBe(300);
  });

  it("preserves stage-rich Garmin sleep records when merging with stage-less Intervals.icu records", () => {
    const withStages = makeSleep("2026-12-03", 7.0, 82, 70);
    const stageLessLonger: ParsedSleepRecordDto = {
      ...makeSleep("2026-12-03", 7.5, 80, null),
      deep_sleep_sec: 0,
      rem_sleep_sec: 0,
      light_sleep_sec: 27_000,
      awake_sec: 0,
      source_payload_hash: "2".repeat(64),
    };
    const stageLessShorter: ParsedSleepRecordDto = {
      ...stageLessLonger,
      total_sleep_sec: 24_000,
      light_sleep_sec: 24_000,
      source_payload_hash: "3".repeat(64),
    };

    // Existing has stages, incoming has none -> keeps existing stages
    const merged1 = mergeSleepRecordDtos(withStages, stageLessLonger);
    expect(merged1.deep_sleep_sec).toBe(5400);
    expect(merged1.rem_sleep_sec).toBe(5400);

    // Existing has no stages, incoming has stages -> keeps incoming stages
    const merged2 = mergeSleepRecordDtos(stageLessLonger, withStages);
    expect(merged2.deep_sleep_sec).toBe(5400);
    expect(merged2.rem_sleep_sec).toBe(5400);

    // Neither has stages -> longer duration wins
    const merged3 = mergeSleepRecordDtos(stageLessShorter, stageLessLonger);
    expect(merged3.total_sleep_sec).toBe(27_000);
  });
});
