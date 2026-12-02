import { describe, expect, it } from "vitest";
import {
  analyzeSingleRunDetail,
  classifyRunSessionType,
  extractRouteGeometry,
} from "@/domain/analytics/workout-detail";
import { buildKarvonenZones } from "@/domain/analytics/zone-calibration";
import { encodeGooglePolyline, type LatLngTuple } from "@/domain/ingestion/polyline";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeDetailedRun(
  overrides: Partial<ParsedWorkoutDto> = {},
): ParsedWorkoutDto {
  return {
    source_file_hash: "a".repeat(64),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Morning Run",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: "2026-11-20T07:00:00.000Z",
    ended_at: "2026-11-20T07:52:00.000Z",
    timezone_iana: "Europe/Rome",
    local_date: "2026-11-20",
    elapsed_duration_sec: 3120,
    moving_duration_sec: 3000,
    distance_m: 9000,
    elevation_gain_m: 45,
    elevation_loss_m: 45,
    avg_hr_bpm: 142,
    max_hr_bpm: 162,
    avg_speed_mps: 3.0,
    max_speed_mps: 3.7,
    avg_cadence_spm: 86,
    avg_stride_length_m: 1.05,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: 580,
    training_effect_aerobic: 3.2,
    training_effect_anaerobic: 0.4,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 2100, z3: 450, z4: 150, z5: 0 },
    route_polyline: null,
    laps: [
      {
        lap_index: 0,
        started_at: "2026-11-20T07:00:00.000Z",
        duration_sec: 1530,
        distance_m: 4500,
        avg_hr_bpm: 139,
        max_hr_bpm: 148,
        avg_speed_mps: 2.94,
        avg_cadence_spm: 85,
        avg_power_watts: null,
        elevation_gain_m: 20,
        intensity_type: "active",
      },
      {
        lap_index: 1,
        started_at: "2026-11-20T07:25:30.000Z",
        duration_sec: 1470,
        distance_m: 4500,
        avg_hr_bpm: 145,
        max_hr_bpm: 162,
        avg_speed_mps: 3.06,
        avg_cadence_spm: 87,
        avg_power_watts: null,
        elevation_gain_m: 25,
        intensity_type: "active",
      },
    ],
    strength_sets: [],
    streams: null,
    ...overrides,
  };
}

describe("Single-Run Detail Analytics & Route Geometry", () => {
  it("classifies run session types across HR zone profiles and distances", () => {
    expect(classifyRunSessionType(makeDetailedRun())).toBe("easy_aerobic");
    expect(
      classifyRunSessionType(
        makeDetailedRun({
          hr_zone_seconds: { z1: 100, z2: 600, z3: 400, z4: 500, z5: 200 },
        }),
      ),
    ).toBe("threshold_intervals");
    expect(
      classifyRunSessionType(
        makeDetailedRun({
          hr_zone_seconds: { z1: 100, z2: 900, z3: 800, z4: 100, z5: 0 },
        }),
      ),
    ).toBe("tempo");
    expect(
      classifyRunSessionType(
        makeDetailedRun({
          distance_m: 16_000,
          moving_duration_sec: 5400,
          hr_zone_seconds: { z1: 600, z2: 4200, z3: 600, z4: 0, z5: 0 },
        }),
      ),
    ).toBe("long_run");
    expect(
      classifyRunSessionType(
        makeDetailedRun({
          distance_m: 4000,
          moving_duration_sec: 1600,
          hr_zone_seconds: { z1: 1100, z2: 500, z3: 0, z4: 0, z5: 0 },
        }),
      ),
    ).toBe("recovery");
    expect(
      classifyRunSessionType(
        makeDetailedRun({
          distance_m: 14_000,
          hr_zone_seconds: { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 },
        }),
      ),
    ).toBe("long_run");
  });

  it("computes EF vs 30d mean, cardiac drift, split strategies, consistency, and zone shares", () => {
    const target = makeDetailedRun();
    const peer1 = makeDetailedRun({
      source_file_hash: "b".repeat(64),
      local_date: "2026-11-10",
      avg_speed_mps: 2.8,
      avg_hr_bpm: 145,
    });
    const peer2 = makeDetailedRun({
      source_file_hash: "c".repeat(64),
      local_date: "2026-11-15",
      avg_speed_mps: 2.9,
      avg_hr_bpm: 144,
    });
    const nonRunPeer = makeDetailedRun({
      source_file_hash: "d".repeat(64),
      sport_category: "strength",
    });
    const zones = buildKarvonenZones(183, 50);

    const detail = analyzeSingleRunDetail(target, [target, peer1, peer2, nonRunPeer], zones);
    expect(detail.efficiencyFactor).not.toBeNull();
    expect(detail.ef30dMean).not.toBeNull();
    expect(detail.efDeltaPct).toBeGreaterThan(0);
    expect(detail.pausedDurationSec).toBe(120);
    expect(detail.cadenceSpm).toBe(172);
    expect(detail.splits).toHaveLength(2);
    expect(detail.splits[1]?.isBestLap).toBe(true);
    expect(detail.splitStrategy).toBe("negative_split");
    expect(detail.paceConsistencyPct).toBeGreaterThan(90);
    expect(detail.zoneBreakdown[1]?.sharePct).toBe(70);

    // Positive split + fallback lap pace (avg_speed_mps: null) + full cadence >= 120 + zero zones
    const posRun = makeDetailedRun({
      avg_cadence_spm: 174,
      hr_zone_seconds: { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 },
      laps: [
        {
          lap_index: 0,
          started_at: "2026-11-20T07:00:00.000Z",
          duration_sec: 1400,
          distance_m: 4500,
          avg_hr_bpm: 140,
          max_hr_bpm: 150,
          avg_speed_mps: null,
          avg_cadence_spm: 174,
          avg_power_watts: null,
          elevation_gain_m: 10,
          intensity_type: "active",
        },
        {
          lap_index: 1,
          started_at: "2026-11-20T07:25:00.000Z",
          duration_sec: 1600,
          distance_m: 4500,
          avg_hr_bpm: 150,
          max_hr_bpm: 160,
          avg_speed_mps: null,
          avg_cadence_spm: null,
          avg_power_watts: null,
          elevation_gain_m: null,
          intensity_type: "active",
        },
      ],
    });
    const posDetail = analyzeSingleRunDetail(posRun, [], zones);
    expect(posDetail.splitStrategy).toBe("positive_split");
    expect(posDetail.ef30dMean).toBeNull();
    expect(posDetail.zoneBreakdown[0]?.sharePct).toBe(0);

    // Even split + short workout (< 1200s) + null cadence
    const evenRun = makeDetailedRun({
      moving_duration_sec: 900,
      avg_cadence_spm: null,
      laps: [
        {
          lap_index: 0,
          started_at: "2026-11-20T07:00:00.000Z",
          duration_sec: 450,
          distance_m: 1500,
          avg_hr_bpm: 140,
          max_hr_bpm: 148,
          avg_speed_mps: 3.33,
          avg_cadence_spm: null,
          avg_power_watts: null,
          elevation_gain_m: 0,
          intensity_type: "active",
        },
        {
          lap_index: 1,
          started_at: "2026-11-20T07:07:30.000Z",
          duration_sec: 451,
          distance_m: 1500,
          avg_hr_bpm: 141,
          max_hr_bpm: 149,
          avg_speed_mps: 3.32,
          avg_cadence_spm: null,
          avg_power_watts: null,
          elevation_gain_m: 0,
          intensity_type: "active",
        },
      ],
    });
    const evenDetail = analyzeSingleRunDetail(evenRun, [], zones);
    expect(evenDetail.splitStrategy).toBe("even_split");
    expect(evenDetail.cardiacDriftPct).toBeNull();
    expect(evenDetail.driftStatus).toBe("too_short");
    expect(evenDetail.cadenceSpm).toBeNull();

    // Non-steady session (jog first half + all-out 5k PR second half -> >15% speed shift)
    const nonSteadyTestRun = makeDetailedRun({
      moving_duration_sec: 2200,
      laps: [
        {
          lap_index: 0,
          started_at: "2026-11-20T07:00:00.000Z",
          duration_sec: 900,
          distance_m: 2000,
          avg_hr_bpm: 130,
          max_hr_bpm: 140,
          avg_speed_mps: 2.22,
          avg_cadence_spm: 164,
          avg_power_watts: null,
          elevation_gain_m: 5,
          intensity_type: "active",
        },
        {
          lap_index: 1,
          started_at: "2026-11-20T07:15:00.000Z",
          duration_sec: 1300,
          distance_m: 5000,
          avg_hr_bpm: 148,
          max_hr_bpm: 175,
          avg_speed_mps: 3.85,
          avg_cadence_spm: 182,
          avg_power_watts: null,
          elevation_gain_m: 5,
          intensity_type: "active",
        },
      ],
    });
    const nonSteadyDetail = analyzeSingleRunDetail(nonSteadyTestRun, [], zones);
    expect(nonSteadyDetail.cardiacDriftPct).toBeNull();
    expect(nonSteadyDetail.driftStatus).toBe("non_steady");

    // Cold-weather optical wrist HR dropout at steady speed (HR drops from 172 to 65 bpm -> < -25% drift)
    const dropoutRun = makeDetailedRun({
      moving_duration_sec: 2000,
      laps: [
        {
          lap_index: 0,
          started_at: "2026-11-20T07:00:00.000Z",
          duration_sec: 1000,
          distance_m: 3800,
          avg_hr_bpm: 172,
          max_hr_bpm: 178,
          avg_speed_mps: 3.8,
          avg_cadence_spm: 180,
          avg_power_watts: null,
          elevation_gain_m: 5,
          intensity_type: "active",
        },
        {
          lap_index: 1,
          started_at: "2026-11-20T07:16:40.000Z",
          duration_sec: 1000,
          distance_m: 3800,
          avg_hr_bpm: 65,
          max_hr_bpm: 90,
          avg_speed_mps: 3.8,
          avg_cadence_spm: 180,
          avg_power_watts: null,
          elevation_gain_m: 5,
          intensity_type: "active",
        },
      ],
    });
    const dropoutDetail = analyzeSingleRunDetail(dropoutRun, [], zones);
    expect(dropoutDetail.cardiacDriftPct).toBeNull();
    expect(dropoutDetail.driftStatus).toBe("sensor_dropout");

    // Zero-distance laps (< 10m) are excluded from splits
    const withZeroLap = makeDetailedRun({
      laps: [
        ...makeDetailedRun().laps,
        {
          lap_index: 2,
          started_at: "2026-11-20T07:50:00.000Z",
          duration_sec: 5,
          distance_m: 0,
          avg_hr_bpm: 130,
          max_hr_bpm: 132,
          avg_speed_mps: 0,
          avg_cadence_spm: null,
          avg_power_watts: null,
          elevation_gain_m: 0,
          intensity_type: "rest",
        },
      ],
    });
    const zeroLapDetail = analyzeSingleRunDetail(withZeroLap, [], zones);
    expect(zeroLapDetail.splits).toHaveLength(2);
  });

  it("extracts kilometer markers and applies optional 200m privacy trimming", () => {
    // ~2.5 km north-bound track (0.01 deg lat ≈ 1.11 km)
    const pts: LatLngTuple[] = [];
    for (let i = 0; i <= 25; i++) {
      pts.push([45.0 + i * 0.001, 9.0]);
    }
    const encoded = encodeGooglePolyline(pts);

    const full = extractRouteGeometry(encoded, 0);
    expect(full).not.toBeNull();
    expect(full?.kmMarkers.length).toBe(2);
    expect(full?.kmMarkers[0]?.km).toBe(1);
    expect(full?.kmMarkers[1]?.km).toBe(2);
    expect(full?.isPrivacyTrimmed).toBe(false);

    const trimmed = extractRouteGeometry(encoded, 200);
    expect(trimmed).not.toBeNull();
    expect(trimmed?.isPrivacyTrimmed).toBe(true);
    expect(trimmed?.coordinates.length ?? 0).toBeLessThan(full?.coordinates.length ?? 0);

    expect(extractRouteGeometry(null)).toBeNull();
  });
});
