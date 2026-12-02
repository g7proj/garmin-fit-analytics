import { describe, expect, it } from "vitest";
import {
  compareTwoRuns,
  computeGapEfficiencyFactor,
  computeGradeAdjustedPaceSecPerKm,
  predictRaceTimes,
} from "@/domain/analytics/running-advanced";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeRun(
  date: string,
  overrides: Partial<ParsedWorkoutDto> & { readonly trimp_banister?: number | null } = {},
): ParsedWorkoutDto & { readonly trimp_banister?: number | null } {
  return {
    source_file_hash: `${date}a`.padEnd(64, "0").slice(0, 64),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Run",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: `${date}T07:00:00.000Z`,
    ended_at: `${date}T07:50:00.000Z`,
    local_date: date,
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 3000,
    moving_duration_sec: 3000,
    distance_m: 10_000,
    elevation_gain_m: 20,
    elevation_loss_m: 20,
    avg_hr_bpm: 150,
    max_hr_bpm: 170,
    avg_speed_mps: 3.333,
    max_speed_mps: 4.1,
    avg_cadence_spm: 176,
    avg_stride_length_m: 1.12,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: 620,
    training_effect_aerobic: 3.4,
    training_effect_anaerobic: 0.4,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1800, z3: 600, z4: 300, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
    trimp_banister: 78,
    ...overrides,
  };
}

describe("Running Advanced Analytics: GAP, Race Predictions & Head-to-Head", () => {
  it("computes Grade Adjusted Pace (GAP) and GAP Efficiency Factor", () => {
    expect(computeGradeAdjustedPaceSecPerKm(50, 30, 0, 0)).toBeNull();
    // Flat run (10km in 3000s = 300 s/km)
    expect(computeGradeAdjustedPaceSecPerKm(10_000, 3000, 10, 10)).toBe(300);

    // Uphill run (10km in 3300s = 330 s/km, +400m gain, 0 loss => 4% grade) -> GAP faster than raw pace
    const uphillGap = computeGradeAdjustedPaceSecPerKm(10_000, 3300, 400, 0);
    expect(uphillGap).not.toBeNull();
    expect(uphillGap ?? 999).toBeLessThan(330);

    const gapEf = computeGapEfficiencyFactor(10_000, 3300, 400, 0, 155);
    expect(gapEf).not.toBeNull();
    expect(gapEf ?? 0).toBeGreaterThan(1.0);
    expect(computeGapEfficiencyFactor(10_000, 3300, 400, 0, 15)).toBeNull();
  });

  it("predicts race times from 5k, 10k, and VO2max fallback", () => {
    const from5k = predictRaceTimes(
      {
        totalRuns: 5,
        totalDistanceKm: 40,
        longestRunKm: 12,
        fastest5kPaceSecPerKm: 240, // 20:00 5K
        fastest10kPaceSecPerKm: null,
        avgCadenceSpm: 178,
      },
      null,
    );
    expect(from5k?.source).toBe("5k_benchmark");
    expect(from5k?.predictions[0]?.predictedTimeSec).toBe(1200);
    expect(from5k?.predictions[1]?.predictedTimeSec).toBeGreaterThan(2400);

    const from10k = predictRaceTimes(
      {
        totalRuns: 3,
        totalDistanceKm: 30,
        longestRunKm: 10,
        fastest5kPaceSecPerKm: null,
        fastest10kPaceSecPerKm: 270, // 45:00 10K
        avgCadenceSpm: 174,
      },
      null,
    );
    expect(from10k?.source).toBe("10k_benchmark");

    const fromVo2 = predictRaceTimes(
      {
        totalRuns: 1,
        totalDistanceKm: 4,
        longestRunKm: 4,
        fastest5kPaceSecPerKm: null,
        fastest10kPaceSecPerKm: null,
        avgCadenceSpm: null,
      },
      55,
    );
    expect(fromVo2?.source).toBe("vo2max");

    const none = predictRaceTimes(
      {
        totalRuns: 0,
        totalDistanceKm: 0,
        longestRunKm: null,
        fastest5kPaceSecPerKm: null,
        fastest10kPaceSecPerKm: null,
        avgCadenceSpm: null,
      },
      null,
    );
    expect(none).toBeNull();
  });

  it("compares two runs and computes pace, HR, EF, elevation, and TRIMP deltas", () => {
    const runA = makeRun("2026-11-15", {
      avg_speed_mps: 3.333,
      avg_hr_bpm: 155,
      elevation_gain_m: 30,
      trimp_banister: 80,
    });
    const runB = makeRun("2026-11-29", {
      distance_m: 12_000,
      moving_duration_sec: 3360,
      avg_speed_mps: 3.571,
      avg_hr_bpm: 150,
      elevation_gain_m: 50,
      trimp_banister: 92,
    });

    const cmp = compareTwoRuns(runA, runB);
    expect(cmp.distanceDeltaM).toBe(2000);
    expect(cmp.paceDeltaSecPerKm).toBeLessThan(0); // faster
    expect(cmp.hrDeltaBpm).toBe(-5);
    expect(cmp.efDelta).toBeGreaterThan(0);
    expect(cmp.elevationDeltaM).toBe(20);
    expect(cmp.trimpDelta).toBe(12);

    const sparse = compareTwoRuns(
      makeRun("2026-11-10", {
        avg_speed_mps: null,
        distance_m: 10_000,
        moving_duration_sec: 3000,
        avg_hr_bpm: null,
        avg_cadence_spm: null,
        elevation_gain_m: null,
        trimp_banister: null,
      }),
      runB,
    );
    expect(sparse.paceASecPerKm).toBe(300);
    expect(sparse.hrDeltaBpm).toBeNull();
    expect(sparse.trimpDelta).toBeNull();
  });
});
