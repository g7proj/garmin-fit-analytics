import { describe, expect, it } from "vitest";
import {
  buildBodyCompositionAnalytics,
  computeRelativeRunningPower,
  computeRelativeStrengthMetrics,
  computeWeightRunningCorrelations,
  resolveBodyMassForDate,
  resolveLeanMassForDate,
} from "@/domain/analytics/body-composition-analytics";
import { createEmptyDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeRunWorkout(
  date: string,
  speedMps: number,
  hrBpm: number,
  powerWatts: number | null = 280,
): ParsedWorkoutDto {
  return {
    source_file_hash: `${date}-hash`.padEnd(64, "0"),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Morning Run",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "generic",
    started_at: `${date}T07:00:00.000Z`,
    ended_at: `${date}T07:45:00.000Z`,
    local_date: date,
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 2700,
    moving_duration_sec: 2700,
    distance_m: speedMps * 2700,
    elevation_gain_m: 40,
    elevation_loss_m: 40,
    avg_hr_bpm: hrBpm,
    max_hr_bpm: hrBpm + 18,
    avg_speed_mps: speedMps,
    max_speed_mps: speedMps + 0.5,
    avg_cadence_spm: 176,
    avg_stride_length_m: 1.2,
    avg_vertical_oscillation_mm: 85,
    avg_ground_contact_time_ms: 235,
    avg_power_watts: powerWatts,
    normalized_power_watts: powerWatts,
    kilocalories: 550,
    training_effect_aerobic: 3.4,
    training_effect_anaerobic: 0.8,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 300, z2: 1800, z3: 600, z4: 0, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
  };
}

describe("body-composition-analytics", () => {
  it("computes EWMA weight, weekly rate, BIA-denoised recomposition, and TDEE/deficit alerts", () => {
    const empty = buildBodyCompositionAnalytics([]);
    expect(empty.points).toEqual([]);
    expect(empty.latestEwma7dKg).toBeNull();
    expect(empty.hydration.alert).toBe(false);
    expect(empty.energyBalance.aggressiveDeficitAlert).toBe(false);

    // 16 days with rapid weight drop (> 1%/wk) and steady lean mass + dropping fat mass
    const bios = Array.from({ length: 16 }, (_, idx) => {
      const day = String(1 + idx).padStart(2, "0");
      const mass = 85.0 - idx * 0.16; // -2.4 kg over 15 days (~ -1.12 kg/wk, -1.3%/wk)
      const fatPct = 22.0 - idx * 0.12;
      return {
        ...createEmptyDailyBiometricDto(`2026-11-${day}`),
        body_mass_kg: Math.round(mass * 100) / 100,
        body_fat_pct: Math.round(fatPct * 10) / 10,
        lean_body_mass_kg: 66.2,
        bone_mass_kg: 3.4,
        body_water_mass_kg: idx === 15 ? 43.2 : 44.5, // -2.9% drop on day 16
        bmr_kcal: 1820,
        active_kilocalories: 680,
      };
    });

    const report = buildBodyCompositionAnalytics(bios, {
      windowDays: 30,
      hrvDeltaVs30dPct: -15,
      rhrDeltaVs30dBpm: 4,
    });

    expect(report.points).toHaveLength(16);
    expect(report.latestEwma7dKg).not.toBeNull();
    expect(report.latestEwma14dKg).not.toBeNull();
    expect(report.latestLean7dKg).toBe(66.2);
    expect(report.latestBoneMassKg).toBe(3.4);
    expect(report.latestBodyFatPct).toBe(20.2);
    expect(report.leanDeltaKg).toBe(0);
    expect(report.fatDeltaKg).toBeLessThan(-0.5);
    expect(report.energyBalance.latestBmrKcal).toBe(1820);
    expect(report.energyBalance.avgActiveKcal7d).toBe(680);
    expect(report.energyBalance.estimatedTdeeKcal).toBe(2500);
    expect(report.energyBalance.weeklyMassRateKg).toBeLessThan(-0.8);
    expect(report.energyBalance.weeklyMassRatePct).toBeLessThan(-1.0);
    expect(report.energyBalance.impliedDailyBalanceKcal).toBeLessThan(-800);
    expect(report.energyBalance.aggressiveDeficitAlert).toBe(true);
    expect(report.hydration.alert).toBe(true);
    expect(report.hydration.deltaVsBaselinePct).toBeLessThan(-1.5);
  });

  it("suppresses hydration alert when water drop is mild and slices 30d window cleanly", () => {
    const bios = Array.from({ length: 45 }, (_, idx) => {
      const date = new Date(Date.UTC(2026, 9, 1 + idx)).toISOString().slice(0, 10);
      return {
        ...createEmptyDailyBiometricDto(date),
        body_mass_kg: 80.0,
        body_water_mass_kg: 44.0,
      };
    });

    const report = buildBodyCompositionAnalytics(bios, { windowDays: 30 });
    expect(report.points).toHaveLength(30);
    expect(report.hydration.alert).toBe(false);
    expect(report.energyBalance.aggressiveDeficitAlert).toBe(false);
  });

  it("resolves exact, ±7d nearby, and profile fallback body mass and lean mass", () => {
    const bios = [
      { ...createEmptyDailyBiometricDto("2026-12-01"), body_mass_kg: 80.0, lean_body_mass_kg: 64.0 },
      { ...createEmptyDailyBiometricDto("2026-12-05"), body_mass_kg: 81.0, lean_body_mass_kg: 64.5 },
    ];

    expect(resolveBodyMassForDate("2026-12-01", bios)).toEqual({
      massKg: 80,
      sourceDate: "2026-12-01",
      isFallback: false,
    });
    expect(resolveBodyMassForDate("2026-12-04", bios)).toEqual({
      massKg: 80.5,
      sourceDate: "2026-12-05",
      isFallback: false,
    });
    expect(resolveBodyMassForDate("2026-12-25", bios, 79.5)).toEqual({
      massKg: 79.5,
      sourceDate: null,
      isFallback: true,
    });
    expect(resolveBodyMassForDate("2026-12-25", bios, null)).toBeNull();
    expect(resolveBodyMassForDate("", bios, 80)).toBeNull();

    expect(resolveLeanMassForDate("2026-12-04", bios)).toBe(64.5);
    expect(resolveLeanMassForDate("2026-12-30", bios)).toBeNull();
    expect(resolveLeanMassForDate("", bios)).toBeNull();
  });

  it("computes dynamic W/kg and guards weight-vs-running correlations at n >= 7", () => {
    const bios = Array.from({ length: 8 }, (_, idx) => {
      const day = String(1 + idx).padStart(2, "0");
      return {
        ...createEmptyDailyBiometricDto(`2026-11-${day}`),
        body_mass_kg: 82.0 - idx * 0.5,
        vo2max_running: 50.0 + idx * 0.4,
      };
    });

    const relPower = computeRelativeRunningPower(280, "2026-11-05", bios);
    expect(relPower).toEqual({
      wattsPerKg: 3.5,
      massKg: 80,
      sourceDate: "2026-11-05",
    });
    expect(computeRelativeRunningPower(null, "2026-11-05", bios)).toBeNull();

    // Fewer than 7 paired runs -> pearsonMassVsEf null, but vo2 >= 7 -> populated
    const fewRuns = [makeRunWorkout("2026-11-01", 3.5, 145)];
    const corrFew = computeWeightRunningCorrelations(fewRuns, bios);
    expect(corrFew.sampleCountEf).toBe(1);
    expect(corrFew.pearsonMassVsEf).toBeNull();
    expect(corrFew.sampleCountVo2).toBe(8);
    expect(corrFew.pearsonMassVsVo2).toBe(-1);

    // 8 paired runs where lower mass gives higher EF -> negative correlation
    const manyRuns = Array.from({ length: 8 }, (_, idx) => {
      const day = String(1 + idx).padStart(2, "0");
      return makeRunWorkout(`2026-11-${day}`, 3.3 + idx * 0.05, 150 - idx);
    });
    const corrMany = computeWeightRunningCorrelations(manyRuns, bios);
    expect(corrMany.sampleCountEf).toBe(8);
    expect(corrMany.pearsonMassVsEf).toBeLessThan(-0.9);
  });

  it("computes relative strength ratios (×BW, ×LBM) and male/female DOTS scores", () => {
    const maleMetrics = computeRelativeStrengthMetrics(160, 80, 64, "male");
    expect(maleMetrics.ratioBodyWeight).toBe(2);
    expect(maleMetrics.ratioLeanMass).toBe(2.5);
    expect(maleMetrics.dotsScore).toBeGreaterThan(100);

    const femaleMetrics = computeRelativeStrengthMetrics(120, 60, null, "female");
    expect(femaleMetrics.ratioBodyWeight).toBe(2);
    expect(femaleMetrics.ratioLeanMass).toBeNull();
    expect(femaleMetrics.dotsScore).toBeGreaterThan(120);

    expect(computeRelativeStrengthMetrics(0, 80, 64)).toEqual({
      ratioBodyWeight: null,
      ratioLeanMass: null,
      dotsScore: null,
    });
  });
});
