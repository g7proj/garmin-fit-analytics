import { describe, expect, it } from "vitest";
import {
  buildFrielLthrZones,
  buildHrZoneCalibration,
  buildKarvonenZones,
} from "@/domain/analytics/zone-calibration";
import { createEmptyDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeRun(
  date: string,
  durationSec: number,
  avgHr: number | null,
  maxHr: number | null,
): ParsedWorkoutDto {
  return {
    source_file_hash: `${date}-${durationSec}`.padEnd(64, "0"),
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
    distance_m: 8000,
    elevation_gain_m: 20,
    elevation_loss_m: 20,
    avg_hr_bpm: avgHr,
    max_hr_bpm: maxHr,
    avg_speed_mps: 3.1,
    max_speed_mps: 3.8,
    avg_cadence_spm: 172,
    avg_stride_length_m: 1.1,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: 500,
    training_effect_aerobic: null,
    training_effect_anaerobic: null,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1500, z3: 400, z4: 200, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
  };
}

describe("HR Zone Calibration Engine", () => {
  it("computes Karvonen HRR and Friel LTHR zone boundaries accurately", () => {
    const karvonen = buildKarvonenZones(190, 50);
    expect(karvonen).toHaveLength(5);
    expect(karvonen[0]).toEqual({
      zone: "Z1",
      label: "Recovery",
      minHr_bpm: 120,
      maxHr_bpm: 134,
    });
    expect(karvonen[1]?.minHr_bpm).toBe(135);
    expect(karvonen[4]?.maxHr_bpm).toBe(190);

    const friel = buildFrielLthrZones(170, 190);
    expect(friel).toHaveLength(5);
    expect(friel[1]).toEqual({
      zone: "Z2",
      label: "Aerobic",
      minHr_bpm: 144,
      maxHr_bpm: 151,
    });
    expect(friel[4]?.maxHr_bpm).toBe(190);
  });

  it("derives observed max HR, mean resting HR, and LTHR from running history", () => {
    const runs = [
      makeRun("2026-11-01", 2400, 142, 165),
      makeRun("2026-11-05", 1500, 174, 188),
      makeRun("2026-11-10", 2100, 172, 192),
    ];
    const bios = [
      { ...createEmptyDailyBiometricDto("2026-11-01"), resting_hr_bpm: 52 },
      { ...createEmptyDailyBiometricDto("2026-11-05"), resting_hr_bpm: 48 },
    ];

    const cal = buildHrZoneCalibration(runs, bios);
    expect(cal.observedMaxHr_bpm).toBe(192);
    expect(cal.meanRestingHr_bpm).toBe(50);
    expect(cal.estimatedLthr_bpm).toBe(172);
    expect(cal.effectiveMaxHr_bpm).toBe(192);
    expect(cal.effectiveRestingHr_bpm).toBe(50);
    expect(cal.lthrZones).not.toBeNull();
  });

  it("falls back to safe defaults when no HR or resting HR records exist", () => {
    const cal = buildHrZoneCalibration([], [], {
      max_hr_bpm: 185,
      resting_hr_fallback_bpm: 58,
    });
    expect(cal.observedMaxHr_bpm).toBeNull();
    expect(cal.meanRestingHr_bpm).toBeNull();
    expect(cal.estimatedLthr_bpm).toBeNull();
    expect(cal.effectiveMaxHr_bpm).toBe(185);
    expect(cal.effectiveRestingHr_bpm).toBe(58);
    expect(cal.lthrZones).toBeNull();
  });
});
