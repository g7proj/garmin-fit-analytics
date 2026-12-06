import { describe, expect, it } from "vitest";
import {
  buildLiftingPrBoard,
  buildRunningPrBoard,
} from "@/domain/analytics/personal-records";
import { createEmptyDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import {
  type ParsedLapDto,
  type ParsedStrengthSetDto,
  PARSER_ENGINE_VERSION,
  type ParsedWorkoutDto,
} from "@/domain/ingestion/workout-dto";

function makeWorkout(overrides: Partial<ParsedWorkoutDto>): ParsedWorkoutDto {
  return {
    source_file_hash: `${overrides.local_date ?? "2026-12-01"}-${overrides.title ?? "w"}`.padEnd(64, "0"),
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
    elevation_gain_m: 20,
    elevation_loss_m: 20,
    avg_hr_bpm: 152,
    max_hr_bpm: 174,
    avg_speed_mps: 3.7,
    max_speed_mps: 4.5,
    avg_cadence_spm: 178,
    avg_stride_length_m: 1.24,
    avg_vertical_oscillation_mm: 84,
    avg_ground_contact_time_ms: 230,
    avg_power_watts: 265,
    normalized_power_watts: 270,
    kilocalories: 610,
    training_effect_aerobic: 3.6,
    training_effect_anaerobic: 1.2,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 200, z2: 1800, z3: 400, z4: 300, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
    ...overrides,
  };
}

function makeLap(idx: number, distance_m: number, duration_sec: number): ParsedLapDto {
  return {
    lap_index: idx,
    started_at: "2026-12-01T07:00:00.000Z",
    distance_m,
    duration_sec,
    avg_speed_mps: duration_sec > 0 ? distance_m / duration_sec : null,
    avg_hr_bpm: 162,
    max_hr_bpm: 174,
    avg_cadence_spm: 180,
    avg_power_watts: 280,
    elevation_gain_m: 3,
    intensity_type: "active",
  };
}

function makeSet(
  order: number,
  slug: string,
  reps: number,
  weight_kg: number,
  set_type: ParsedStrengthSetDto["set_type"] = "working",
  estimated_1rm_kg: number | null = null,
): ParsedStrengthSetDto {
  return {
    set_order: order,
    set_type,
    exercise_slug: slug,
    garmin_category_id: 0,
    garmin_subcategory_id: 0,
    garmin_exercise_name_raw: slug,
    repetitions: reps,
    weight_kg,
    is_bodyweight_plus_load: false,
    active_duration_sec: 25,
    rest_duration_sec: 120,
    estimated_1rm_kg,
  };
}

describe("personal-records", () => {
  it("computes running distance PRs (1K/5K/10K/HM), Best EF, Longest Run, and 30d badges", () => {
    expect(buildRunningPrBoard([])).toEqual({
      referenceDate: null,
      distances: [],
      bestEf: null,
      longestRun: null,
      recentPrCount30d: 0,
    });

    const walkingIgnored = makeWorkout({
      local_date: "2026-11-01",
      sport_category: "running",
      garmin_sport_raw: "walking",
      distance_m: 12_000,
      moving_duration_sec: 7200,
      avg_speed_mps: 1.5,
    });

    const gpsGlitchIgnored = makeWorkout({
      local_date: "2026-11-05",
      title: "GPS glitch",
      distance_m: 5000,
      moving_duration_sec: 400, // 12.5 m/s > 7.5 cap
      avg_speed_mps: 12.5,
      laps: [makeLap(0, 1000, 80)], // 12.5 m/s lap glitch also skipped
    });

    const oldRun = makeWorkout({
      local_date: "2026-10-01",
      title: "Oct 10K",
      distance_m: 10_050,
      moving_duration_sec: 3000, // 5:00/km
      avg_speed_mps: 3.35,
      avg_hr_bpm: 158,
      laps: [
        makeLap(0, 1000, 320),
        makeLap(1, 1000, 265), // Fast 1K window = 265s
        makeLap(2, 1000, 0), // 0s lap breaks sliding window safely
      ],
    });

    const fastNov10K = makeWorkout({
      local_date: "2026-11-25",
      title: "Nov Tempo",
      distance_m: 10_100,
      moving_duration_sec: 2700, // 4:27/km -> beats 10K + 5K + EF
      avg_speed_mps: 3.74,
      avg_hr_bpm: 155,
      laps: [
        makeLap(0, 1000, 290),
        makeLap(1, 5000, 1250), // 5K sliding window = 1250s (250s/km) & 1K pace
      ],
    });

    const hmLongRun = makeWorkout({
      local_date: "2026-12-05",
      title: "HM Progression",
      distance_m: 21_400,
      moving_duration_sec: 6150,
      avg_speed_mps: 3.48,
      avg_hr_bpm: 150,
    });

    const shortSprint = makeWorkout({
      local_date: "2026-12-06",
      title: "Short 800m",
      distance_m: 800,
      moving_duration_sec: 190, // < 1200s (ignored for EF) and < 1000m (ignored for longestRun)
      avg_speed_mps: 4.21,
      avg_hr_bpm: 170,
    });

    const board = buildRunningPrBoard([
      walkingIgnored,
      gpsGlitchIgnored,
      shortSprint,
      hmLongRun,
      oldRun,
      fastNov10K,
    ]);

    expect(board.referenceDate).toBe("2026-12-06");

    const pr1k = board.distances.find((d) => d.key === "1K");
    const pr5k = board.distances.find((d) => d.key === "5K");
    const pr10k = board.distances.find((d) => d.key === "10K");
    const prHm = board.distances.find((d) => d.key === "HM");

    expect(pr1k?.bestTimeSec).toBe(250);
    expect(pr1k?.isRecentPr30d).toBe(true);
    expect(pr1k?.improvementSec).toBe(-15);
    expect(pr1k?.progression).toHaveLength(2);

    expect(pr5k?.bestTimeSec).toBe(1250);
    expect(pr5k?.isRecentPr30d).toBe(true);

    expect(pr10k?.bestTimeSec).toBe(2673);
    expect(pr10k?.previousBestTimeSec).toBe(2985);
    expect(pr10k?.isRecentPr30d).toBe(true);

    expect(prHm?.bestPaceSecPerKm).toBe(287);
    expect(prHm?.isRecentPr30d).toBe(true);

    expect(board.bestEf?.value).toBe(1.448);
    expect(board.bestEf?.improvementDelta).toBeGreaterThan(0);
    expect(board.longestRun?.value).toBe(21.4);
    expect(board.longestRun?.improvementDelta).toBe(11.3);
    expect(board.recentPrCount30d).toBe(6);

    // Reference date far in future clears 30d flags
    const staleBoard = buildRunningPrBoard([oldRun], "2027-02-01");
    expect(staleBoard.recentPrCount30d).toBe(0);
  });

  it("computes lifting e1RM, Max Load, 3RM, 5RM, DOTS, and e1RM progression while skipping warmups", () => {
    expect(buildLiftingPrBoard([])).toEqual({
      referenceDate: null,
      exercises: [],
      recentPrCount30d: 0,
      topDotsExercise: null,
    });

    const bio = createEmptyDailyBiometricDto("2026-12-05");
    bio.body_mass_kg = 82;
    bio.lean_body_mass_kg = 63;

    const octSquat = makeWorkout({
      local_date: "2026-10-10",
      sport_category: "strength",
      title: "Strength A",
      strength_sets: [
        makeSet(1, "barbell_back_squat", 8, 60, "warmup", 76),
        makeSet(2, "barbell_back_squat", 5, 100, "working", null), // fallback e1RM ~116.7
        makeSet(3, "barbell_back_squat", 0, 100, "working", null), // 0 reps ignored
      ],
    });

    const novSquatPlateau = makeWorkout({
      local_date: "2026-11-28",
      sport_category: "strength",
      title: "Strength B",
      strength_sets: [
        makeSet(1, "barbell_back_squat", 5, 110, "working", 128.3),
        makeSet(2, "barbell_back_squat", 3, 120, "working", 132.0),
        makeSet(3, "snatch", 1, 75, "working", 75),
        makeSet(4, "snatch", 2, 70, "working", 74.7),
      ],
    });

    const decDeload = makeWorkout({
      local_date: "2026-12-05",
      sport_category: "strength",
      title: "Strength C",
      strength_sets: [
        makeSet(1, "barbell_back_squat", 3, 105, "working", 115.5), // < peak e1RM -> isNewPr false
        makeSet(2, "snatch", 1, 80, "working", 80), // new snatch PR
      ],
    });

    const board = buildLiftingPrBoard([decDeload, octSquat, novSquatPlateau], {
      dailyBiometrics: [bio],
      profileBodyMassKg: 82,
      profileSex: "male",
    });

    expect(board.referenceDate).toBe("2026-12-05");
    expect(board.exercises).toHaveLength(2);

    const squat = board.exercises.find((e) => e.exerciseSlug === "barbell_back_squat");
    const snatch = board.exercises.find((e) => e.exerciseSlug === "snatch");

    expect(squat?.totalSessions).toBe(3);
    expect(squat?.bestE1rm_kg).toBe(132);
    expect(squat?.bestE1rmDate).toBe("2026-11-28");
    expect(squat?.bestE1rmSetLabel).toBe("120kg × 3");
    expect(squat?.maxLoad?.weight_kg).toBe(120);
    expect(squat?.best3Rm?.weight_kg).toBe(120);
    expect(squat?.best5Rm?.weight_kg).toBe(110);
    expect(squat?.e1rmGainKg).toBeCloseTo(15.3, 1);
    expect(squat?.progression.map((p) => p.isNewPr)).toEqual([true, true, false]);
    expect(squat?.ratioBodyWeight).toBeGreaterThan(1.5);
    expect(squat?.ratioLeanMass).toBeGreaterThan(2.0);
    expect(squat?.dotsScore).toBeGreaterThan(80);
    expect(squat?.hasRecentPr30d).toBe(true);

    expect(snatch?.bestE1rm_kg).toBe(80);
    expect(snatch?.best3Rm).toBeNull();
    expect(snatch?.best5Rm).toBeNull();
    expect(board.topDotsExercise?.exerciseSlug).toBe("barbell_back_squat");
    expect(board.recentPrCount30d).toBe(2);

    // Warmup-only exercise + sorting ties + null DOTS (missing body weight)
    const noBwBoard = buildLiftingPrBoard([
      makeWorkout({
        local_date: "2026-12-01",
        sport_category: "strength",
        strength_sets: [
          makeSet(1, "warmup_only", 10, 40, "warmup", 50),
          makeSet(2, "plank_bar", 5, 100, "working", null),
        ],
      }),
    ]);
    expect(noBwBoard.exercises).toHaveLength(1);
    expect(noBwBoard.topDotsExercise).toBeNull();
  });
});
