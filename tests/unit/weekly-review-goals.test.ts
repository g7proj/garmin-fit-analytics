import { describe, expect, it } from "vitest";
import {
  buildWeeklyReviews,
  evaluateActiveTrainingGoal,
  getIsoMondayDate,
  type TrainingGoalDto,
  TrainingGoalInputSchema,
  TrainingGoalUpdateSchema,
} from "@/domain/analytics/weekly-review-goals";
import { createEmptyDailyBiometricDto, type ParsedSleepRecordDto } from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeWorkout(overrides: Partial<ParsedWorkoutDto> & { trimp_banister?: number | null }): ParsedWorkoutDto & { trimp_banister?: number | null } {
  return {
    source_file_hash: `${overrides.local_date ?? "2026-12-01"}-${overrides.sport_category ?? "running"}`.padEnd(64, "0"),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Session",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "generic",
    started_at: `${overrides.local_date ?? "2026-12-01"}T07:00:00.000Z`,
    ended_at: `${overrides.local_date ?? "2026-12-01"}T07:45:00.000Z`,
    local_date: "2026-12-01",
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 2700,
    moving_duration_sec: 2700,
    distance_m: 10_000,
    elevation_gain_m: 50,
    elevation_loss_m: 50,
    avg_hr_bpm: 150,
    max_hr_bpm: 170,
    avg_speed_mps: 3.7,
    max_speed_mps: 4.2,
    avg_cadence_spm: 176,
    avg_stride_length_m: 1.25,
    avg_vertical_oscillation_mm: 85,
    avg_ground_contact_time_ms: 235,
    avg_power_watts: 260,
    normalized_power_watts: 265,
    kilocalories: 600,
    training_effect_aerobic: 3.5,
    training_effect_anaerobic: 1.0,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1800, z3: 300, z4: 300, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
    ...overrides,
  };
}

function makeSleep(date: string, totalSec: number, score: number | null, hrv: number | null = null): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T00:00:00.000Z`,
    sleep_end_at: `${date}T07:30:00.000Z`,
    timezone_iana: "Europe/Rome",
    total_sleep_sec: totalSec,
    deep_sleep_sec: 4200,
    light_sleep_sec: Math.max(0, totalSec - 8400),
    rem_sleep_sec: 4200,
    awake_sec: 900,
    nap_total_sec: 0,
    sleep_score: score,
    sleep_quality_qualifier: score !== null && score >= 80 ? "GOOD" : "FAIR",
    avg_overnight_hr_bpm: 49,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: hrv,
    avg_respiration_brpm: 14.1,
    avg_spo2_pct: 97,
    restless_moments_count: 3,
    hypnogram_stages: [],
    source_payload_hash: date.padEnd(64, "s"),
  };
}

describe("weekly-review-goals", () => {
  it("computes ISO Monday–Sunday week boundaries accurately across month boundaries", () => {
    expect(getIsoMondayDate("2026-12-06")).toBe("2026-11-30"); // Sunday -> previous Monday
    expect(getIsoMondayDate("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(getIsoMondayDate("2026-12-02")).toBe("2026-11-30"); // Wednesday
    expect(getIsoMondayDate("2027-01-01")).toBe("2026-12-28"); // Friday across year boundary
  });

  it("builds Monday–Sunday weekly reviews with running, lifting, sleep, biometrics, and deltas", () => {
    expect(buildWeeklyReviews([], [], [])).toEqual([]);

    // Previous week: 2026-11-23 .. 2026-11-29
    // Current week: 2026-11-30 .. 2026-12-06
    const workouts = [
      makeWorkout({
        local_date: "2026-11-24",
        distance_m: 10_000,
        trimp_banister: 100,
        hr_zone_seconds: { z1: 400, z2: 1400, z3: 200, z4: 0, z5: 0 },
      }),
      makeWorkout({
        local_date: "2026-12-01",
        distance_m: 12_000,
        avg_speed_mps: 3.8,
        avg_hr_bpm: 152,
        hr_zone_seconds: { z1: 200, z2: 1400, z3: 200, z4: 200, z5: 0 },
      }),
      makeWorkout({
        local_date: "2026-12-03",
        sport_category: "strength",
        garmin_sport_raw: "strength",
        distance_m: 0,
        avg_speed_mps: null,
        avg_hr_bpm: null,
        total_volume_load_kg: 4500,
        total_sets: 15,
        total_reps: 75,
        hr_zone_seconds: { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 },
      }),
    ];

    const sleepRecords = [
      makeSleep("2026-11-24", 25_200, 78, 60),
      makeSleep("2026-12-01", 27_000, 86, null),
      makeSleep("2026-12-02", 27_000, 88, 72), // fallback HRV when bio row lacks HRV
    ];

    const dailyBiometrics = [
      {
        ...createEmptyDailyBiometricDto("2026-11-24"),
        hrv_overnight_avg_ms: 60,
        resting_hr_bpm: 48,
        body_battery_wake: 75,
        body_mass_kg: 80.5,
      },
      {
        ...createEmptyDailyBiometricDto("2026-12-01"),
        hrv_overnight_avg_ms: 68,
        resting_hr_bpm: 46,
        body_battery_wake: 85,
        body_mass_kg: 80.0,
      },
    ];

    const reviews = buildWeeklyReviews(workouts, sleepRecords, dailyBiometrics, {
      maxWeeks: 8,
      referenceDate: "2026-12-06",
    });

    expect(reviews).toHaveLength(2);

    const [current, prev] = reviews;
    expect(current).toBeDefined();
    expect(prev).toBeDefined();
    if (!current || !prev) return;

    expect(current.weekStart).toBe("2026-11-30");
    expect(current.weekEnd).toBe("2026-12-06");
    expect(current.runCount).toBe(1);
    expect(current.runDistanceKm).toBe(12);
    expect(current.avgRunEf).toBe(1.5);
    expect(current.polarizedLowPct).toBe(80);
    expect(current.polarizedModPct).toBe(10);
    expect(current.polarizedHighPct).toBe(10);
    expect(current.liftingCount).toBe(1);
    expect(current.strengthVolumeKg).toBe(4500);
    expect(current.strengthSets).toBe(15);
    expect(current.totalTrimp).toBeGreaterThan(0);
    expect(current.sleepNightsCount).toBe(2);
    expect(current.avgSleepSec).toBe(27_000);
    expect(current.avgSleepScore).toBe(87);
    expect(current.avgHrvMs).toBe(70); // mean of 68 (bio) and 72 (sleep fallback)
    expect(current.avgRhrBpm).toBe(46);
    expect(current.avgBodyBatteryWake).toBe(85);
    expect(current.avgBodyMassKg).toBe(80.0);

    expect(current.vsPrevWeek.runDistanceDeltaPct).toBe(20);
    expect(current.vsPrevWeek.sleepDeltaMin).toBe(30);
    expect(current.vsPrevWeek.hrvDeltaPct).toBe(16.7);
    expect(current.vsPrevWeek.weightDeltaKg).toBe(-0.5);

    expect(prev.weekStart).toBe("2026-11-23");
    expect(prev.vsPrevWeek.runDistanceDeltaPct).toBeNull();
  });

  it("evaluates active training goals across cycle phases, Riegel projection, and Garmin fallback", () => {
    expect(evaluateActiveTrainingGoal([], null, null, "2026-12-06")).toBeNull();

    const kiprun10k: TrainingGoalDto = {
      id: "goal-1",
      title: "Test 10K Kiprun Pacer",
      plan_source: "kiprun",
      goal_type: "time_trial",
      distance_m: 10_000,
      target_time_sec: 2700, // 45:00 -> 4:30/km (270 s/km)
      target_date: "2026-12-16", // 10 days away -> taper
      status: "active",
      notes: "Sub 45 target",
    };

    const completedGoal: TrainingGoalDto = {
      ...kiprun10k,
      id: "goal-done",
      target_date: "2026-12-08",
      status: "completed",
    };

    const benchPredictions = {
      source: "5k_benchmark" as const,
      predictions: [
        { distanceLabel: "5K" as const, distanceKm: 5, predictedTimeSec: 1290, predictedPaceSecPerKm: 258 },
        { distanceLabel: "10K" as const, distanceKm: 10, predictedTimeSec: 2689, predictedPaceSecPerKm: 269 },
      ],
      trainingPaces: {
        easyPaceSecPerKm: 335,
        tempoPaceSecPerKm: 290,
        thresholdPaceSecPerKm: 272,
      },
    };

    const evalTaper = evaluateActiveTrainingGoal(
      [completedGoal, kiprun10k],
      benchPredictions,
      null,
      "2026-12-06",
    );
    expect(evalTaper).not.toBeNull();
    expect(evalTaper?.goal.id).toBe("goal-1");
    expect(evalTaper?.daysRemaining).toBe(10);
    expect(evalTaper?.phase).toBe("taper");
    expect(evalTaper?.taperGuardrailActive).toBe(true);
    expect(evalTaper?.targetPaceSecPerKm).toBe(270);
    expect(evalTaper?.projectionSource).toBe("benchmark_riegel");
    expect(evalTaper?.readinessStatus).toBe("on_track");

    // Garmin fallback & "within_reach" / "stretch" / other phases
    const marathonBase = evaluateActiveTrainingGoal(
      [{ ...kiprun10k, distance_m: 42_195, target_time_sec: 12_000, target_date: "2027-03-10" }],
      null,
      { pred5kSec: 1350, pred10kSec: 2850, predHalfSec: null, predMarathonSec: 13_200 },
      "2026-12-06",
    );
    expect(marathonBase?.phase).toBe("base");
    expect(marathonBase?.projectionSource).toBe("garmin_prediction");
    expect(marathonBase?.readinessStatus).toBe("stretch");
    expect(marathonBase?.taperGuardrailActive).toBe(false);

    const buildWithinReach = evaluateActiveTrainingGoal(
      [{ ...kiprun10k, target_time_sec: 2620, target_date: "2027-01-25" }],
      benchPredictions,
      null,
      "2026-12-06",
    );
    expect(buildWithinReach?.phase).toBe("build");
    expect(buildWithinReach?.readinessStatus).toBe("within_reach");

    const peakUnprojected = evaluateActiveTrainingGoal(
      [{ ...kiprun10k, target_time_sec: null, target_date: "2026-12-30" }],
      null,
      null,
      "2026-12-06",
    );
    expect(peakUnprojected?.phase).toBe("peak");
    expect(peakUnprojected?.readinessStatus).toBe("unprojected");

    const raceDay = evaluateActiveTrainingGoal(
      [{ ...kiprun10k, target_date: "2026-12-06" }],
      null,
      null,
      "2026-12-06",
    );
    expect(raceDay?.phase).toBe("race_day");
    expect(raceDay?.taperGuardrailActive).toBe(true);

    const pastDue = evaluateActiveTrainingGoal(
      [{ ...kiprun10k, target_date: "2026-12-01" }],
      null,
      null,
      "2026-12-06",
    );
    expect(pastDue?.phase).toBe("completed_due");
  });

  it("validates training goal create and patch Zod schemas strictly", () => {
    const valid = TrainingGoalInputSchema.safeParse({
      title: "Semi de Paris",
      plan_source: "kiprun",
      goal_type: "race",
      distance_m: 21_098,
      target_time_sec: 6000,
      target_date: "2027-03-07",
      notes: "Sub 1h40",
    });
    expect(valid.success).toBe(true);

    expect(
      TrainingGoalInputSchema.safeParse({
        title: "Invalid distance",
        distance_m: 100,
        target_date: "2027-03-07",
      }).success,
    ).toBe(false);

    expect(
      TrainingGoalUpdateSchema.safeParse({
        status: "completed",
        unknownField: true,
      }).success,
    ).toBe(false);
  });
});
