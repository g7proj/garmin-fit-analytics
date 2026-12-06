import { describe, expect, it } from "vitest";
import {
  computeDewPointC,
  computeHeatAdjustedMetrics,
  detectRunIntervals,
} from "@/domain/analytics/running-weather-intervals";
import {
  type ParsedLapDto,
  PARSER_ENGINE_VERSION,
  type ParsedWorkoutDto,
  type ParsedWorkoutStreamsDto,
} from "@/domain/ingestion/workout-dto";

function makeRun(laps: ParsedLapDto[], streams: ParsedWorkoutStreamsDto | null = null): ParsedWorkoutDto {
  return {
    source_file_hash: "r".repeat(64),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Track Session",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "track",
    started_at: "2026-07-15T06:30:00.000Z",
    ended_at: "2026-07-15T07:20:00.000Z",
    local_date: "2026-07-15",
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 3000,
    moving_duration_sec: 3000,
    distance_m: 11_000,
    elevation_gain_m: 20,
    elevation_loss_m: 20,
    avg_hr_bpm: 162,
    max_hr_bpm: 186,
    avg_speed_mps: 3.67,
    max_speed_mps: 4.8,
    avg_cadence_spm: 182,
    avg_stride_length_m: 1.21,
    avg_vertical_oscillation_mm: 82,
    avg_ground_contact_time_ms: 225,
    avg_power_watts: 295,
    normalized_power_watts: 310,
    kilocalories: 720,
    training_effect_aerobic: 4.1,
    training_effect_anaerobic: 2.8,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1200, z3: 400, z4: 700, z5: 400 },
    route_polyline: null,
    laps,
    strength_sets: [],
    streams,
  };
}

function makeLap(
  idx: number,
  intensity: ParsedLapDto["intensity_type"],
  distance_m: number,
  duration_sec: number,
  avg_hr_bpm = 168,
): ParsedLapDto {
  return {
    lap_index: idx,
    started_at: "2026-07-15T06:30:00.000Z",
    distance_m,
    duration_sec,
    avg_speed_mps: duration_sec > 0 ? distance_m / duration_sec : 0,
    avg_hr_bpm,
    max_hr_bpm: avg_hr_bpm + 8,
    avg_cadence_spm: 184,
    avg_power_watts: 310,
    elevation_gain_m: 2,
    intensity_type: intensity,
  };
}

describe("running-weather-intervals", () => {
  it("normalizes running pace and EF across cool, moderate, high, and extreme heat", () => {
    expect(computeDewPointC(20, 50)).toBeCloseTo(9.3, 0);
    expect(
      computeHeatAdjustedMetrics({
        avgSpeed_mps: 3.5,
        avgHr_bpm: 150,
        temp_c: null,
        humidity_pct: 60,
      }),
    ).toBeNull();
    expect(
      computeHeatAdjustedMetrics({
        avgSpeed_mps: 0.2,
        avgHr_bpm: 120,
        temp_c: 28,
        humidity_pct: 70,
      }),
    ).toBeNull();

    const cool = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.5,
      avgHr_bpm: 150,
      temp_c: 10,
      humidity_pct: 55,
    });
    expect(cool?.heatBand).toBe("optimal");
    expect(cool?.slowdownPct).toBe(0);
    expect(cool?.heatAdjustedEf).toBe(cool?.rawEf);

    const mild = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.5,
      avgHr_bpm: 155,
      temp_c: 18,
      humidity_pct: 55,
    });
    expect(mild?.heatBand).toBe("mild");
    expect(mild?.slowdownPct).toBeGreaterThan(0);

    const moderate = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.5,
      avgHr_bpm: 158,
      temp_c: 22,
      humidity_pct: 60,
    });
    expect(moderate?.heatBand).toBe("moderate");

    const highHeat = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.5,
      avgHr_bpm: 162,
      temp_c: 26,
      humidity_pct: 60,
    });
    expect(highHeat?.heatBand).toBe("high");
    expect(highHeat?.slowdownPct).toBeGreaterThan(3);
    expect(highHeat?.heatAdjustedEf).toBeGreaterThan(highHeat?.rawEf ?? 0);

    const extremeHeat = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.3,
      avgHr_bpm: null,
      temp_c: 36,
      humidity_pct: 80,
    });
    expect(extremeHeat?.heatBand).toBe("extreme");
    expect(extremeHeat?.slowdownPct).toBe(12);
    expect(extremeHeat?.heatAdjustedEf).toBeNull();

    const noHumidityFallback = computeHeatAdjustedMetrics({
      avgSpeed_mps: 3.5,
      avgHr_bpm: 155,
      temp_c: 27,
      humidity_pct: null,
    });
    expect(noHumidityFallback?.humidity_pct).toBeNull();
    expect(noHumidityFallback?.dewPoint_c).toBe(21);
  });

  it("detects Kiprun structured intervals from laps and computes fade and HRR60", () => {
    // 10m warmup (600s), then 4 x 1000m (240s, 242s, 246s, 250s) with 90s rest, 5m cooldown
    const laps: ParsedLapDto[] = [
      makeLap(0, "warmup", 1800, 600, 138),
      makeLap(1, "active", 1000, 240, 170),
      makeLap(2, "recovery", 200, 90, 145),
      makeLap(3, "active", 1000, 242, 174),
      makeLap(4, "recovery", 200, 90, 148),
      makeLap(5, "active", 1000, 246, 177),
      makeLap(6, "recovery", 200, 90, 150),
      makeLap(7, "active", 1000, 250, 180),
      makeLap(8, "cooldown", 900, 300, 142),
    ];

    // Build sparse stream points matching cumulative lap end offsets + 60s recovery
    const offsetSec: number[] = [];
    const hrBpm: number[] = [];
    const repEndOffsets = [840, 1172, 1508];
    for (let t = 0; t <= 2200; t += 10) {
      offsetSec.push(t);
      const isAtRepEnd = repEndOffsets.some((endT) => Math.abs(t - endT) <= 5);
      const isPost60 = repEndOffsets.some((endT) => Math.abs(t - (endT + 60)) <= 5);
      hrBpm.push(isAtRepEnd ? 178 : isPost60 ? 150 : 162);
    }

    const analysis = detectRunIntervals(makeRun(laps), {
      sample_count: offsetSec.length,
      offset_sec: offsetSec,
      hr_bpm: hrBpm,
      speed_mps: null,
      cadence_spm: null,
      power_watts: null,
      altitude_m: null,
    });

    expect(analysis).not.toBeNull();
    expect(analysis?.source).toBe("structured_laps");
    expect(analysis?.repCount).toBe(4);
    expect(analysis?.summaryLabel).toBe("4 × 1000m");
    expect(analysis?.paceFadePct).toBeGreaterThan(2);
    expect(analysis?.avgHrr60Bpm).toBe(28);
    expect(analysis?.reps[0]?.recoveryDurationSec).toBe(90);
    expect(analysis?.reps[3]?.recoveryDurationSec).toBeNull();
  });

  it("detects unlabeled fast/slow lap repeats and stream velocity intervals while rejecting steady runs", () => {
    // Unlabeled alternating active laps
    const unlabeledLaps = [
      makeLap(0, "active", 800, 190, 170),
      makeLap(1, "active", 400, 150, 145),
      makeLap(2, "active", 800, 192, 174),
      makeLap(3, "active", 400, 150, 148),
      makeLap(4, "active", 800, 194, 177),
    ];
    const unlabeled = detectRunIntervals(makeRun(unlabeledLaps));
    expect(unlabeled?.source).toBe("structured_laps");
    expect(unlabeled?.summaryLabel).toBe("3 × 800m");

    // Stream-based velocity auto-detection (no structured laps)
    const offset_sec: number[] = [];
    const speed_mps: number[] = [];
    const hr_bpm: number[] = [];
    // 0..120s warmup (2.7 m/s) + 3 cycles of [120s fast 4.4 m/s + 90s easy 2.5 m/s]
    for (let t = 0; t <= 750; t += 2) {
      offset_sec.push(t);
      if (t < 120) {
        speed_mps.push(2.7);
        hr_bpm.push(140);
      } else {
        const cyclePos = (t - 120) % 210;
        const isFast = cyclePos < 120;
        speed_mps.push(isFast ? 4.4 : 2.5);
        hr_bpm.push(isFast ? 176 : cyclePos >= 175 ? 148 : 165);
      }
    }
    const fromStream = detectRunIntervals(makeRun([]), {
      sample_count: offset_sec.length,
      offset_sec,
      hr_bpm,
      speed_mps,
      cadence_spm: null,
      power_watts: null,
      altitude_m: null,
    });
    expect(fromStream).not.toBeNull();
    expect(fromStream?.source).toBe("stream_velocity");
    expect(fromStream?.repCount).toBe(3);
    expect(fromStream?.avgHrr60Bpm).toBeGreaterThan(15);

    // Steady Z2 run (both laps and stream) must return null (no false positives)
    const steadyLaps = Array.from({ length: 8 }, (_, idx) =>
      makeLap(idx, "active", 1000, 320 + (idx % 2), 146),
    );
    const steadyOffsets = Array.from({ length: 200 }, (_, i) => i * 5);
    const steadySpeeds = Array.from({ length: 200 }, () => 3.12);
    expect(
      detectRunIntervals(makeRun(steadyLaps), {
        sample_count: 200,
        offset_sec: steadyOffsets,
        hr_bpm: Array.from({ length: 200 }, () => 146),
        speed_mps: steadySpeeds,
        cadence_spm: null,
        power_watts: null,
        altitude_m: null,
      }),
    ).toBeNull();

    // Short / empty workout returns null
    expect(detectRunIntervals(makeRun([]), null)).toBeNull();

    // Progression run with only 1 fast finish lap returns null (no false positive)
    expect(
      detectRunIntervals(
        makeRun([
          makeLap(0, "active", 1000, 320, 145),
          makeLap(1, "active", 1000, 318, 148),
          makeLap(2, "active", 1000, 240, 175),
        ]),
      ),
    ).toBeNull();

    // Ladder / non-uniform distances (400m + 800m + 1200m) -> pyramid/ladder label, paceFadePct null
    const ladderLaps: ParsedLapDto[] = [
      { ...makeLap(0, "active", 400, 95, 168), avg_speed_mps: null },
      makeLap(1, "recovery", 200, 60, 145),
      makeLap(2, "active", 800, 195, 174),
      makeLap(3, "recovery", 200, 60, 148),
      makeLap(4, "active", 1200, 300, 178),
    ];
    const ladder = detectRunIntervals(makeRun(ladderLaps));
    expect(ladder?.isUniformStructure).toBe(false);
    expect(ladder?.paceFadePct).toBeNull();
    expect(ladder?.summaryLabel).toBe("400m / 800m / 1200m");

    // Structured laps with consecutive Auto-Lap splits sharing wkt_step_index must merge into single reps
    const autoLapMerged = detectRunIntervals(
      makeRun([
        { ...makeLap(0, "warmup", 1200, 400, 138), wkt_step_index: 0 },
        { ...makeLap(1, "active", 1000, 240, 168), wkt_step_index: 1 },
        { ...makeLap(2, "active", 1000, 244, 174), wkt_step_index: 1 },
        { ...makeLap(3, "recovery", 300, 120, 146), wkt_step_index: 2 },
        { ...makeLap(4, "active", 1000, 242, 171), wkt_step_index: 3 },
        { ...makeLap(5, "active", 1000, 246, 177), wkt_step_index: 3 },
        { ...makeLap(6, "cooldown", 900, 300, 142), wkt_step_index: 4 },
      ]),
    );
    expect(autoLapMerged?.source).toBe("structured_laps");
    expect(autoLapMerged?.repCount).toBe(2);
    expect(autoLapMerged?.summaryLabel).toBe("2 × 2000m");
    expect(autoLapMerged?.reps[0]?.duration_sec).toBe(484);

    // Stream with a brief <10s gap (mergedWork lines), a 15s gap (qualified merge),
    // a short spurious spike, fast finish at stream end, and null hr_bpm
    const noisyOffsets: number[] = [];
    const noisySpeeds: number[] = [];
    for (let t = 0; t <= 500; t += 1) {
      noisyOffsets.push(t);
      if (t >= 10 && t <= 18) {
        noisySpeeds.push(4.5); // 8s spike < 30s -> ignored
      } else if (t >= 60 && t <= 120) {
        noisySpeeds.push(4.4); // Rep 1a (60s)
      } else if (t > 120 && t <= 124) {
        noisySpeeds.push(0.2); // 4s dip -> ~6s smoothed gap -> merged in mergedWork (<10s)
      } else if (t > 124 && t <= 190) {
        noisySpeeds.push(4.4); // Rep 1b
      } else if (t > 190 && t <= 202) {
        noisySpeeds.push(1.8); // 12s dip -> ~16s smoothed gap -> merged in qualified (<20s)
      } else if (t > 202 && t <= 270) {
        noisySpeeds.push(4.4); // Rep 1c
      } else if (t >= 370) {
        noisySpeeds.push(4.4); // Rep 2 open at end of stream
      } else {
        noisySpeeds.push(2.4);
      }
    }
    const noisyStreamResult = detectRunIntervals(makeRun([]), {
      sample_count: noisyOffsets.length,
      offset_sec: noisyOffsets,
      hr_bpm: null,
      speed_mps: noisySpeeds,
      cadence_spm: null,
      power_watts: null,
      altitude_m: null,
    });
    expect(noisyStreamResult?.source).toBe("stream_velocity");
    expect(noisyStreamResult?.repCount).toBe(2);
    expect(noisyStreamResult?.avgWorkHrBpm).toBeNull();

    // Structured laps with consecutive rest + recovery laps and out-of-range HR stream
    const doubleRestLaps: ParsedLapDto[] = [
      makeLap(0, "warmup", 1000, 320, 135),
      makeLap(1, "active", 1000, 240, 172),
      makeLap(2, "rest", 50, 30, 150),
      makeLap(3, "recovery", 150, 60, 142),
      makeLap(4, "active", 1000, 242, 175),
      makeLap(5, "cooldown", 800, 260, 140),
    ];
    const doubleRestRes = detectRunIntervals(makeRun(doubleRestLaps), {
      sample_count: 2,
      offset_sec: [560, 620],
      hr_bpm: [999, 140], // 999 rejected -> endHr missing -> avgHrr60Bpm null
      speed_mps: null,
      cadence_spm: null,
      power_watts: null,
      altitude_m: null,
    });
    expect(doubleRestRes?.repCount).toBe(2);
    expect(doubleRestRes?.reps[0]?.recoveryDurationSec).toBe(90);
    expect(doubleRestRes?.avgHrr60Bpm).toBeNull();

    // Short 400m reps (medianDist < 800m -> 50m step rounding -> "3 × 400m")
    const shortReps: ParsedLapDto[] = [
      makeLap(0, "warmup", 1000, 320, 135),
      makeLap(1, "active", 405, 88, 172),
      makeLap(2, "rest", 100, 45, 145),
      makeLap(3, "active", 398, 90, 174),
      makeLap(4, "rest", 100, 45, 148),
      makeLap(5, "active", 402, 89, 176),
    ];
    const shortRes = detectRunIntervals(makeRun(shortReps));
    expect(shortRes?.summaryLabel).toBe("3 × 400m");

    // Stream with only 1 qualifying fast segment + 1 short <150m surge returns null
    const singleSurgeOffsets = Array.from({ length: 240 }, (_, i) => i * 2);
    const singleSurgeSpeeds = singleSurgeOffsets.map((t) =>
      t >= 100 && t <= 160 ? 4.4 : t >= 260 && t <= 292 ? 3.8 : 2.4,
    );
    expect(
      detectRunIntervals(makeRun([]), {
        sample_count: singleSurgeOffsets.length,
        offset_sec: singleSurgeOffsets,
        hr_bpm: null,
        speed_mps: singleSurgeSpeeds,
        cadence_spm: null,
        power_watts: null,
        altitude_m: null,
      }),
    ).toBeNull();
  });

  it("prioritizes Garmin/Kiprun structured_workout for mixed blocks, pyramids, and pace/HR target compliance", () => {
    // Mixed Kiprun session: 1x10' tempo + 3x1000m + 4x200m with pace targets
    const mixedWorkout: ParsedWorkoutDto = {
      ...makeRun([]),
      structured_workout: {
        workout_name: "Kiprun Pacer - Mix Soglia & VMA",
        source: "garmin_typed_splits",
        steps: [
          {
            step_index: 0,
            intensity_type: "warmup",
            duration_sec: 900,
            distance_m: 2600,
            avg_hr_bpm: 138,
          },
          {
            step_index: 1,
            step_name: "10' Soglia",
            intensity_type: "active",
            duration_sec: 600,
            distance_m: 2308,
            avg_speed_mps: 3.846, // 260 s/km (4:20) -> inside 255..265
            avg_hr_bpm: 168,
            max_hr_bpm: 175,
            target_type: "pace",
            target_pace_low_sec_per_km: 255,
            target_pace_high_sec_per_km: 265,
            planned_duration_sec: 600,
          },
          {
            step_index: 2,
            intensity_type: "recovery",
            duration_sec: 120,
            distance_m: 250,
            avg_hr_bpm: 145,
          },
          {
            step_index: 3,
            intensity_type: "active",
            duration_sec: 230,
            distance_m: 1000, // 230 s/km < 235 -> too_fast
            avg_hr_bpm: 176,
            target_type: "pace",
            target_pace_low_sec_per_km: 235,
            target_pace_high_sec_per_km: 245,
            planned_distance_m: 1000,
          },
          {
            step_index: 4,
            intensity_type: "recovery",
            duration_sec: 90,
            distance_m: 180,
          },
          {
            step_index: 5,
            intensity_type: "active",
            duration_sec: 240,
            distance_m: 1000, // 240 s/km -> in_target
            avg_hr_bpm: 178,
            target_type: "pace",
            target_pace_low_sec_per_km: 235,
            target_pace_high_sec_per_km: 245,
            planned_distance_m: 1000,
          },
          {
            step_index: 6,
            intensity_type: "recovery",
            duration_sec: 90,
            distance_m: 180,
          },
          {
            step_index: 7,
            intensity_type: "active",
            duration_sec: 255,
            distance_m: 1000, // 255 s/km > 245 -> too_slow
            avg_hr_bpm: 180,
            target_type: "pace",
            target_pace_low_sec_per_km: 235,
            target_pace_high_sec_per_km: 245,
            planned_distance_m: 1000,
          },
          {
            step_index: 8,
            intensity_type: "recovery",
            duration_sec: 90,
            distance_m: 180,
          },
          {
            step_index: 9,
            intensity_type: "active",
            duration_sec: 39,
            distance_m: 200,
            planned_distance_m: 200,
          },
          {
            step_index: 10,
            intensity_type: "rest",
            duration_sec: 45,
            distance_m: 60,
          },
          {
            step_index: 11,
            intensity_type: "active",
            duration_sec: 40,
            distance_m: 200,
            planned_distance_m: 200,
          },
          {
            step_index: 12,
            intensity_type: "cooldown",
            duration_sec: 600,
            distance_m: 1600,
          },
        ],
      },
    };

    const mixedAnalysis = detectRunIntervals(mixedWorkout);
    expect(mixedAnalysis).not.toBeNull();
    expect(mixedAnalysis?.source).toBe("workout_steps");
    expect(mixedAnalysis?.workoutName).toBe("Kiprun Pacer - Mix Soglia & VMA");
    expect(mixedAnalysis?.isUniformStructure).toBe(false);
    expect(mixedAnalysis?.summaryLabel).toBe("1×10' + 3×1000m + 2×200m");
    expect(mixedAnalysis?.paceFadePct).toBeNull();
    expect(mixedAnalysis?.targetEvaluatedCount).toBe(4);
    expect(mixedAnalysis?.targetCompliancePct).toBe(50);
    expect(mixedAnalysis?.reps[0]?.targetCompliance).toBe("in_target");
    expect(mixedAnalysis?.reps[1]?.targetCompliance).toBe("too_fast");
    expect(mixedAnalysis?.reps[3]?.targetCompliance).toBe("too_slow");

    // HR target compliance + pure pyramid 400 / 800 / 1200 / 800 / 400 / 200 (>5 singletons truncation)
    const hrPyramid: ParsedWorkoutDto = {
      ...makeRun([]),
      structured_workout: {
        workout_name: "Piramide HR",
        source: "garmin_step_details",
        steps: [
          {
            step_index: 0,
            intensity_type: "active",
            duration_sec: 90,
            distance_m: 400,
            avg_hr_bpm: 165, // in [160, 172]
            target_type: "heart_rate",
            target_hr_low_bpm: 160,
            target_hr_high_bpm: 172,
            planned_distance_m: 400,
          },
          { step_index: 1, intensity_type: "rest", duration_sec: 60, distance_m: 100 },
          {
            step_index: 2,
            intensity_type: "active",
            duration_sec: 185,
            distance_m: 800,
            avg_hr_bpm: 178, // > 172 -> too_fast (over HR zone)
            target_type: "heart_rate",
            target_hr_low_bpm: 160,
            target_hr_high_bpm: 172,
            planned_distance_m: 800,
          },
          { step_index: 3, intensity_type: "rest", duration_sec: 60, distance_m: 100 },
          {
            step_index: 4,
            intensity_type: "active",
            duration_sec: 290,
            distance_m: 1200,
            avg_hr_bpm: 152, // < 160 -> too_slow (under HR zone)
            target_type: "heart_rate",
            target_hr_low_bpm: 160,
            target_hr_high_bpm: 172,
            planned_distance_m: 1200,
          },
          { step_index: 5, intensity_type: "rest", duration_sec: 60, distance_m: 100 },
          { step_index: 6, intensity_type: "active", duration_sec: 190, distance_m: 800, planned_distance_m: 800 },
          { step_index: 7, intensity_type: "rest", duration_sec: 60, distance_m: 100 },
          { step_index: 8, intensity_type: "active", duration_sec: 90, distance_m: 400, planned_distance_m: 400 },
          { step_index: 9, intensity_type: "rest", duration_sec: 60, distance_m: 100 },
          { step_index: 10, intensity_type: "active", duration_sec: 42, distance_m: 200, planned_distance_m: 200 },
        ],
      },
    };
    const pyrRes = detectRunIntervals(hrPyramid);
    expect(pyrRes?.isUniformStructure).toBe(false);
    expect(pyrRes?.summaryLabel).toBe("400m / 800m / 1200m / 800m / 400m / … (6)");
    expect(pyrRes?.targetCompliancePct).toBe(33);
    expect(pyrRes?.reps[0]?.targetCompliance).toBe("in_target");
    expect(pyrRes?.reps[1]?.targetCompliance).toBe("too_fast");
    expect(pyrRes?.reps[2]?.targetCompliance).toBe("too_slow");

    // 5+ mixed groups truncation (+ …), time-based uniform reps, short <50m sprint fallback, and stream HRR on workout_steps
    const timeUniform: ParsedWorkoutDto = {
      ...makeRun([]),
      structured_workout: {
        workout_name: null,
        source: "fit_workout_steps",
        steps: [
          { step_index: 0, intensity_type: "active", duration_sec: 120, distance_m: 380 },
          { step_index: 1, intensity_type: "rest", duration_sec: 60, distance_m: 50 },
          { step_index: 2, intensity_type: "active", duration_sec: 122, distance_m: 620 },
        ],
      },
    };
    const timeUniformRes = detectRunIntervals(timeUniform, {
      sample_count: 2,
      offset_sec: [120, 180],
      hr_bpm: [175, 145],
      speed_mps: null,
      cadence_spm: null,
      power_watts: null,
      altitude_m: null,
    });
    expect(timeUniformRes?.isUniformStructure).toBe(true);
    expect(timeUniformRes?.summaryLabel).toBe("2 × 2:01");
    expect(timeUniformRes?.avgHrr60Bpm).toBe(30);
    expect(timeUniformRes?.avgWorkHrBpm).toBeNull();

    // Multi-block >4 groups and <50m distance fallback token
    const fiveBlocks: ParsedWorkoutDto = {
      ...makeRun([]),
      structured_workout: {
        workout_name: "5 Blocks",
        source: "garmin_typed_splits",
        steps: [
          { step_index: 0, intensity_type: "active", duration_sec: 240, distance_m: 1000 },
          { step_index: 1, intensity_type: "active", duration_sec: 240, distance_m: 1000 },
          { step_index: 2, intensity_type: "active", duration_sec: 120, distance_m: 500 },
          { step_index: 3, intensity_type: "active", duration_sec: 60, distance_m: 250 },
          { step_index: 4, intensity_type: "active", duration_sec: 40, distance_m: 150 },
          { step_index: 5, intensity_type: "active", duration_sec: 22, distance_m: 100 },
        ],
      },
    };
    const fiveBlocksRes = detectRunIntervals(fiveBlocks);
    expect(fiveBlocksRes?.isUniformStructure).toBe(false);
    expect(fiveBlocksRes?.summaryLabel).toContain(" + …");

    // Structured workout with only 1 continuous active block (e.g. steady Z2 run) returns null
    const singleSteadyBlock: ParsedWorkoutDto = {
      ...makeRun([]),
      structured_workout: {
        workout_name: "Steady Z2",
        source: "fit_workout_steps",
        steps: [
          { step_index: 0, intensity_type: "warmup", duration_sec: 600, distance_m: 1600 },
          { step_index: 1, intensity_type: "active", duration_sec: 2400, distance_m: 8000 },
          { step_index: 2, intensity_type: "rest", duration_sec: 30, distance_m: 40 },
          { step_index: 3, intensity_type: "cooldown", duration_sec: 300, distance_m: 800 },
        ],
      },
    };
    expect(detectRunIntervals(singleSteadyBlock)).toBeNull();
  });
});
