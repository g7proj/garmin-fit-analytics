import { describe, expect, it } from "vitest";
import {
  buildAerobicDriftSummary,
  buildRunningBenchmarks,
  buildWeeklyRunningSummary,
  isRunningWorkout,
} from "@/domain/analytics/running-insights";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeRunWithLaps(
  date: string,
  distanceM: number,
  durationSec: number,
  hrFirst: number,
  hrSecond: number,
): ParsedWorkoutDto {
  return {
    source_file_hash: `${date}-${distanceM}`.padEnd(64, "0"),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Run",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: `${date}T08:00:00.000Z`,
    ended_at: `${date}T09:00:00.000Z`,
    timezone_iana: "UTC",
    local_date: date,
    elapsed_duration_sec: durationSec,
    moving_duration_sec: durationSec,
    distance_m: distanceM,
    elevation_gain_m: 15,
    elevation_loss_m: 15,
    avg_hr_bpm: Math.round((hrFirst + hrSecond) / 2),
    max_hr_bpm: hrSecond + 8,
    avg_speed_mps: distanceM / durationSec,
    max_speed_mps: (distanceM / durationSec) * 1.15,
    avg_cadence_spm: 170,
    avg_stride_length_m: 1.1,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: 450,
    training_effect_aerobic: null,
    training_effect_anaerobic: null,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1700, z3: 300, z4: 200, z5: 0 },
    route_polyline: null,
    laps: [
      {
        lap_index: 0,
        started_at: `${date}T08:00:00.000Z`,
        duration_sec: Math.floor(durationSec / 2),
        distance_m: distanceM / 2,
        avg_hr_bpm: hrFirst,
        max_hr_bpm: hrFirst + 4,
        avg_speed_mps: distanceM / durationSec,
        avg_cadence_spm: 170,
        avg_power_watts: null,
        elevation_gain_m: 8,
        intensity_type: "active",
      },
      {
        lap_index: 1,
        started_at: `${date}T08:30:00.000Z`,
        duration_sec: Math.ceil(durationSec / 2),
        distance_m: distanceM / 2,
        avg_hr_bpm: hrSecond,
        max_hr_bpm: hrSecond + 6,
        avg_speed_mps: distanceM / durationSec,
        avg_cadence_spm: 170,
        avg_power_watts: null,
        elevation_gain_m: 7,
        intensity_type: "active",
      },
    ],
    strength_sets: [],
    streams: null,
  };
}

describe("Running Insights (Weekly Volume, 80/20 Mix, Aerobic Drift, Benchmarks)", () => {
  it("aggregates weekly running volume and polarized 80/20 zone mix", () => {
    const runs = [
      makeRunWithLaps("2026-11-16", 6000, 2200, 138, 142),
      makeRunWithLaps("2026-11-18", 10500, 3600, 140, 148),
      makeRunWithLaps("2026-11-23", 8000, 2800, 136, 139),
    ];

    const weekly = buildWeeklyRunningSummary(runs, 8);
    expect(weekly.totalRuns).toBe(3);
    expect(weekly.totalDistanceKm).toBe(24.5);
    expect(weekly.weeks).toHaveLength(2);
    expect(weekly.weeks[0]?.weekStart).toBe("2026-11-16");
    expect(weekly.weeks[0]?.distanceKm).toBe(16.5);
    expect(weekly.polarizedMix).not.toBeNull();
    expect(weekly.polarizedMix?.lowPct).toBe(80);
  });

  it("computes cardiac drift and running benchmarks accurately", () => {
    const sundayHalfCadenceRun = {
      ...makeRunWithLaps("2026-11-22", 5200, 1900, 140, 143), // Sunday + half cadence
      avg_cadence_spm: 85,
    };
    const runs = [
      sundayHalfCadenceRun,
      makeRunWithLaps("2026-11-15", 10200, 3500, 140, 154),
      makeRunWithLaps("2026-11-16", 12000, 3900, 138, 150),
    ];

    const drift = buildAerobicDriftSummary(runs);
    expect(drift.sampleCount).toBe(3);
    expect(drift.avgDriftPct).toBeGreaterThan(5);
    expect(drift.isWellCoupled).toBe(false);

    const benchmarks = buildRunningBenchmarks(runs);
    expect(benchmarks.totalRuns).toBe(3);
    expect(benchmarks.longestRunKm).toBe(12);
    expect(benchmarks.fastest5kPaceSecPerKm).not.toBeNull();
    expect(benchmarks.fastest10kPaceSecPerKm).not.toBeNull();
    expect(benchmarks.avgCadenceSpm).toBe(170);
  });

  it("handles empty inputs gracefully", () => {
    const weekly = buildWeeklyRunningSummary([]);
    expect(weekly.totalRuns).toBe(0);
    expect(weekly.polarizedMix).toBeNull();

    const drift = buildAerobicDriftSummary([]);
    expect(drift.sampleCount).toBe(0);
    expect(drift.avgDriftPct).toBeNull();

    const benchmarks = buildRunningBenchmarks([]);
    expect(benchmarks.totalRuns).toBe(0);
    expect(benchmarks.longestRunKm).toBeNull();

    // Rejects walking/hiking or slow stroll tracks from running analytics
    expect(
      isRunningWorkout({
        ...makeRunWithLaps("2026-11-10", 4000, 2800, 105, 108),
        garmin_sport_raw: "walking",
      }),
    ).toBe(false);
    expect(
      isRunningWorkout({
        ...makeRunWithLaps("2026-11-10", 4000, 3200, 105, 108), // 1.25 m/s stroll
        avg_speed_mps: 1.25,
      }),
    ).toBe(false);
    expect(
      isRunningWorkout({
        ...makeRunWithLaps("2026-11-10", 4000, 1800, 140, 145),
        title: "Camminata veloce",
      }),
    ).toBe(false);
  });
});
