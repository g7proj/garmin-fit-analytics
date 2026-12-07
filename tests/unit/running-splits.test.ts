import { describe, expect, it } from "vitest";
import {
  buildMergedGarminLaps,
  buildOneKmSplitsFromStream,
  buildStructuredSessionRows,
  computeLapTimingOffsets,
  paceToSpeedKmh,
} from "@/domain/analytics/running-splits";
import { detectRunIntervals } from "@/domain/analytics/running-weather-intervals";
import {
  type ParsedLapDto,
  PARSER_ENGINE_VERSION,
  type ParsedWorkoutDto,
  type ParsedWorkoutStreamsDto,
} from "@/domain/ingestion/workout-dto";

function makeWorkout(overrides: Partial<ParsedWorkoutDto> = {}): ParsedWorkoutDto {
  return {
    source_file_hash: "s".repeat(64),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Kiprun Workout",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: "2026-12-05T07:00:00.000Z",
    ended_at: "2026-12-05T07:40:00.000Z",
    local_date: "2026-12-05",
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 2400,
    moving_duration_sec: 2400,
    distance_m: 9000,
    elevation_gain_m: 30,
    elevation_loss_m: 30,
    avg_hr_bpm: 160,
    max_hr_bpm: 180,
    avg_speed_mps: 3.75,
    max_speed_mps: 4.5,
    avg_cadence_spm: 180,
    avg_stride_length_m: 1.25,
    avg_vertical_oscillation_mm: 82,
    avg_ground_contact_time_ms: 225,
    avg_power_watts: 280,
    normalized_power_watts: 290,
    kilocalories: 580,
    training_effect_aerobic: 3.8,
    training_effect_anaerobic: 2.2,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 900, z3: 400, z4: 600, z5: 200 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
    ...overrides,
  };
}

function makeLap(
  lap_index: number,
  intensity_type: ParsedLapDto["intensity_type"],
  distance_m: number,
  duration_sec: number,
): ParsedLapDto {
  return {
    lap_index,
    started_at: "2026-12-05T07:00:00.000Z",
    distance_m,
    duration_sec,
    avg_speed_mps: duration_sec > 0 ? distance_m / duration_sec : null,
    avg_hr_bpm: 165,
    max_hr_bpm: 178,
    avg_cadence_spm: 182,
    avg_power_watts: 295,
    elevation_gain_m: 4,
    intensity_type,
  };
}

describe("running-splits", () => {
  it("converts paces to horizontal km/h speeds safely", () => {
    expect(paceToSpeedKmh(240)).toBe(15);
    expect(paceToSpeedKmh(300)).toBe(12);
    expect(paceToSpeedKmh(null)).toBeNull();
    expect(paceToSpeedKmh(0)).toBeNull();
  });

  it("slices 1Hz streams into exact 1 km splits with GAP, speed, trailing partial split, and strategy", () => {
    expect(buildOneKmSplitsFromStream(null)).toBeNull();
    expect(
      buildOneKmSplitsFromStream({
        sample_count: 3,
        offset_sec: [0, 5, 10],
        hr_bpm: null,
        speed_mps: [3.5, 3.5, 3.5],
        cadence_spm: null,
        power_watts: null,
        altitude_m: null,
      }),
    ).toBeNull();

    // Build 2.4 km progressive uphill/flat stream: Km1 @ 3.5 m/s (286s), Km2 @ 4.0 m/s (250s), + 0.4 km @ 4.0 m/s
    const offset_sec: number[] = [];
    const speed_mps: number[] = [];
    const hr_bpm: number[] = [];
    const cadence_spm: number[] = [];
    const altitude_m: number[] = [];

    let cumDist = 0;
    let t = 0;
    // Km 1: uphill, 3.5 m/s
    for (let i = 0; i <= 286; i += 1) {
      offset_sec.push(t);
      speed_mps.push(3.5);
      hr_bpm.push(148);
      cadence_spm.push(176);
      altitude_m.push(100 + i * 0.08);
      if (i > 0) cumDist += 3.5;
      t += 1;
    }
    // Duplicate timestamp edge case (dt=0 skipped cleanly)
    offset_sec.push(t - 1);
    speed_mps.push(3.5);
    hr_bpm.push(148);
    cadence_spm.push(176);
    altitude_m.push(122.8);

    // Km 2 + 400m faster descending: 4.0 m/s
    for (let i = 1; i <= 350; i += 1) {
      offset_sec.push(t);
      speed_mps.push(4.0);
      hr_bpm.push(168);
      cadence_spm.push(186);
      altitude_m.push(122.8 - i * 0.02);
      cumDist += 4.0;
      t += 1;
    }
    expect(cumDist).toBeGreaterThan(2350);

    const stream: ParsedWorkoutStreamsDto = {
      sample_count: offset_sec.length,
      offset_sec,
      hr_bpm,
      speed_mps,
      cadence_spm,
      power_watts: null,
      altitude_m,
    };

    const res = buildOneKmSplitsFromStream(stream);
    expect(res).not.toBeNull();
    expect(res?.splits).toHaveLength(3);
    expect(res?.splits[0]?.distanceKm).toBe(1);
    expect(res?.splits[0]?.paceSecPerKm).toBe(286);
    expect(res?.splits[0]?.speedKmh).toBe(12.6);
    expect(res?.splits[0]?.gapSecPerKm).toBeLessThan(286);
    expect(res?.splits[1]?.isBestSplit).toBe(true);
    expect(res?.splits[1]?.paceSecPerKm).toBe(250);
    expect(res?.splits[1]?.speedKmh).toBe(14.4);
    expect(res?.splits[2]?.distanceKm).toBeCloseTo(0.4, 1);
    expect(res?.splitStrategy).toBe("negative_split");
    expect(res?.splitDiffSecPerKm).toBeLessThan(-20);
    expect(res?.paceConsistencyPct).toBeGreaterThan(80);
    expect(res?.fastestPaceSecPerKm).toBe(250);

    // Positive split & even split coverage + missing alt/hr/cadence + <100m tail ignored
    const buildEvenOrPositive = (spd1: number, spd2: number): ParsedWorkoutStreamsDto => {
      const offs: number[] = [];
      const spds: number[] = [];
      let sec = 0;
      for (let i = 0; i <= 250; i += 1) {
        offs.push(sec++);
        spds.push(spd1);
      }
      for (let i = 0; i < 280; i += 1) {
        offs.push(sec++);
        spds.push(spd2);
      }
      return {
        sample_count: offs.length,
        offset_sec: offs,
        hr_bpm: null,
        speed_mps: spds,
        cadence_spm: null,
        power_watts: null,
        altitude_m: null,
      };
    };

    expect(buildOneKmSplitsFromStream(buildEvenOrPositive(4.0, 4.0))?.splitStrategy).toBe(
      "even_split",
    );
    expect(buildOneKmSplitsFromStream(buildEvenOrPositive(4.2, 3.6))?.splitStrategy).toBe(
      "positive_split",
    );
  });

  it("builds full-session rows with both pace & km/h targets, single-block workouts, and lap offsets", () => {
    const workoutWithTargets = makeWorkout({
      structured_workout: {
        workout_name: "Kiprun 2x1000m",
        source: "garmin_typed_splits",
        steps: [
          { step_index: 0, intensity_type: "warmup", duration_sec: 600, distance_m: 1800, avg_hr_bpm: 138 },
          {
            step_index: 1,
            step_name: "1000m Z4",
            intensity_type: "active",
            duration_sec: 245,
            distance_m: 1000,
            avg_speed_mps: 4.082,
            avg_hr_bpm: 170,
            target_type: "pace",
            target_pace_low_sec_per_km: 240, // 4:00 /km -> 15.0 km/h
            target_pace_high_sec_per_km: 250, // 4:10 /km -> 14.4 km/h
          },
          { step_index: 2, intensity_type: "recovery", duration_sec: 90, distance_m: 180, avg_hr_bpm: 145 },
          {
            step_index: 3,
            step_name: "1000m Z4",
            intensity_type: "active",
            duration_sec: 232,
            distance_m: 1000,
            avg_hr_bpm: 174,
            target_type: "pace",
            target_pace_low_sec_per_km: 240,
            target_pace_high_sec_per_km: 250,
          },
          { step_index: 4, intensity_type: "cooldown", duration_sec: 300, distance_m: 850, avg_hr_bpm: 140 },
        ],
      },
    });

    const intervalAnalysis = detectRunIntervals(workoutWithTargets);
    const rows = buildStructuredSessionRows(workoutWithTargets, intervalAnalysis);
    expect(rows).toHaveLength(5);
    expect(rows[0]?.intensityType).toBe("warmup");
    expect(rows[0]?.isWorkRep).toBe(false);
    expect(rows[0]?.startOffsetSec).toBe(0);
    expect(rows[0]?.endOffsetSec).toBe(600);

    expect(rows[1]?.repNumber).toBe(1);
    expect(rows[1]?.isWorkRep).toBe(true);
    expect(rows[1]?.startOffsetSec).toBe(600);
    expect(rows[1]?.endOffsetSec).toBe(845);
    expect(rows[1]?.speedKmh).toBe(14.7);
    expect(rows[1]?.targetSpeedLowKmh).toBe(14.4);
    expect(rows[1]?.targetSpeedHighKmh).toBe(15.0);
    expect(rows[1]?.targetCompliance).toBe("in_target");
    expect(rows[1]?.recoveryDurationSec).toBe(90);

    expect(rows[3]?.repNumber).toBe(2);
    expect(rows[3]?.targetCompliance).toBe("too_fast");

    // Unstructured lap-detected intervals fallback
    const lapIntervalsWorkout = makeWorkout({
      laps: [
        makeLap(0, "warmup", 1200, 400),
        makeLap(1, "active", 1000, 240),
        makeLap(2, "recovery", 200, 90),
        makeLap(3, "active", 1000, 245),
      ],
    });
    const lapAnalysis = detectRunIntervals(lapIntervalsWorkout);
    const lapRows = buildStructuredSessionRows(lapIntervalsWorkout, lapAnalysis);
    expect(lapRows).toHaveLength(2);
    expect(lapRows[0]?.startOffsetSec).toBe(400);
    expect(lapRows[0]?.endOffsetSec).toBe(640);
    expect(lapRows[0]?.speedKmh).toBe(15);

    const offsets = computeLapTimingOffsets(lapIntervalsWorkout.laps);
    expect(offsets).toEqual([
      { startOffsetSec: 0, endOffsetSec: 400 },
      { startOffsetSec: 400, endOffsetSec: 640 },
      { startOffsetSec: 640, endOffsetSec: 730 },
      { startOffsetSec: 730, endOffsetSec: 975 },
    ]);

    // Empty steady run -> []
    expect(buildStructuredSessionRows(makeWorkout(), null)).toEqual([]);

    // Merged Garmin laps keep Auto-Lap 1km segments intact per wkt_step_index and attach targets
    expect(buildMergedGarminLaps(makeWorkout()).laps).toEqual([]);
    const splitAutoLapWorkout = makeWorkout({
      structured_workout: {
        workout_name: "Kiprun 2km Block",
        source: "fit_workout_steps",
        steps: [
          {
            step_index: 0,
            wkt_step_index: 0,
            intensity_type: "warmup",
            duration_sec: 400,
            distance_m: 1200,
          },
          {
            step_index: 1,
            wkt_step_index: 1,
            step_name: "2000m @ Tempo",
            intensity_type: "active",
            duration_sec: 484,
            distance_m: 2000,
            target_type: "pace",
            target_pace_low_sec_per_km: 235,
            target_pace_high_sec_per_km: 250,
          },
          {
            step_index: 2,
            wkt_step_index: 2,
            intensity_type: "cooldown",
            duration_sec: 300,
            distance_m: 800,
          },
        ],
      },
      laps: [
        { ...makeLap(0, "warmup", 1200, 400), wkt_step_index: 0 },
        { ...makeLap(1, "active", 1000, 240), wkt_step_index: 1, avg_hr_bpm: 170, max_hr_bpm: 176 },
        { ...makeLap(2, "active", 1000, 244), wkt_step_index: 1, avg_hr_bpm: 174, max_hr_bpm: 180 },
        { ...makeLap(3, "cooldown", 800, 300), wkt_step_index: 2, avg_hr_bpm: 142 },
      ],
    });
    const mergedLaps = buildMergedGarminLaps(splitAutoLapWorkout);
    expect(mergedLaps.laps).toHaveLength(3);
    expect(mergedLaps.laps[1]?.mergedLapCount).toBe(2);
    expect(mergedLaps.laps[1]?.distanceKm).toBe(2);
    expect(mergedLaps.laps[1]?.durationSec).toBe(484);
    expect(mergedLaps.laps[1]?.paceSecPerKm).toBe(242);
    expect(mergedLaps.laps[1]?.maxHrBpm).toBe(180);
    expect(mergedLaps.laps[1]?.isBestLap).toBe(true);
    expect(mergedLaps.laps[1]?.targetPaceLowSecPerKm).toBe(235);
    expect(mergedLaps.laps[1]?.targetCompliance).toBe("in_target");
    expect(mergedLaps.splitStrategy).toBe("negative_split");
  });

  it("handles null sensor fields, positional program steps fallback, positive split, and single-lap strategy", () => {
    const workoutWithNulls = makeWorkout({
      structured_workout: {
        source: "garmin_step_details",
        workout_name: "Positional Fallback Run",
        steps: [
          {
            step_index: 0,
            intensity_type: "warmup",
            duration_sec: 250,
            distance_m: 1000,
            target_type: "heart_rate",
            target_hr_low_bpm: 130,
            target_hr_high_bpm: 150,
          },
          {
            step_index: 1,
            intensity_type: "active",
            duration_sec: 245,
            distance_m: 1000,
            target_type: "pace",
            target_pace_low_sec_per_km: 240,
            target_pace_high_sec_per_km: 255,
          },
          {
            step_index: 2,
            intensity_type: "cooldown",
            duration_sec: 300,
            distance_m: 1000,
            target_type: "open",
          },
        ],
      },
      laps: [
        {
          ...makeLap(0, "other", 1000, 250),
          avg_hr_bpm: null,
          max_hr_bpm: null,
          avg_cadence_spm: null,
          elevation_gain_m: null,
        },
        {
          ...makeLap(1, "active", 500, 120),
          wkt_step_index: 1,
          avg_hr_bpm: null,
          max_hr_bpm: null,
          avg_cadence_spm: null,
          elevation_gain_m: null,
        },
        {
          ...makeLap(2, "active", 500, 125),
          wkt_step_index: 1,
          avg_hr_bpm: 170,
          max_hr_bpm: 176,
          avg_cadence_spm: 184,
          elevation_gain_m: 5,
        },
        {
          ...makeLap(3, "cooldown", 1000, 300),
          avg_hr_bpm: 145,
          max_hr_bpm: 155,
          avg_cadence_spm: 168,
          elevation_gain_m: 2,
        },
      ],
    });

    const merged = buildMergedGarminLaps(workoutWithNulls);
    expect(merged.laps).toHaveLength(3);
    expect(merged.laps[0]?.avgHrBpm).toBeNull();
    expect(merged.laps[0]?.cadenceSpm).toBeNull();
    expect(merged.laps[0]?.elevationGainM).toBeNull();
    expect(merged.laps[0]?.targetHrLowBpm).toBe(130);
    expect(merged.laps[1]?.avgHrBpm).toBe(170);
    expect(merged.laps[1]?.maxHrBpm).toBe(176);
    expect(merged.laps[1]?.cadenceSpm).toBe(184);
    expect(merged.laps[1]?.elevationGainM).toBe(5);
    expect(merged.splitStrategy).toBe("positive_split");

    const singleLapMerged = buildMergedGarminLaps(
      makeWorkout({
        structured_workout: null,
        laps: [makeLap(0, "active", 1000, 280)],
      }),
    );
    expect(singleLapMerged.splitStrategy).toBeNull();
  });
});
