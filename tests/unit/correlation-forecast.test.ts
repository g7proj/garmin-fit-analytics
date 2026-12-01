import { describe, expect, it } from "vitest";
import {
  buildPerformanceTrajectories,
  buildRecoveryCorrelationSummary,
  computeAerobicEfficiencyFactor,
  computePearsonCorrelation,
  forecastLinearTrajectory,
} from "@/domain/analytics/correlation-forecast";
import {
  createEmptyDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import { PARSER_ENGINE_VERSION, type ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

function makeRun(date: string, speedMps: number, hrBpm: number): ParsedWorkoutDto {
  return {
    source_file_hash: `${date}`.padEnd(64, "1"),
    source_format: "fit",
    parser_version: PARSER_ENGINE_VERSION,
    title: "Run",
    sport_category: "running",
    garmin_sport_raw: "running",
    garmin_sub_sport_raw: "street",
    started_at: `${date}T07:00:00.000Z`,
    ended_at: `${date}T07:40:00.000Z`,
    local_date: date,
    timezone_iana: "Europe/Rome",
    elapsed_duration_sec: 2400,
    moving_duration_sec: 2400,
    distance_m: 8000,
    elevation_gain_m: 30,
    elevation_loss_m: 30,
    avg_hr_bpm: hrBpm,
    max_hr_bpm: hrBpm + 18,
    avg_speed_mps: speedMps,
    max_speed_mps: speedMps + 0.6,
    avg_cadence_spm: 176,
    avg_stride_length_m: 1.25,
    avg_vertical_oscillation_mm: 80,
    avg_ground_contact_time_ms: 240,
    avg_power_watts: 290,
    normalized_power_watts: 295,
    kilocalories: 520,
    training_effect_aerobic: 3.1,
    training_effect_anaerobic: 0.6,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: { z1: 200, z2: 800, z3: 1000, z4: 400, z5: 0 },
    route_polyline: null,
    laps: [],
    strength_sets: [],
    streams: null,
  };
}

function makeSleep(date: string, score: number, hrv: number): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T22:30:00.000Z`,
    sleep_end_at: `${date}T23:30:00.000Z`,
    timezone_iana: "Europe/Rome",
    total_sleep_sec: 27_600,
    deep_sleep_sec: 5400,
    light_sleep_sec: 16_200,
    rem_sleep_sec: 6000,
    awake_sec: 900,
    nap_total_sec: 0,
    sleep_score: score,
    sleep_quality_qualifier: score >= 85 ? "GOOD" : "FAIR",
    avg_overnight_hr_bpm: 48,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: hrv,
    avg_respiration_brpm: 14,
    avg_spo2_pct: 97,
    restless_moments_count: 2,
    hypnogram_stages: [],
    source_payload_hash: "b".repeat(64),
  };
}

describe("Aerobic Efficiency Factor & Pearson Correlation", () => {
  it("computes Running Efficiency Factor and guards invalid inputs", () => {
    expect(computeAerobicEfficiencyFactor(4.0, 160)).toBe(1.5); // (4*60)/160 = 1.5
    expect(computeAerobicEfficiencyFactor(null, 160)).toBeNull();
    expect(computeAerobicEfficiencyFactor(4.0, 15)).toBeNull();
    expect(computeAerobicEfficiencyFactor(0, 150)).toBeNull();
  });

  it("computes exact Pearson r (+1, -1, 0 variance -> null, <3 samples -> null)", () => {
    expect(computePearsonCorrelation([1, 2], [2, 4])).toBeNull();
    expect(computePearsonCorrelation([5, 5, 5], [1, 2, 3])).toBeNull();
    expect(computePearsonCorrelation([10, 20, 30, 40], [2, 4, 6, 8])).toBe(1);
    expect(computePearsonCorrelation([10, 20, 30, 40], [8, 6, 4, 2])).toBe(-1);
  });

  it("enforces n >= 14 sample guard and classifies recovery-output quadrants", () => {
    const smallRuns = Array.from({ length: 6 }, (_, i) =>
      makeRun(`2026-11-${String(i + 1).padStart(2, "0")}`, 3.5, 155),
    );
    const smallSleep = Array.from({ length: 6 }, (_, i) =>
      makeSleep(`2026-11-${String(i + 1).padStart(2, "0")}`, 80, 65),
    );
    const smallSummary = buildRecoveryCorrelationSummary(smallRuns, smallSleep, []);
    expect(smallSummary.hasSufficientSamples).toBe(false);
    expect(smallSummary.sampleCount).toBe(6);
    expect(smallSummary.pearsonHrvVsEf).toBeNull();

    // 16 paired days with positive HRV -> EF relationship across all 4 quadrants
    const runs: ParsedWorkoutDto[] = [];
    const sleeps: ParsedSleepRecordDto[] = [];
    const bios = [];

    for (let i = 1; i <= 16; i++) {
      const d = `2026-11-${String(i).padStart(2, "0")}`;
      const hrv = 55 + i * 2;
      const speed = i % 4 === 0 ? 3.2 : 3.4 + i * 0.05;
      const hr = i % 5 === 0 ? 165 : 150;
      runs.push(
        makeRun(d, speed, hr),
      );
      if (i % 2 === 0) {
        runs.push(
          makeRun(d, speed, hr),
        );
      }
      sleeps.push(makeSleep(d, 70 + i, hrv));
      bios.push({
        ...createEmptyDailyBiometricDto(d),
        hrv_overnight_avg_ms: hrv,
        resting_hr_bpm: 62 - i,
        body_battery_wake: 60 + i * 2,
      });
    }

    // Add lifting sets on 14+ days to exercise pearsonHrvVsE1rm
    const runsWithLifts = runs.map((r, idx) =>
      idx % 2 === 0
        ? {
            ...r,
            strength_sets: [
              {
                set_order: 1,
                set_type: "working" as const,
                exercise_slug: "snatch",
                garmin_category_id: 18,
                garmin_subcategory_id: 28,
                garmin_exercise_name_raw: "snatch",
                repetitions: 2,
                weight_kg: 80 + (idx % 5),
                is_bodyweight_plus_load: false,
                active_duration_sec: 12,
                rest_duration_sec: null,
                estimated_1rm_kg: 85 + (idx % 5),
              },
            ],
          }
        : r,
    );

    const fullSummary = buildRecoveryCorrelationSummary(runsWithLifts, sleeps, bios);
    expect(fullSummary.hasSufficientSamples).toBe(true);
    expect(fullSummary.sampleCount).toBe(16);
    expect(fullSummary.pearsonHrvVsEf).not.toBeNull();
    expect(fullSummary.pearsonSleepVsEf).not.toBeNull();
    expect(fullSummary.pearsonRhrVsEf).not.toBeNull();
    expect(fullSummary.pearsonBodyBatteryVsEf).not.toBeNull();
    expect(fullSummary.pearsonHrvVsE1rm).not.toBeNull();

    // 15 days (odd count -> exercises odd median branch) + sleep-only HRV fallback + multi-set same day
    const oddRuns = runsWithLifts
      .filter((r) => r.local_date <= "2026-11-15")
      .map((r) => ({
      ...r,
      strength_sets: [
        ...r.strength_sets,
        {
          set_order: 2,
          set_type: "working" as const,
          exercise_slug: "snatch",
          garmin_category_id: 18,
          garmin_subcategory_id: 28,
          garmin_exercise_name_raw: "snatch",
          repetitions: 1,
          weight_kg: 92,
          is_bodyweight_plus_load: false,
          active_duration_sec: 10,
          rest_duration_sec: null,
          estimated_1rm_kg: 92,
        },
      ],
    }));
    const oddSummary = buildRecoveryCorrelationSummary(oddRuns, sleeps.slice(0, 15), []);
    expect(oddSummary.hasSufficientSamples).toBe(true);
    expect(oddSummary.sampleCount).toBe(15);

    // Forerunner 45 fallback: no HRV or sleepScore, only Body Battery at wake + Resting HR
    const bbOnlyBios = bios.slice(0, 14).map((b) => ({
      ...b,
      hrv_overnight_avg_ms: null,
    }));
    const bbSummary = buildRecoveryCorrelationSummary(runs.slice(0, 21), [], bbOnlyBios);
    expect(bbSummary.hasSufficientSamples).toBe(true);
    expect(bbSummary.pearsonHrvVsEf).toBeNull();
    expect(bbSummary.pearsonSleepVsEf).toBeNull();
    expect(bbSummary.pearsonBodyBatteryVsEf).not.toBeNull();
    expect(bbSummary.pearsonRhrVsEf).not.toBeNull();

    // Resting HR-only quadrant fallback (no HRV, no sleepScore, no Body Battery)
    const rhrOnlyBios = bbOnlyBios.map((b) => ({
      ...b,
      body_battery_wake: null,
    }));
    const rhrSummary = buildRecoveryCorrelationSummary(runs.slice(0, 21), [], rhrOnlyBios);
    expect(rhrSummary.hasSufficientSamples).toBe(true);
    expect(rhrSummary.pearsonBodyBatteryVsEf).toBeNull();
    expect(rhrSummary.pearsonRhrVsEf).not.toBeNull();

    // Sleep-duration-only quadrant fallback (e.g. Intervals.icu historical sleep without RHR/HRV/score)
    const durationOnlySleeps = sleeps.slice(0, 14).map((s, idx) => ({
      ...s,
      sleep_score: null,
      avg_overnight_hrv_ms: null,
      total_sleep_sec: 23_400 + idx * 600,
    }));
    const durationSummary = buildRecoveryCorrelationSummary(runs.slice(0, 21), durationOnlySleeps, []);
    expect(durationSummary.hasSufficientSamples).toBe(true);
    expect(durationSummary.pearsonSleepVsEf).toBeNull();
    expect(durationSummary.pearsonSleepDurationVsEf).not.toBeNull();
  });
});

describe("OLS 4-8 Week Performance Trajectory Forecasting", () => {
  it("projects +28d and +56d OLS trajectories with 95% confidence bands", () => {
    expect(
      forecastLinearTrajectory("test", "kg", [
        { date: "2026-11-01", value: 100 },
        { date: "2026-11-08", value: 102 },
      ]),
    ).toBeNull();

    // Same-day observations -> zero time span -> null
    expect(
      forecastLinearTrajectory("test", "kg", [
        { date: "2026-11-01", value: 100 },
        { date: "2026-11-01", value: 101 },
        { date: "2026-11-01", value: 102 },
        { date: "2026-11-01", value: 103 },
        { date: "2026-11-01", value: 104 },
      ]),
    ).toBeNull();

    const linearObs = [
      { date: "2026-11-01", value: 100 },
      { date: "2026-11-08", value: 102 },
      { date: "2026-11-15", value: 104 },
      { date: "2026-11-22", value: 106 },
      { date: "2026-11-29", value: 108 },
    ];
    const forecast = forecastLinearTrajectory("e1rm_squat", "kg", linearObs);
    expect(forecast).not.toBeNull();
    expect(forecast?.slopePerWeek).toBe(2);
    expect(forecast?.forecasts[0]?.horizonDays).toBe(28);
    expect(forecast?.forecasts[0]?.predicted).toBe(116); // +4 weeks * 2 kg = 116 kg
    expect(forecast?.forecasts[1]?.horizonDays).toBe(56);
    expect(forecast?.forecasts[1]?.predicted).toBe(124); // +8 weeks * 2 kg = 124 kg
  });

  it("builds running pace, EF, and lift trajectories from multi-week workouts", () => {
    const workouts: ParsedWorkoutDto[] = [0, 7, 14, 21, 28].map((offset, idx) => {
      const date = new Date(Date.parse("2026-11-01T00:00:00Z") + offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return {
        ...makeRun(date, 3.6 + idx * 0.08, 155 - idx),
        strength_sets: [
          {
            set_order: 1,
            set_type: "working",
            exercise_slug: "barbell_back_squat",
            garmin_category_id: 28,
            garmin_subcategory_id: 1,
            garmin_exercise_name_raw: "barbellBackSquat",
            repetitions: 5,
            weight_kg: 120 + idx * 2.5,
            is_bodyweight_plus_load: false,
            active_duration_sec: 25,
            rest_duration_sec: null,
            estimated_1rm_kg: (120 + idx * 2.5) * (1 + 5 / 30),
          },
        ],
      };
    });

    const summary = buildPerformanceTrajectories(workouts);
    expect(summary.runningPaceSecPerKm).not.toBeNull();
    expect(summary.runningPaceSecPerKm?.slopePerWeek).toBeLessThan(0); // Getting faster
    expect(summary.runningEfficiencyFactor?.slopePerWeek).toBeGreaterThan(0);
    expect(summary.liftTrajectories).toHaveLength(1);
    expect(summary.liftTrajectories[0]?.slopePerWeek).toBeGreaterThan(0);
  });
});
