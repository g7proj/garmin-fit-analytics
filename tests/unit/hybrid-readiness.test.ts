import { describe, expect, it } from "vitest";
import {
  buildHybridAnalyticsSnapshot,
  buildLiftProgressionCurves,
  computeHybridSessionStrain,
  computeSystemicReadinessScore,
  computeTrainingMonotony,
  evaluateOverloadRisk,
} from "@/domain/analytics/hybrid-readiness";
import {
  createEmptyDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeWorkout(
  date: string,
  overrides: Partial<ParsedWorkoutDto> = {},
): ParsedWorkoutDto {
  return {
    source_file_hash: `${date}`.padEnd(64, "0"),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Session",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: `${date}T08:00:00.000Z`,
    ended_at: `${date}T08:45:00.000Z`,
    local_date: date,
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 2700,
    moving_duration_sec: 2700,
    distance_m: 9000,
    elevation_gain_m: 40,
    elevation_loss_m: 40,
    avg_hr_bpm: 155,
    max_hr_bpm: 175,
    avg_speed_mps: 3.33,
    max_speed_mps: 4.1,
    avg_cadence_spm: 174,
    avg_stride_length_m: 1.2,
    avg_vertical_oscillation_mm: 80,
    avg_ground_contact_time_ms: 240,
    avg_power_watts: 280,
    normalized_power_watts: 285,
    kilocalories: 600,
    training_effect_aerobic: 3.2,
    training_effect_anaerobic: 0.8,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 200, z2: 800, z3: 1000, z4: 600, z5: 100 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
    ...overrides,
  };
}

function makeSleep(date: string, score: number | null, totalSec: number): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T22:30:00.000Z`,
    sleep_end_at: `${date}T23:30:00.000Z`,
    timezone_iana: "Europe/Rome",
    total_sleep_sec: totalSec,
    deep_sleep_sec: 5400,
    light_sleep_sec: 14_400,
    rem_sleep_sec: 5400,
    awake_sec: 900,
    nap_total_sec: 0,
    sleep_score: score,
    sleep_quality_qualifier: score !== null && score >= 85 ? "GOOD" : null,
    avg_overnight_hr_bpm: 48,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: 70,
    avg_respiration_brpm: 14,
    avg_spo2_pct: 97,
    restless_moments_count: 2,
    hypnogram_stages: [],
    source_payload_hash: "a".repeat(64),
  };
}

describe("Hybrid Session Strain & Foster Monotony", () => {
  it("combines cardiovascular TRIMP and neuromuscular strength load into a 0-200 Hybrid Strain", () => {
    const run = computeHybridSessionStrain(
      { moving_duration_sec: 3600, avg_hr_bpm: 160, total_volume_load_kg: 0, total_sets: 0 },
      4000,
    );
    expect(run.enduranceTrimp).toBeGreaterThan(80);
    expect(run.strengthStrain).toBe(0);
    expect(run.hybridStrain).toBe(run.enduranceTrimp);

    const lifting = computeHybridSessionStrain(
      { moving_duration_sec: 3600, avg_hr_bpm: 112, total_volume_load_kg: 4000, total_sets: 15 },
      4000,
    );
    expect(lifting.strengthStrain).toBe(65);
    expect(lifting.hybridStrain).toBeGreaterThan(lifting.enduranceTrimp);

    const bodyweightRpe = computeHybridSessionStrain(
      { moving_duration_sec: 2400, avg_hr_bpm: null, total_volume_load_kg: 0, total_sets: 6 },
      null,
      {},
      7.5,
    );
    expect(bodyweightRpe.enduranceTrimp).toBe(0);
    expect(bodyweightRpe.strengthStrain).toBeGreaterThan(0);
  });

  it("computes Foster Training Monotony and handles zero-SD / empty edge cases", () => {
    expect(computeTrainingMonotony([]).monotony).toBeNull();
    expect(computeTrainingMonotony([0, 0, 0, 0, 0, 0, 0]).monotony).toBeNull();
    expect(computeTrainingMonotony([50, 50, 50, 50, 50, 50, 50]).monotony).toBeNull();

    const varied = computeTrainingMonotony([80, 40, 110, 0, 95, 130, 0]);
    expect(varied.weeklyLoad).toBe(455);
    expect(varied.monotony).toBeGreaterThan(1);
    expect(varied.strain).toBeGreaterThan(455);
  });
});

describe("Lift e1RM Progression Curves", () => {
  it("groups sets chronologically per exercise_slug and computes best & delta e1RM", () => {
    const w1 = makeWorkout("2026-11-10", {
      sport_category: "olympic_lifting",
      strength_sets: [
        {
          set_order: 1,
          set_type: "warmup",
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 3,
          weight_kg: 50,
          is_bodyweight_plus_load: false,
          active_duration_sec: 12,
          rest_duration_sec: 60,
          estimated_1rm_kg: 55,
        },
        {
          set_order: 2,
          set_type: "working",
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 2,
          weight_kg: 80,
          is_bodyweight_plus_load: false,
          active_duration_sec: 12,
          rest_duration_sec: 120,
          estimated_1rm_kg: 85.33,
        },
        {
          set_order: 3,
          set_type: "working",
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 1,
          weight_kg: 87.5,
          is_bodyweight_plus_load: false,
          active_duration_sec: 10,
          rest_duration_sec: null,
          estimated_1rm_kg: 87.5,
        },
      ],
    });

    const w2 = makeWorkout("2026-11-24", {
      sport_category: "olympic_lifting",
      strength_sets: [
        {
          set_order: 1,
          set_type: "working",
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 2,
          weight_kg: 86,
          is_bodyweight_plus_load: false,
          active_duration_sec: 12,
          rest_duration_sec: null,
          estimated_1rm_kg: 91.73,
        },
      ],
    });

    const curves = buildLiftProgressionCurves([w2, w1]);
    expect(curves).toHaveLength(1);
    expect(curves[0]?.exercise_slug).toBe("snatch");
    expect(curves[0]?.best_e1rm_kg).toBe(91.73);
    expect(curves[0]?.delta_e1rm_kg).toBe(4.23);
    expect(curves[0]?.points).toHaveLength(2);
  });
});

describe("Systemic Readiness Score, Overload Alerts & Snapshot Orchestrator", () => {
  it("computes Readiness Score across peak, moderate, recover, and insufficient_data bands", () => {
    expect(
      computeSystemicReadinessScore({
        hrvToday_ms: null,
        hrvHistory60d_ms: [],
        sleepScore: null,
        totalSleepSec: null,
        restingHrToday_bpm: null,
        restingHrHistory30d_bpm: [],
        acwr: null,
      }).band,
    ).toBe("insufficient_data");

    const peak = computeSystemicReadinessScore({
      hrvToday_ms: 82,
      hrvHistory60d_ms: [68, 70, 72, 69, 71],
      sleepScore: 92,
      totalSleepSec: 29_000,
      restingHrToday_bpm: 44,
      restingHrHistory30d_bpm: [47, 48, 46, 47],
      acwr: 1.05,
    });
    expect(peak.band).toBe("peak");
    expect(peak.score).toBeGreaterThanOrEqual(85);

    const recover = computeSystemicReadinessScore({
      hrvToday_ms: 48,
      hrvHistory60d_ms: [70, 72, 69, 71, 68],
      sleepScore: null,
      totalSleepSec: 16_000,
      targetSleepSec: 28_800,
      restingHrToday_bpm: 56,
      restingHrHistory30d_bpm: [46, 47, 46, 48],
      acwr: 1.62,
    });
    expect(recover.band).toBe("recover");
    expect(recover.score).toBeLessThan(50);

    const cautionLoad = computeSystemicReadinessScore({
      hrvToday_ms: 68,
      hrvHistory60d_ms: [68],
      sleepScore: 76,
      totalSleepSec: null,
      restingHrToday_bpm: 47,
      restingHrHistory30d_bpm: [47],
      acwr: 1.4,
    });
    expect(cautionLoad.components.loadBalanceComponent).toBe(65);

    const underLoad = computeSystemicReadinessScore({
      hrvToday_ms: null,
      hrvHistory60d_ms: [],
      sleepScore: null,
      totalSleepSec: null,
      restingHrToday_bpm: 47,
      restingHrHistory30d_bpm: [47],
      acwr: 0.65,
    });
    expect(underLoad.components.loadBalanceComponent).toBe(75);
    expect(underLoad.band).toBe("ready");
  });

  it("evaluates overload risk alerts accurately across all thresholds", () => {
    expect(
      evaluateOverloadRisk(
        { acuteLoad: 50, chronicLoad: 50, acwr: null, status: "insufficient_history" },
        null,
        null,
      ).level,
    ).toBe("cold_start");

    expect(
      evaluateOverloadRisk(
        { acuteLoad: 160, chronicLoad: 100, acwr: 1.6, status: "overload_risk" },
        "BALANCED",
        75,
      ).level,
    ).toBe("high_risk");

    expect(
      evaluateOverloadRisk(
        { acuteLoad: 135, chronicLoad: 100, acwr: 1.35, status: "caution" },
        "LOW",
        60,
      ).level,
    ).toBe("high_risk");

    expect(
      evaluateOverloadRisk(
        { acuteLoad: 110, chronicLoad: 100, acwr: 1.1, status: "optimal" },
        "UNBALANCED",
        68,
      ).level,
    ).toBe("caution");

    expect(
      evaluateOverloadRisk(
        { acuteLoad: 105, chronicLoad: 100, acwr: 1.05, status: "optimal" },
        "BALANCED",
        84,
      ).level,
    ).toBe("optimal");
  });

  it("builds a complete 28-day hybrid analytics snapshot deterministically", () => {
    const workouts: ParsedWorkoutDto[] = [];
    const sleepRecords: ParsedSleepRecordDto[] = [];
    const dailyBiometrics = [];

    for (let day = 1; day <= 28; day++) {
      const dateStr = `2026-11-${String(day).padStart(2, "0")}`;
      workouts.push(
        makeWorkout(dateStr, {
          total_volume_load_kg: day % 2 === 0 ? 3200 : 0,
          total_sets: day % 2 === 0 ? 12 : 0,
        }),
      );
      sleepRecords.push(makeSleep(dateStr, 84, 27_600));
      dailyBiometrics.push({
        ...createEmptyDailyBiometricDto(dateStr),
        resting_hr_bpm: 46,
        hrv_overnight_avg_ms: 70,
        hrv_status: "BALANCED" as const,
      });
    }

    const snapshot = buildHybridAnalyticsSnapshot(workouts, sleepRecords, dailyBiometrics, {
      restingHrFallback_bpm: 46,
      maxHr_bpm: 192,
      biologicalSex: "male",
      targetSleepSec: 28_800,
    });

    expect(snapshot.acwrHybrid.acwr).not.toBeNull();
    expect(snapshot.acwrHybrid.status).toBe("optimal");
    expect(snapshot.overloadAlert.level).toBe("optimal");
    expect(snapshot.readiness.score).toBeGreaterThan(75);
    expect(snapshot.latestWorkoutStrain).not.toBeNull();

    const emptySnapshot = buildHybridAnalyticsSnapshot([], [], []);
    expect(emptySnapshot.readiness.band).toBe("insufficient_data");
    expect(emptySnapshot.overloadAlert.level).toBe("cold_start");
    expect(emptySnapshot.latestWorkoutStrain).toBeNull();
  });
});
