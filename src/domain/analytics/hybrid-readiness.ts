/**
 * Phase 2 Core Hybrid Analytics Engine (Layer 2: Biometrics & Analytics Domain).
 * Pure, deterministic physiological and neuromuscular modeling:
 * - Normalized Hybrid Strain (0-200) combining cardiovascular TRIMP & lifting volume load
 * - Foster Training Monotony & Weekly Strain
 * - Lift-by-lift e1RM & Volume Load progression curves
 * - Daily Systemic Readiness Score (0-100)
 * - EWMA ACWR (7d:28d) across endurance, strength, and hybrid strain + overload alerts
 */

import {
  computeBanisterTrimp,
  computeEwmaAcwr,
  type EwmaAcwrResult,
} from "@/domain/analytics/workload";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";
import type { HrvStatus } from "@/domain/types/common";

export interface AthletePhysiologyConfig {
  readonly restingHrFallback_bpm?: number;
  readonly maxHr_bpm?: number;
  readonly biologicalSex?: "male" | "female" | "unspecified";
  readonly targetSleepSec?: number;
}

export interface HybridWorkoutLoadBreakdown {
  readonly enduranceTrimp: number;
  readonly strengthStrain: number;
  readonly hybridStrain: number;
}

/**
 * Computes a normalized `0-200` Hybrid Strain Score combining cardiovascular Banister TRIMP
 * with neuromuscular strength strain (scaled against the athlete's 42-day rolling strength
 * Volume Load baseline or fallback session RPE/duration).
 */
export function computeHybridSessionStrain(
  workout: Pick<
    ParsedWorkoutDto,
    "moving_duration_sec" | "avg_hr_bpm" | "total_volume_load_kg" | "total_sets"
  >,
  rolling42dAvgSessionVolumeKg: number | null,
  physiology: AthletePhysiologyConfig = {},
  sessionRpe: number | null = null,
): HybridWorkoutLoadBreakdown {
  const restingHr = physiology.restingHrFallback_bpm ?? 52;
  const maxHr = physiology.maxHr_bpm ?? 190;

  const enduranceTrimp =
    workout.avg_hr_bpm !== null
      ? computeBanisterTrimp({
          duration_sec: workout.moving_duration_sec,
          avg_hr_bpm: workout.avg_hr_bpm,
          resting_hr_bpm: restingHr,
          max_hr_bpm: maxHr,
          biologicalSex: physiology.biologicalSex ?? "unspecified",
        })
      : 0;

  let strengthStrain = 0;
  if (workout.total_volume_load_kg > 0) {
    const baseline =
      rolling42dAvgSessionVolumeKg !== null && rolling42dAvgSessionVolumeKg > 0
        ? rolling42dAvgSessionVolumeKg
        : 3500;
    const relativeLoadRatio = workout.total_volume_load_kg / baseline;
    strengthStrain = Math.min(120, Math.round(relativeLoadRatio * 65 * 100) / 100);
  } else if (workout.total_sets > 0 || sessionRpe !== null) {
    const rpe = sessionRpe ?? 6.5;
    const durationMin = Math.max(10, workout.moving_duration_sec / 60);
    strengthStrain = Math.min(120, Math.round((rpe * durationMin * 0.14) * 100) / 100);
  }

  const combined = Math.min(200, Math.round((enduranceTrimp + strengthStrain) * 100) / 100);

  return {
    enduranceTrimp,
    strengthStrain,
    hybridStrain: combined,
  };
}

export interface LiftProgressionPoint {
  readonly local_date: string;
  readonly peak_e1rm_kg: number;
  readonly max_weight_kg: number;
  readonly session_volume_load_kg: number;
  readonly total_reps: number;
}

export interface LiftProgressionSeries {
  readonly exercise_slug: string;
  readonly latest_e1rm_kg: number;
  readonly best_e1rm_kg: number;
  readonly delta_e1rm_kg: number;
  readonly points: readonly LiftProgressionPoint[];
}

/**
 * Aggregates chronological e1RM and Volume Load progression curves per `exercise_slug`.
 */
export function buildLiftProgressionCurves(
  workouts: readonly Pick<ParsedWorkoutDto, "local_date" | "strength_sets">[],
): LiftProgressionSeries[] {
  const byExercise = new Map<string, Map<string, LiftProgressionPoint>>();

  const sortedWorkouts = [...workouts].sort((a, b) =>
    a.local_date.localeCompare(b.local_date),
  );

  for (const w of sortedWorkouts) {
    for (const s of w.strength_sets) {
      if (s.set_type === "warmup" || s.set_type === "rest" || s.weight_kg <= 0 || s.repetitions <= 0) {
        continue;
      }

      const e1rm = s.estimated_1rm_kg ?? s.weight_kg;
      const setVol = s.repetitions * s.weight_kg;

      let dateMap = byExercise.get(s.exercise_slug);
      if (!dateMap) {
        dateMap = new Map<string, LiftProgressionPoint>();
        byExercise.set(s.exercise_slug, dateMap);
      }

      const prev = dateMap.get(w.local_date);
      if (!prev) {
        dateMap.set(w.local_date, {
          local_date: w.local_date,
          peak_e1rm_kg: Math.round(e1rm * 100) / 100,
          max_weight_kg: s.weight_kg,
          session_volume_load_kg: Math.round(setVol * 100) / 100,
          total_reps: s.repetitions,
        });
      } else {
        dateMap.set(w.local_date, {
          local_date: w.local_date,
          peak_e1rm_kg: Math.max(prev.peak_e1rm_kg, Math.round(e1rm * 100) / 100),
          max_weight_kg: Math.max(prev.max_weight_kg, s.weight_kg),
          session_volume_load_kg:
            Math.round((prev.session_volume_load_kg + setVol) * 100) / 100,
          total_reps: prev.total_reps + s.repetitions,
        });
      }
    }
  }

  const seriesList: LiftProgressionSeries[] = [];
  for (const [slug, dateMap] of byExercise.entries()) {
    const points = [...dateMap.values()].sort((a, b) =>
      a.local_date.localeCompare(b.local_date),
    );
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) continue;

    const best = Math.max(...points.map((p) => p.peak_e1rm_kg));
    seriesList.push({
      exercise_slug: slug,
      latest_e1rm_kg: last.peak_e1rm_kg,
      best_e1rm_kg: Math.round(best * 100) / 100,
      delta_e1rm_kg: Math.round((last.peak_e1rm_kg - first.peak_e1rm_kg) * 100) / 100,
      points,
    });
  }

  return seriesList.sort((a, b) => b.points.length - a.points.length || b.best_e1rm_kg - a.best_e1rm_kg);
}

export interface MonotonyAndStrainResult {
  readonly weeklyLoad: number;
  readonly monotony: number | null;
  readonly strain: number | null;
}

/**
 * Computes Foster Training Monotony (`mean / sd`) and Weekly Strain (`weeklyLoad * monotony`)
 * over a 7-day daily load window.
 */
export function computeTrainingMonotony(dailyLoads7d: readonly number[]): MonotonyAndStrainResult {
  if (dailyLoads7d.length === 0) {
    return { weeklyLoad: 0, monotony: null, strain: null };
  }

  const n = dailyLoads7d.length;
  const total = dailyLoads7d.reduce((acc, v) => acc + Math.max(0, v), 0);
  const mean = total / n;

  if (n < 2 || mean <= 0) {
    return {
      weeklyLoad: Math.round(total * 100) / 100,
      monotony: null,
      strain: null,
    };
  }

  const variance =
    dailyLoads7d.reduce((acc, v) => {
      const diff = Math.max(0, v) - mean;
      return acc + diff * diff;
    }, 0) / n;
  const sd = Math.sqrt(variance);

  if (sd < 0.01) {
    return {
      weeklyLoad: Math.round(total * 100) / 100,
      monotony: null,
      strain: null,
    };
  }

  const monotony = Math.round((mean / sd) * 100) / 100;
  const strain = Math.round(total * monotony * 100) / 100;
  return {
    weeklyLoad: Math.round(total * 100) / 100,
    monotony,
    strain,
  };
}

export interface SystemicReadinessInput {
  readonly hrvToday_ms: number | null;
  readonly hrvHistory60d_ms: readonly number[];
  readonly sleepScore: number | null;
  readonly totalSleepSec: number | null;
  readonly targetSleepSec?: number;
  readonly restingHrToday_bpm: number | null;
  readonly restingHrHistory30d_bpm: readonly number[];
  readonly acwr: number | null;
}

export interface SystemicReadinessResult {
  readonly score: number | null;
  readonly band: "peak" | "ready" | "moderate" | "recover" | "insufficient_data";
  readonly components: {
    readonly hrvComponent: number;
    readonly sleepComponent: number;
    readonly rhrComponent: number;
    readonly loadBalanceComponent: number;
  };
}

function meanAndStdDev(values: readonly number[]): { mean: number; sd: number } | null {
  if (values.length < 3) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return { mean, sd: Math.max(1, Math.sqrt(variance)) };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Computes Daily Systemic Readiness Score (`0-100`) per `ARCHITECTURE.md` Section 5.4:
 * - 35% Overnight HRV z-score vs. 60d rolling baseline
 * - 30% Sleep Score (or sleep duration vs. target)
 * - 20% Resting HR inverse z-score vs. 30d rolling baseline
 * - 15% Prior-day Hybrid Strain / ACWR balance
 */
export function computeSystemicReadinessScore(
  input: SystemicReadinessInput,
): SystemicReadinessResult {
  if (
    input.hrvToday_ms === null &&
    input.sleepScore === null &&
    input.totalSleepSec === null &&
    input.restingHrToday_bpm === null
  ) {
    return {
      score: null,
      band: "insufficient_data",
      components: {
        hrvComponent: 0,
        sleepComponent: 0,
        rhrComponent: 0,
        loadBalanceComponent: 0,
      },
    };
  }

  // 1. HRV component (0..100, neutral 72 when no baseline)
  let hrvNorm = 72;
  if (input.hrvToday_ms !== null) {
    const stats = meanAndStdDev(input.hrvHistory60d_ms);
    if (stats) {
      const z = (input.hrvToday_ms - stats.mean) / stats.sd;
      hrvNorm = clamp(75 + z * 15, 10, 100);
    } else {
      hrvNorm = 75;
    }
  }

  // 2. Sleep component (0..100)
  let sleepNorm = 70;
  if (input.sleepScore !== null) {
    sleepNorm = clamp(input.sleepScore, 0, 100);
  } else if (input.totalSleepSec !== null) {
    const target = input.targetSleepSec ?? 28_800; // 8h default
    sleepNorm = clamp((input.totalSleepSec / target) * 90, 15, 100);
  }

  // 3. Resting HR inverse component (lower RHR vs baseline = higher readiness)
  let rhrNorm = 75;
  if (input.restingHrToday_bpm !== null) {
    const stats = meanAndStdDev(input.restingHrHistory30d_bpm);
    if (stats) {
      const z = (stats.mean - input.restingHrToday_bpm) / stats.sd;
      rhrNorm = clamp(75 + z * 15, 15, 100);
    }
  }

  // 4. Load / ACWR balance component (sweet spot 0.80..1.30 -> 90..100)
  let loadNorm = 85;
  if (input.acwr !== null) {
    if (input.acwr >= 0.8 && input.acwr <= 1.3) {
      loadNorm = 95;
    } else if (input.acwr > 1.3 && input.acwr < 1.5) {
      loadNorm = 65;
    } else if (input.acwr >= 1.5) {
      loadNorm = 30;
    } else {
      loadNorm = 75;
    }
  }

  const weighted =
    hrvNorm * 0.35 + sleepNorm * 0.3 + rhrNorm * 0.2 + loadNorm * 0.15;
  const finalScore = Math.round(clamp(weighted, 0, 100));

  let band: SystemicReadinessResult["band"] = "moderate";
  if (finalScore >= 85) band = "peak";
  else if (finalScore >= 70) band = "ready";
  else if (finalScore < 50) band = "recover";

  return {
    score: finalScore,
    band,
    components: {
      hrvComponent: Math.round(hrvNorm),
      sleepComponent: Math.round(sleepNorm),
      rhrComponent: Math.round(rhrNorm),
      loadBalanceComponent: Math.round(loadNorm),
    },
  };
}

export interface OverloadAlert {
  readonly level: "optimal" | "caution" | "high_risk" | "cold_start";
  readonly code:
    | "INSUFFICIENT_HISTORY"
    | "HIGH_OVERLOAD_RISK"
    | "HRV_SUPPRESSED_CAUTION"
    | "OPTIMAL_ADAPTATION";
  readonly message: string;
}

export function evaluateOverloadRisk(
  acwrResult: EwmaAcwrResult,
  hrvStatus: HrvStatus | null,
  readinessScore: number | null,
): OverloadAlert {
  if (acwrResult.acwr === null || acwrResult.status === "insufficient_history") {
    return {
      level: "cold_start",
      code: "INSUFFICIENT_HISTORY",
      message: "ACWR requires at least 21 days of training history before issuing overload alerts.",
    };
  }

  if (
    acwrResult.acwr >= 1.5 ||
    (acwrResult.acwr >= 1.31 && (hrvStatus === "LOW" || hrvStatus === "POOR"))
  ) {
    return {
      level: "high_risk",
      code: "HIGH_OVERLOAD_RISK",
      message: `High overload risk (ACWR ${acwrResult.acwr}) — prioritize recovery or deload volume.`,
    };
  }

  if (
    acwrResult.acwr > 1.3 ||
    hrvStatus === "UNBALANCED" ||
    (readinessScore !== null && readinessScore < 55)
  ) {
    return {
      level: "caution",
      code: "HRV_SUPPRESSED_CAUTION",
      message: `Elevated strain / recovery caution (ACWR ${acwrResult.acwr}) — monitor HRV and RPE closely.`,
    };
  }

  return {
    level: "optimal",
    code: "OPTIMAL_ADAPTATION",
    message: `Training load is in the adaptive sweet spot (ACWR ${acwrResult.acwr}).`,
  };
}

export interface HybridAnalyticsSnapshot {
  readonly readiness: SystemicReadinessResult;
  readonly acwrEndurance: EwmaAcwrResult;
  readonly acwrStrength: EwmaAcwrResult;
  readonly acwrHybrid: EwmaAcwrResult;
  readonly weeklyMonotony: MonotonyAndStrainResult;
  readonly overloadAlert: OverloadAlert;
  readonly liftProgressions: readonly LiftProgressionSeries[];
  readonly latestWorkoutStrain: HybridWorkoutLoadBreakdown | null;
}

/**
 * Computes the complete Phase 2 hybrid workload, readiness, ACWR, and e1RM snapshot
 * from a tenant's workouts, sleep records, and daily biometrics.
 */
export function buildHybridAnalyticsSnapshot(
  workouts: readonly ParsedWorkoutDto[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  physiology: AthletePhysiologyConfig = {},
): HybridAnalyticsSnapshot {
  const strengthVolumes = workouts
    .filter((w) => w.total_volume_load_kg > 0)
    .map((w) => w.total_volume_load_kg);
  const avgStrengthBaseline =
    strengthVolumes.length > 0
      ? strengthVolumes.reduce((a, b) => a + b, 0) / strengthVolumes.length
      : null;

  const dailyEndurance = new Map<string, number>();
  const dailyStrength = new Map<string, number>();
  const dailyHybrid = new Map<string, number>();

  let latestWorkoutStrain: HybridWorkoutLoadBreakdown | null = null;
  const sortedDesc = [...workouts].sort((a, b) => b.started_at.localeCompare(a.started_at));

  for (let i = 0; i < sortedDesc.length; i++) {
    const w = sortedDesc[i];
    if (!w) continue;
    const breakdown = computeHybridSessionStrain(w, avgStrengthBaseline, physiology);
    if (i === 0) {
      latestWorkoutStrain = breakdown;
    }
    dailyEndurance.set(
      w.local_date,
      (dailyEndurance.get(w.local_date) ?? 0) + breakdown.enduranceTrimp,
    );
    dailyStrength.set(
      w.local_date,
      (dailyStrength.get(w.local_date) ?? 0) + breakdown.strengthStrain,
    );
    dailyHybrid.set(
      w.local_date,
      (dailyHybrid.get(w.local_date) ?? 0) + breakdown.hybridStrain,
    );
  }

  const allDates = Array.from(
    new Set([
      ...dailyHybrid.keys(),
      ...sleepRecords.map((s) => s.calendar_date),
      ...dailyBiometrics.map((b) => b.calendar_date),
    ]),
  ).sort((a, b) => a.localeCompare(b));

  const enduranceSeries = allDates.map((d) => dailyEndurance.get(d) ?? 0);
  const strengthSeries = allDates.map((d) => dailyStrength.get(d) ?? 0);
  const hybridSeries = allDates.map((d) => dailyHybrid.get(d) ?? 0);

  const acwrEndurance = computeEwmaAcwr(enduranceSeries);
  const acwrStrength = computeEwmaAcwr(strengthSeries);
  const acwrHybrid = computeEwmaAcwr(hybridSeries);
  const weeklyMonotony = computeTrainingMonotony(hybridSeries.slice(-7));

  const sortedSleepDesc = [...sleepRecords].sort((a, b) =>
    b.calendar_date.localeCompare(a.calendar_date),
  );
  const sortedBioDesc = [...dailyBiometrics].sort((a, b) =>
    b.calendar_date.localeCompare(a.calendar_date),
  );

  const latestSleep = sortedSleepDesc[0] ?? null;
  const latestBio = sortedBioDesc[0] ?? null;

  const hrvHistory = sortedBioDesc
    .slice(0, 60)
    .map((b) => b.hrv_overnight_avg_ms)
    .filter((v): v is number => v !== null);
  const rhrHistory = sortedBioDesc
    .slice(0, 30)
    .map((b) => b.resting_hr_bpm)
    .filter((v): v is number => v !== null);

  const readiness = computeSystemicReadinessScore({
    hrvToday_ms: latestBio?.hrv_overnight_avg_ms ?? latestSleep?.avg_overnight_hrv_ms ?? null,
    hrvHistory60d_ms: hrvHistory,
    sleepScore: latestSleep?.sleep_score ?? null,
    totalSleepSec: latestSleep?.total_sleep_sec ?? null,
    ...(physiology.targetSleepSec !== undefined
      ? { targetSleepSec: physiology.targetSleepSec }
      : {}),
    restingHrToday_bpm: latestBio?.resting_hr_bpm ?? null,
    restingHrHistory30d_bpm: rhrHistory,
    acwr: acwrHybrid.acwr,
  });

  const overloadAlert = evaluateOverloadRisk(
    acwrHybrid,
    latestBio?.hrv_status ?? null,
    readiness.score,
  );

  return {
    readiness,
    acwrEndurance,
    acwrStrength,
    acwrHybrid,
    weeklyMonotony,
    overloadAlert,
    liftProgressions: buildLiftProgressionCurves(workouts),
    latestWorkoutStrain,
  };
}
