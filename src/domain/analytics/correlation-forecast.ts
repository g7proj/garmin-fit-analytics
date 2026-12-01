/**
 * Phase 2 Recovery-vs-Strain Correlation & Trajectory Forecasting Engine
 * (Layer 2: Biometrics & Analytics Domain).
 *
 * - Aerobic Efficiency Factor: EF = (avg_speed_mps * 60) / avg_hr_bpm
 * - Intra-individual Pearson correlation with n >= 14 sample guard
 * - OLS linear regression 4-week (+28d) & 8-week (+56d) trajectory forecasts
 *   with 95% residual confidence intervals.
 */

import { buildLiftProgressionCurves } from "@/domain/analytics/hybrid-readiness";
import { isRunningWorkout } from "@/domain/analytics/running-insights";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export const CORRELATION_MIN_SAMPLES = 14;
export const FORECAST_MIN_SAMPLES = 5;

/**
 * Computes Running Aerobic Efficiency Factor: `(m/min) / avg_hr_bpm`.
 */
export function computeAerobicEfficiencyFactor(
  avgSpeed_mps: number | null,
  avgHr_bpm: number | null,
): number | null {
  if (
    avgSpeed_mps === null ||
    avgHr_bpm === null ||
    avgSpeed_mps <= 0 ||
    avgHr_bpm < 20
  ) {
    return null;
  }
  const speedMetersPerMin = avgSpeed_mps * 60;
  return Math.round((speedMetersPerMin / avgHr_bpm) * 1000) / 1000;
}

/**
 * Computes Pearson product-moment correlation coefficient `r` in `[-1, 1]`.
 * Returns `null` when variance is zero or fewer than 3 paired observations exist.
 */
export function computePearsonCorrelation(
  xs: readonly number[],
  ys: readonly number[],
): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += Number(xs[i]);
    sumY += Number(ys[i]);
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = Number(xs[i]) - meanX;
    const dy = Number(ys[i]) - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  const denom = Math.sqrt(denX * denY);
  if (denom <= 1e-9) return null;

  const r = Math.max(-1, Math.min(1, num / denom));
  return Math.round(r * 1000) / 1000;
}

export type RecoveryQuadrant =
  | "peak_adaptation"
  | "sympathetic_push"
  | "parasympathetic_fatigue"
  | "deload_recovery";

export interface PairedRecoveryPoint {
  readonly calendar_date: string;
  readonly hrv_ms: number | null;
  readonly sleep_score: number | null;
  readonly sleep_duration_hours: number | null;
  readonly resting_hr_bpm: number | null;
  readonly body_battery_wake: number | null;
  readonly efficiency_factor: number | null;
  readonly peak_e1rm_kg: number | null;
  readonly quadrant: RecoveryQuadrant | null;
}

export interface RecoveryCorrelationSummary {
  readonly sampleCount: number;
  readonly hasSufficientSamples: boolean;
  readonly pearsonHrvVsEf: number | null;
  readonly pearsonSleepVsEf: number | null;
  readonly pearsonSleepDurationVsEf: number | null;
  readonly pearsonRhrVsEf: number | null;
  readonly pearsonBodyBatteryVsEf: number | null;
  readonly pearsonHrvVsE1rm: number | null;
  readonly points: readonly PairedRecoveryPoint[];
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return (a + b) / 2;
}

/**
 * Pairs morning HRV & Sleep Score with same-day Running Efficiency Factor (EF) and
 * Weightlifting Peak e1RM, enforcing the `n >= 14` sample-size guard before reporting correlations.
 */
export function buildRecoveryCorrelationSummary(
  workouts: readonly ParsedWorkoutDto[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): RecoveryCorrelationSummary {
  const sleepByDate = new Map(sleepRecords.map((s) => [s.calendar_date, s]));
  const bioByDate = new Map(dailyBiometrics.map((b) => [b.calendar_date, b]));

  const efByDate = new Map<string, number>();
  const e1rmByDate = new Map<string, number>();

  for (const w of workouts) {
    if (isRunningWorkout(w)) {
      const ef = computeAerobicEfficiencyFactor(w.avg_speed_mps, w.avg_hr_bpm);
      if (ef !== null) {
        const prev = efByDate.get(w.local_date);
        efByDate.set(w.local_date, prev !== undefined ? Math.max(prev, ef) : ef);
      }
    }

    for (const s of w.strength_sets) {
      if (s.set_type !== "warmup" && s.set_type !== "rest" && s.estimated_1rm_kg !== null) {
        const prev = e1rmByDate.get(w.local_date);
        e1rmByDate.set(
          w.local_date,
          prev !== undefined ? Math.max(prev, s.estimated_1rm_kg) : s.estimated_1rm_kg,
        );
      }
    }
  }

  const allWorkoutDates = Array.from(
    new Set([...efByDate.keys(), ...e1rmByDate.keys()]),
  ).sort((a, b) => a.localeCompare(b));

  const rawPoints = allWorkoutDates
    .map((date) => {
      const sleep = sleepByDate.get(date);
      const bio = bioByDate.get(date);
      const hrv = bio?.hrv_overnight_avg_ms ?? sleep?.avg_overnight_hrv_ms ?? null;
      const sleepScore = sleep?.sleep_score ?? null;
      const sleepDurationHours =
        sleep && sleep.total_sleep_sec > 0
          ? Math.round((sleep.total_sleep_sec / 3600) * 100) / 100
          : null;
      const restingHr = bio?.resting_hr_bpm ?? null;
      const bodyBatteryWake = bio?.body_battery_wake ?? null;
      const ef = efByDate.get(date) ?? null;
      const e1rm = e1rmByDate.get(date) ?? null;
      return {
        calendar_date: date,
        hrv_ms: hrv,
        sleep_score: sleepScore,
        sleep_duration_hours: sleepDurationHours,
        resting_hr_bpm: restingHr,
        body_battery_wake: bodyBatteryWake,
        efficiency_factor: ef,
        peak_e1rm_kg: e1rm,
      };
    })
    .filter(
      (p) =>
        p.hrv_ms !== null ||
        p.sleep_score !== null ||
        p.sleep_duration_hours !== null ||
        p.resting_hr_bpm !== null ||
        p.body_battery_wake !== null,
    );

  const medianHrv = medianOf(
    rawPoints.map((p) => p.hrv_ms).filter((v): v is number => v !== null),
  );
  const medianBb = medianOf(
    rawPoints.map((p) => p.body_battery_wake).filter((v): v is number => v !== null),
  );
  const medianRhr = medianOf(
    rawPoints.map((p) => p.resting_hr_bpm).filter((v): v is number => v !== null),
  );
  const medianSleepHours = medianOf(
    rawPoints.map((p) => p.sleep_duration_hours).filter((v): v is number => v !== null),
  );
  const medianEf = medianOf(
    rawPoints.map((p) => p.efficiency_factor).filter((v): v is number => v !== null),
  );

  const points: PairedRecoveryPoint[] = rawPoints.map((p) => {
    let quadrant: RecoveryQuadrant | null = null;
    if (p.efficiency_factor !== null && medianEf !== null) {
      let highRecovery: boolean | null = null;
      if (p.hrv_ms !== null && medianHrv !== null) {
        highRecovery = p.hrv_ms >= medianHrv;
      } else if (p.body_battery_wake !== null && medianBb !== null) {
        highRecovery = p.body_battery_wake >= medianBb;
      } else if (p.resting_hr_bpm !== null && medianRhr !== null) {
        highRecovery = p.resting_hr_bpm <= medianRhr;
      } else if (p.sleep_duration_hours !== null && medianSleepHours !== null) {
        highRecovery = p.sleep_duration_hours >= medianSleepHours;
      }

      if (highRecovery !== null) {
        const highOutput = p.efficiency_factor >= medianEf;
        if (highRecovery && highOutput) quadrant = "peak_adaptation";
        else if (!highRecovery && highOutput) quadrant = "sympathetic_push";
        else if (!highRecovery && !highOutput) quadrant = "parasympathetic_fatigue";
        else quadrant = "deload_recovery";
      }
    }
    return { ...p, quadrant };
  });

  const hasSufficientSamples = points.length >= CORRELATION_MIN_SAMPLES;
  if (!hasSufficientSamples) {
    return {
      sampleCount: points.length,
      hasSufficientSamples: false,
      pearsonHrvVsEf: null,
      pearsonSleepVsEf: null,
      pearsonSleepDurationVsEf: null,
      pearsonRhrVsEf: null,
      pearsonBodyBatteryVsEf: null,
      pearsonHrvVsE1rm: null,
      points,
    };
  }

  const hrvEfPairs = points.filter(
    (p): p is PairedRecoveryPoint & { hrv_ms: number; efficiency_factor: number } =>
      p.hrv_ms !== null && p.efficiency_factor !== null,
  );
  const sleepEfPairs = points.filter(
    (p): p is PairedRecoveryPoint & { sleep_score: number; efficiency_factor: number } =>
      p.sleep_score !== null && p.efficiency_factor !== null,
  );
  const sleepDurationEfPairs = points.filter(
    (p): p is PairedRecoveryPoint & { sleep_duration_hours: number; efficiency_factor: number } =>
      p.sleep_duration_hours !== null && p.efficiency_factor !== null,
  );
  const rhrEfPairs = points.filter(
    (p): p is PairedRecoveryPoint & { resting_hr_bpm: number; efficiency_factor: number } =>
      p.resting_hr_bpm !== null && p.efficiency_factor !== null,
  );
  const bbEfPairs = points.filter(
    (p): p is PairedRecoveryPoint & { body_battery_wake: number; efficiency_factor: number } =>
      p.body_battery_wake !== null && p.efficiency_factor !== null,
  );
  const hrvE1rmPairs = points.filter(
    (p): p is PairedRecoveryPoint & { hrv_ms: number; peak_e1rm_kg: number } =>
      p.hrv_ms !== null && p.peak_e1rm_kg !== null,
  );

  return {
    sampleCount: points.length,
    hasSufficientSamples: true,
    pearsonHrvVsEf: computePearsonCorrelation(
      hrvEfPairs.map((p) => p.hrv_ms),
      hrvEfPairs.map((p) => p.efficiency_factor),
    ),
    pearsonSleepVsEf: computePearsonCorrelation(
      sleepEfPairs.map((p) => p.sleep_score),
      sleepEfPairs.map((p) => p.efficiency_factor),
    ),
    pearsonSleepDurationVsEf: computePearsonCorrelation(
      sleepDurationEfPairs.map((p) => p.sleep_duration_hours),
      sleepDurationEfPairs.map((p) => p.efficiency_factor),
    ),
    pearsonRhrVsEf: computePearsonCorrelation(
      rhrEfPairs.map((p) => p.resting_hr_bpm),
      rhrEfPairs.map((p) => p.efficiency_factor),
    ),
    pearsonBodyBatteryVsEf: computePearsonCorrelation(
      bbEfPairs.map((p) => p.body_battery_wake),
      bbEfPairs.map((p) => p.efficiency_factor),
    ),
    pearsonHrvVsE1rm: computePearsonCorrelation(
      hrvE1rmPairs.map((p) => p.hrv_ms),
      hrvE1rmPairs.map((p) => p.peak_e1rm_kg),
    ),
    points,
  };
}

export interface ForecastHorizonPoint {
  readonly horizonDays: 28 | 56;
  readonly targetDate: string;
  readonly predicted: number;
  readonly lower95: number;
  readonly upper95: number;
}

export interface TrajectoryForecast {
  readonly metricKey: string;
  readonly unit: string;
  readonly sampleCount: number;
  readonly slopePerWeek: number;
  readonly latestValue: number;
  readonly forecasts: readonly ForecastHorizonPoint[];
}

function dayDiffUtc(fromDate: string, toDate: string): number {
  const ms = Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function addDaysUtc(baseDate: string, days: number): string {
  const ms = Date.parse(`${baseDate}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Fits an Ordinary Least Squares (OLS) linear trend across chronological `(date, value)`
 * observations and projects `+28d` (4 weeks) and `+56d` (8 weeks) with 95% confidence bands.
 */
export function forecastLinearTrajectory(
  metricKey: string,
  unit: string,
  observations: readonly { readonly date: string; readonly value: number }[],
  minFloor = 0,
): TrajectoryForecast | null {
  if (observations.length < FORECAST_MIN_SAMPLES) {
    return null;
  }

  const sorted = [...observations].sort((a, b) => a.date.localeCompare(b.date));
  const originDate = sorted[0]?.date;
  const lastObs = sorted[sorted.length - 1];
  if (!originDate || !lastObs) return null;

  const xs = sorted.map((o) => dayDiffUtc(originDate, o.date));
  const ys = sorted.map((o) => o.value);
  const n = xs.length;
  const lastX = xs[n - 1] ?? 0;
  if (lastX <= 0) return null;

  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = Number(xs[i]) - meanX;
    const dy = Number(ys[i]) - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
  }

  if (sxx <= 1e-9) return null;

  const slopePerDay = sxy / sxx;
  const intercept = meanY - slopePerDay * meanX;

  let sse = 0;
  for (let i = 0; i < n; i++) {
    const pred = intercept + slopePerDay * Number(xs[i]);
    const err = Number(ys[i]) - pred;
    sse += err * err;
  }
  const rse = Math.sqrt(sse / Math.max(1, n - 2));

  const horizons: readonly (28 | 56)[] = [28, 56];
  const forecasts: ForecastHorizonPoint[] = horizons.map((h) => {
    const targetX = lastX + h;
    const rawPred = intercept + slopePerDay * targetX;
    const predicted = Math.max(minFloor, Math.round(rawPred * 100) / 100);
    const margin = 1.96 * rse * Math.sqrt(1 + 1 / n + ((targetX - meanX) ** 2) / sxx);
    return {
      horizonDays: h,
      targetDate: addDaysUtc(lastObs.date, h),
      predicted,
      lower95: Math.max(minFloor, Math.round((rawPred - margin) * 100) / 100),
      upper95: Math.max(minFloor, Math.round((rawPred + margin) * 100) / 100),
    };
  });

  return {
    metricKey,
    unit,
    sampleCount: n,
    slopePerWeek: Math.round(slopePerDay * 7 * 100) / 100,
    latestValue: Math.round(lastObs.value * 100) / 100,
    forecasts,
  };
}

export interface PerformanceTrajectoriesSummary {
  readonly runningPaceSecPerKm: TrajectoryForecast | null;
  readonly runningEfficiencyFactor: TrajectoryForecast | null;
  readonly liftTrajectories: readonly TrajectoryForecast[];
}

/**
 * Builds 4-week and 8-week OLS performance trajectory forecasts for running pace,
 * running Efficiency Factor (EF), and primary Olympic/strength lifts.
 */
export function buildPerformanceTrajectories(
  workouts: readonly ParsedWorkoutDto[],
): PerformanceTrajectoriesSummary {
  const runPaceObs: { date: string; value: number }[] = [];
  const runEfObs: { date: string; value: number }[] = [];

  const sortedRuns = workouts
    .filter((w) => isRunningWorkout(w) && w.avg_speed_mps !== null && w.avg_speed_mps > 0)
    .sort((a, b) => a.local_date.localeCompare(b.local_date));

  for (const run of sortedRuns) {
    if (run.avg_speed_mps && run.avg_speed_mps > 0) {
      runPaceObs.push({
        date: run.local_date,
        value: Math.round((1000 / run.avg_speed_mps) * 100) / 100,
      });
    }
    const ef = computeAerobicEfficiencyFactor(run.avg_speed_mps, run.avg_hr_bpm);
    if (ef !== null) {
      runEfObs.push({ date: run.local_date, value: ef });
    }
  }

  const liftCurves = buildLiftProgressionCurves(workouts);
  const liftTrajectories: TrajectoryForecast[] = [];
  for (const curve of liftCurves.slice(0, 4)) {
    const forecast = forecastLinearTrajectory(
      `e1rm_${curve.exercise_slug}`,
      "kg",
      curve.points.map((p) => ({ date: p.local_date, value: p.peak_e1rm_kg })),
      1,
    );
    if (forecast) {
      liftTrajectories.push(forecast);
    }
  }

  return {
    runningPaceSecPerKm: forecastLinearTrajectory("running_pace", "sec/km", runPaceObs, 120),
    runningEfficiencyFactor: forecastLinearTrajectory("running_ef", "m/min/bpm", runEfObs, 0.1),
    liftTrajectories,
  };
}
