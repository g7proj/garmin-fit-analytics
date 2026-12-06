/**
 * Pure Body Composition, Recomposition, Hydration, Energy Balance & Relative Performance Engine
 * (Layer 2: Core Biometrics & Analytics Domain).
 */

import {
  computeAerobicEfficiencyFactor,
  computePearsonCorrelation,
} from "@/domain/analytics/correlation-forecast";
import { isRunningWorkout } from "@/domain/analytics/running-insights";
import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export interface BodyCompositionSeriesPoint {
  readonly calendar_date: string;
  readonly body_mass_kg: number | null;
  readonly ewma_7d_kg: number | null;
  readonly ewma_14d_kg: number | null;
  readonly body_fat_pct: number | null;
  readonly fat_mass_kg: number | null;
  readonly fat_mass_7d_kg: number | null;
  readonly lean_body_mass_kg: number | null;
  readonly lean_mass_7d_kg: number | null;
  readonly body_water_mass_kg: number | null;
  readonly body_water_pct: number | null;
  readonly bmr_kcal: number | null;
}

export interface HydrationStatusSummary {
  readonly latestWaterKg: number | null;
  readonly latestWaterPct: number | null;
  readonly baseline14dWaterKg: number | null;
  readonly deltaVsBaselinePct: number | null;
  readonly recentMassDropKg: number | null;
  readonly alert: boolean;
}

export interface EnergyBalanceSummary {
  readonly latestBmrKcal: number | null;
  readonly avgActiveKcal7d: number | null;
  readonly estimatedTdeeKcal: number | null;
  readonly weeklyMassRateKg: number | null;
  readonly weeklyMassRatePct: number | null;
  readonly impliedDailyBalanceKcal: number | null;
  readonly aggressiveDeficitAlert: boolean;
}

export interface BodyCompositionAnalyticsReport {
  readonly windowDays: 30 | 90;
  readonly points: readonly BodyCompositionSeriesPoint[];
  readonly latestEwma7dKg: number | null;
  readonly latestEwma14dKg: number | null;
  readonly latestLean7dKg: number | null;
  readonly latestFatMass7dKg: number | null;
  readonly latestBoneMassKg: number | null;
  readonly latestBodyFatPct: number | null;
  readonly leanDeltaKg: number | null;
  readonly fatDeltaKg: number | null;
  readonly hydration: HydrationStatusSummary;
  readonly energyBalance: EnergyBalanceSummary;
}

export interface BodyCompositionAnalyticsOptions {
  readonly windowDays?: 30 | 90;
  readonly hrvDeltaVs30dPct?: number | null;
  readonly rhrDeltaVs30dBpm?: number | null;
}

const MS_PER_DAY = 86_400_000;
const LAMBDA_7D = 2 / (7 + 1);
const LAMBDA_14D = 2 / (14 + 1);
const WEIGHT_CORRELATION_MIN_SAMPLES = 7;

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function meanOf(values: readonly number[], decimals = 2): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return roundTo(total / values.length, decimals);
}

function dateDayDiff(dateA: string, dateB: string): number {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round((msB - msA) / MS_PER_DAY);
}

function shiftDateDays(isoDate: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + deltaDays * MS_PER_DAY;
  return new Date(ms).toISOString().slice(0, 10);
}

function hasAnyBodyCompMetric(b: ParsedDailyBiometricDto): boolean {
  return (
    b.body_mass_kg !== null ||
    b.body_fat_pct !== null ||
    (b.lean_body_mass_kg ?? null) !== null ||
    (b.bone_mass_kg ?? null) !== null ||
    (b.body_water_mass_kg ?? null) !== null ||
    (b.bmr_kcal ?? null) !== null
  );
}

/**
 * Computes smoothed EWMA weight trajectories, BIA-denoised lean/fat recomposition trends,
 * hydration/glycogen alerts, and estimated TDEE/energy balance over a 30d or 90d window.
 */
export function buildBodyCompositionAnalytics(
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  options: BodyCompositionAnalyticsOptions = {},
): BodyCompositionAnalyticsReport {
  const windowDays = options.windowDays ?? 30;
  const sortedAsc = [...dailyBiometrics].sort((a, b) =>
    a.calendar_date.localeCompare(b.calendar_date),
  );

  let ewma7: number | null = null;
  let ewma14: number | null = null;
  const fatWindow: number[] = [];
  const leanWindow: number[] = [];
  const ewmaHistory: { date: string; ewma7: number; mass: number }[] = [];
  const allPoints: BodyCompositionSeriesPoint[] = [];

  for (const row of sortedAsc) {
    const mass =
      row.body_mass_kg !== null && Number.isFinite(row.body_mass_kg)
        ? row.body_mass_kg
        : null;
    const fatPct =
      row.body_fat_pct !== null && Number.isFinite(row.body_fat_pct)
        ? row.body_fat_pct
        : null;
    const leanMass =
      row.lean_body_mass_kg !== null &&
      row.lean_body_mass_kg !== undefined &&
      Number.isFinite(row.lean_body_mass_kg)
        ? row.lean_body_mass_kg
        : null;
    const waterMass =
      row.body_water_mass_kg !== null &&
      row.body_water_mass_kg !== undefined &&
      Number.isFinite(row.body_water_mass_kg)
        ? row.body_water_mass_kg
        : null;
    const bmrKcal =
      row.bmr_kcal !== null && row.bmr_kcal !== undefined && Number.isFinite(row.bmr_kcal)
        ? row.bmr_kcal
        : null;

    if (mass !== null) {
      ewma7 = ewma7 === null ? mass : mass * LAMBDA_7D + ewma7 * (1 - LAMBDA_7D);
      ewma14 = ewma14 === null ? mass : mass * LAMBDA_14D + ewma14 * (1 - LAMBDA_14D);
      ewmaHistory.push({
        date: row.calendar_date,
        ewma7: roundTo(ewma7, 2),
        mass,
      });
    }

    const fatMassKg =
      mass !== null && fatPct !== null ? roundTo((mass * fatPct) / 100, 2) : null;
    if (fatMassKg !== null) {
      fatWindow.push(fatMassKg);
      if (fatWindow.length > 7) fatWindow.shift();
    }

    if (leanMass !== null) {
      leanWindow.push(leanMass);
      if (leanWindow.length > 7) leanWindow.shift();
    }

    const waterPct =
      waterMass !== null && mass !== null && mass > 0
        ? roundTo((waterMass / mass) * 100, 1)
        : null;

    if (!hasAnyBodyCompMetric(row)) {
      continue;
    }

    allPoints.push({
      calendar_date: row.calendar_date,
      body_mass_kg: mass,
      ewma_7d_kg: ewma7 !== null ? roundTo(ewma7, 2) : null,
      ewma_14d_kg: ewma14 !== null ? roundTo(ewma14, 2) : null,
      body_fat_pct: fatPct,
      fat_mass_kg: fatMassKg,
      fat_mass_7d_kg: fatMassKg !== null ? meanOf(fatWindow, 2) : null,
      lean_body_mass_kg: leanMass,
      lean_mass_7d_kg: leanMass !== null ? meanOf(leanWindow, 2) : null,
      body_water_mass_kg: waterMass,
      body_water_pct: waterPct,
      bmr_kcal: bmrKcal,
    });
  }

  const latestPoint = allPoints[allPoints.length - 1] ?? null;
  const cutoffDate = latestPoint
    ? shiftDateDays(latestPoint.calendar_date, -(windowDays - 1))
    : null;
  const points = cutoffDate
    ? allPoints.filter((p) => p.calendar_date >= cutoffDate)
    : [];

  let weeklyMassRateKg: number | null = null;
  let weeklyMassRatePct: number | null = null;
  const latestEwmaEntry = ewmaHistory[ewmaHistory.length - 1] ?? null;
  if (latestEwmaEntry) {
    const candidates = ewmaHistory.filter((item) => {
      const span = dateDayDiff(item.date, latestEwmaEntry.date);
      return span >= 5 && span <= 21;
    });
    const refEntry = candidates[0] ?? null;
    if (refEntry) {
      const spanDays = dateDayDiff(refEntry.date, latestEwmaEntry.date);
      const deltaKg = latestEwmaEntry.ewma7 - refEntry.ewma7;
      weeklyMassRateKg = roundTo((deltaKg / spanDays) * 7, 2);
      if (refEntry.ewma7 > 0) {
        weeklyMassRatePct = roundTo((weeklyMassRateKg / refEntry.ewma7) * 100, 2);
      }
    }
  }

  const lean7Series = points
    .map((p) => p.lean_mass_7d_kg)
    .filter((v): v is number => v !== null);
  const fat7Series = points
    .map((p) => p.fat_mass_7d_kg)
    .filter((v): v is number => v !== null);

  const leanDeltaKg =
    lean7Series.length >= 4
      ? roundTo(
          (lean7Series[lean7Series.length - 1] ?? 0) - (lean7Series[0] ?? 0),
          2,
        )
      : null;
  const fatDeltaKg =
    fat7Series.length >= 4
      ? roundTo(
          (fat7Series[fat7Series.length - 1] ?? 0) - (fat7Series[0] ?? 0),
          2,
        )
      : null;

  const waterPoints = allPoints.filter(
    (p): p is BodyCompositionSeriesPoint & { body_water_mass_kg: number } =>
      p.body_water_mass_kg !== null,
  );
  const latestWaterPoint = waterPoints[waterPoints.length - 1] ?? null;
  const priorWaterPoints = waterPoints.slice(0, -1).slice(-14);
  const baseline14dWaterKg =
    priorWaterPoints.length >= 3
      ? meanOf(
          priorWaterPoints.map((p) => p.body_water_mass_kg),
          2,
        )
      : meanOf(
          waterPoints.slice(-14).map((p) => p.body_water_mass_kg),
          2,
        );

  const deltaVsBaselinePct =
    latestWaterPoint && baseline14dWaterKg !== null && baseline14dWaterKg > 0
      ? roundTo(
          ((latestWaterPoint.body_water_mass_kg - baseline14dWaterKg) / baseline14dWaterKg) *
            100,
          2,
        )
      : null;

  const priorEwmaEntry =
    ewmaHistory.length >= 2 ? (ewmaHistory[ewmaHistory.length - 2] ?? null) : null;
  const recentMassDropKg =
    latestEwmaEntry && priorEwmaEntry
      ? roundTo(latestEwmaEntry.mass - priorEwmaEntry.ewma7, 2)
      : null;

  const rhrElevated = (options.rhrDeltaVs30dBpm ?? 0) >= 3;
  const hydrationAlert =
    deltaVsBaselinePct !== null &&
    deltaVsBaselinePct <= -1.5 &&
    ((recentMassDropKg !== null && recentMassDropKg <= -0.6) || rhrElevated);

  const bmrValues = allPoints
    .map((p) => p.bmr_kcal)
    .filter((v): v is number => v !== null);
  const latestBmrKcal = bmrValues[bmrValues.length - 1] ?? null;

  const activeKcalValues = sortedAsc
    .map((r) => r.active_kilocalories)
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .slice(-7);
  const avgActiveKcal7d = meanOf(activeKcalValues, 0);

  const estimatedTdeeKcal =
    latestBmrKcal !== null && avgActiveKcal7d !== null
      ? Math.round(latestBmrKcal + avgActiveKcal7d)
      : null;

  const impliedDailyBalanceKcal =
    weeklyMassRateKg !== null ? Math.round((weeklyMassRateKg * 7700) / 7) : null;

  const hrvSuppressed = (options.hrvDeltaVs30dPct ?? 0) <= -12;
  const aggressiveDeficitAlert =
    weeklyMassRatePct !== null && weeklyMassRatePct <= -1.0 && hrvSuppressed;

  const latestEwma7d =
    [...allPoints].reverse().find((p) => p.ewma_7d_kg !== null)?.ewma_7d_kg ?? null;
  const latestEwma14d =
    [...allPoints].reverse().find((p) => p.ewma_14d_kg !== null)?.ewma_14d_kg ?? null;
  const latestBoneMassKg =
    [...sortedAsc]
      .reverse()
      .find((r) => r.bone_mass_kg !== null && r.bone_mass_kg !== undefined && Number.isFinite(r.bone_mass_kg))
      ?.bone_mass_kg ?? null;
  const latestBodyFatPct =
    [...allPoints].reverse().find((p) => p.body_fat_pct !== null)?.body_fat_pct ?? null;

  return {
    windowDays,
    points,
    latestEwma7dKg: latestEwma7d,
    latestEwma14dKg: latestEwma14d,
    latestLean7dKg: lean7Series[lean7Series.length - 1] ?? null,
    latestFatMass7dKg: fat7Series[fat7Series.length - 1] ?? null,
    latestBoneMassKg,
    latestBodyFatPct,
    leanDeltaKg,
    fatDeltaKg,
    hydration: {
      latestWaterKg: latestWaterPoint?.body_water_mass_kg ?? null,
      latestWaterPct: latestWaterPoint?.body_water_pct ?? null,
      baseline14dWaterKg,
      deltaVsBaselinePct,
      recentMassDropKg,
      alert: hydrationAlert,
    },
    energyBalance: {
      latestBmrKcal,
      avgActiveKcal7d,
      estimatedTdeeKcal,
      weeklyMassRateKg,
      weeklyMassRatePct,
      impliedDailyBalanceKcal,
      aggressiveDeficitAlert,
    },
  };
}

/**
 * Resolves the athlete's body mass on `targetDate` using exact date match,
 * otherwise a ±7d rolling mean of nearby weigh-ins, or a profile fallback.
 */
export function resolveBodyMassForDate(
  targetDate: string,
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  fallbackMassKg?: number | null,
): { readonly massKg: number; readonly sourceDate: string | null; readonly isFallback: boolean } | null {
  if (!targetDate) return null;

  let exactMass: number | null = null;
  const nearby: { date: string; mass: number; absDiff: number }[] = [];

  for (const row of dailyBiometrics) {
    if (row.body_mass_kg === null || !Number.isFinite(row.body_mass_kg)) continue;
    if (row.calendar_date === targetDate) {
      exactMass = row.body_mass_kg;
      break;
    }
    const absDiff = Math.abs(dateDayDiff(row.calendar_date, targetDate));
    if (absDiff <= 7) {
      nearby.push({ date: row.calendar_date, mass: row.body_mass_kg, absDiff });
    }
  }

  if (exactMass !== null) {
    return { massKg: roundTo(exactMass, 2), sourceDate: targetDate, isFallback: false };
  }

  if (nearby.length > 0) {
    nearby.sort((a, b) => a.absDiff - b.absDiff || b.date.localeCompare(a.date));
    const avg = meanOf(
      nearby.map((n) => n.mass),
      2,
    );
    if (avg !== null) {
      return {
        massKg: avg,
        sourceDate: nearby[0]?.date ?? null,
        isFallback: false,
      };
    }
  }

  if (
    fallbackMassKg !== null &&
    fallbackMassKg !== undefined &&
    Number.isFinite(fallbackMassKg) &&
    fallbackMassKg >= 20 &&
    fallbackMassKg <= 300
  ) {
    return { massKg: roundTo(fallbackMassKg, 2), sourceDate: null, isFallback: true };
  }

  return null;
}

/**
 * Resolves nearest lean body mass within ±14 days of `targetDate`.
 */
export function resolveLeanMassForDate(
  targetDate: string,
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): number | null {
  if (!targetDate) return null;

  let bestDiff = Number.POSITIVE_INFINITY;
  let bestMass: number | null = null;

  for (const row of dailyBiometrics) {
    const lbm = row.lean_body_mass_kg;
    if (lbm === null || lbm === undefined || !Number.isFinite(lbm)) continue;
    const diff = Math.abs(dateDayDiff(row.calendar_date, targetDate));
    if (diff <= 14 && diff < bestDiff) {
      bestDiff = diff;
      bestMass = lbm;
    }
  }

  return bestMass !== null ? roundTo(bestMass, 2) : null;
}

/**
 * Computes dynamic relative running power (`W/kg`) using the body mass closest to `targetDate`.
 */
export function computeRelativeRunningPower(
  avgPowerWatts: number | null | undefined,
  targetDate: string,
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  fallbackMassKg?: number | null,
): { readonly wattsPerKg: number; readonly massKg: number; readonly sourceDate: string | null } | null {
  if (avgPowerWatts === null || avgPowerWatts === undefined || avgPowerWatts <= 0) {
    return null;
  }
  const resolved = resolveBodyMassForDate(targetDate, dailyBiometrics, fallbackMassKg);
  if (!resolved || resolved.massKg <= 0) return null;

  return {
    wattsPerKg: roundTo(avgPowerWatts / resolved.massKg, 2),
    massKg: resolved.massKg,
    sourceDate: resolved.sourceDate,
  };
}

/**
 * Computes Pearson correlations between non-fallback daily body mass and running
 * Aerobic Efficiency (EF) / VO2Max with an n >= 7 sample-size guard.
 */
export function computeWeightRunningCorrelations(
  workouts: readonly ParsedWorkoutDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): {
  readonly sampleCountEf: number;
  readonly pearsonMassVsEf: number | null;
  readonly sampleCountVo2: number;
  readonly pearsonMassVsVo2: number | null;
} {
  const massXsEf: number[] = [];
  const efYs: number[] = [];

  for (const w of workouts) {
    if (!isRunningWorkout(w)) continue;
    const ef = computeAerobicEfficiencyFactor(w.avg_speed_mps, w.avg_hr_bpm);
    if (ef === null) continue;
    const resolved = resolveBodyMassForDate(w.local_date, dailyBiometrics);
    if (!resolved || resolved.isFallback) continue;
    massXsEf.push(resolved.massKg);
    efYs.push(ef);
  }

  const massXsVo2: number[] = [];
  const vo2Ys: number[] = [];
  for (const row of dailyBiometrics) {
    if (
      row.body_mass_kg !== null &&
      Number.isFinite(row.body_mass_kg) &&
      row.vo2max_running !== null &&
      Number.isFinite(row.vo2max_running)
    ) {
      massXsVo2.push(row.body_mass_kg);
      vo2Ys.push(row.vo2max_running);
    }
  }

  return {
    sampleCountEf: massXsEf.length,
    pearsonMassVsEf:
      massXsEf.length >= WEIGHT_CORRELATION_MIN_SAMPLES
        ? computePearsonCorrelation(massXsEf, efYs)
        : null,
    sampleCountVo2: massXsVo2.length,
    pearsonMassVsVo2:
      massXsVo2.length >= WEIGHT_CORRELATION_MIN_SAMPLES
        ? computePearsonCorrelation(massXsVo2, vo2Ys)
        : null,
  };
}

/**
 * Computes relative strength ratios (`e1RM / BW`, `e1RM / LBM`) and official DOTS score.
 */
export function computeRelativeStrengthMetrics(
  e1rmKg: number,
  bodyMassKg: number | null,
  leanMassKg: number | null,
  sex: "male" | "female" | "unspecified" = "unspecified",
): {
  readonly ratioBodyWeight: number | null;
  readonly ratioLeanMass: number | null;
  readonly dotsScore: number | null;
} {
  if (!Number.isFinite(e1rmKg) || e1rmKg <= 0) {
    return { ratioBodyWeight: null, ratioLeanMass: null, dotsScore: null };
  }

  const ratioBodyWeight =
    bodyMassKg !== null && Number.isFinite(bodyMassKg) && bodyMassKg > 0
      ? roundTo(e1rmKg / bodyMassKg, 2)
      : null;

  const ratioLeanMass =
    leanMassKg !== null && Number.isFinite(leanMassKg) && leanMassKg > 0
      ? roundTo(e1rmKg / leanMassKg, 2)
      : null;

  let dotsScore: number | null = null;
  if (bodyMassKg !== null && Number.isFinite(bodyMassKg) && bodyMassKg > 0) {
    const bw = Math.min(210, Math.max(40, bodyMassKg));
    const coeffs =
      sex === "female"
        ? [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288]
        : [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076];
    const [a, b, c, d, e] = coeffs as [number, number, number, number, number];
    const denom = a * bw ** 4 + b * bw ** 3 + c * bw ** 2 + d * bw + e;
    if (denom > 0) {
      dotsScore = roundTo(e1rmKg * (500 / denom), 1);
    }
  }

  return {
    ratioBodyWeight,
    ratioLeanMass,
    dotsScore,
  };
}
