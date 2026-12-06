/**
 * Personal Records & Progression Analytics Engine (Layer 2: Core Biometrics & Analytics Domain).
 * Computes Running distance PRs (1K, 5K, 10K, HM), Best Aerobic Efficiency Factor (EF),
 * Longest Run, and Lifting PRs (e1RM, 3RM, 5RM, Max Load, DOTS, ×BW, ×LBM) with chronological
 * breakthrough progressions and 30-day recency flags.
 */

import {
  computeRelativeStrengthMetrics,
  resolveBodyMassForDate,
  resolveLeanMassForDate,
} from "@/domain/analytics/body-composition-analytics";
import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import { isRunningWorkout } from "@/domain/analytics/running-insights";
import { computeEstimated1RmKg } from "@/domain/analytics/workload";
import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";
import type { BiologicalSex } from "@/server/db/database.types";

export type RunningPrDistanceKey = "1K" | "5K" | "10K" | "HM";

export interface RunningPrProgressionPoint {
  readonly local_date: string;
  readonly workoutHash: string;
  readonly workoutTitle: string | null;
  readonly value: number;
  readonly paceSecPerKm: number | null;
  readonly improvementDelta: number | null;
}

export interface RunningDistancePr {
  readonly key: RunningPrDistanceKey;
  readonly distance_m: number;
  readonly bestTimeSec: number;
  readonly bestPaceSecPerKm: number;
  readonly local_date: string;
  readonly workoutHash: string;
  readonly workoutTitle: string | null;
  readonly isRecentPr30d: boolean;
  readonly previousBestTimeSec: number | null;
  readonly improvementSec: number | null;
  readonly progression: readonly RunningPrProgressionPoint[];
}

export interface RunningScalarPr {
  readonly value: number;
  readonly local_date: string;
  readonly workoutHash: string;
  readonly workoutTitle: string | null;
  readonly isRecentPr30d: boolean;
  readonly improvementDelta: number | null;
  readonly progression: readonly RunningPrProgressionPoint[];
}

export interface RunningPrBoard {
  readonly referenceDate: string | null;
  readonly distances: readonly RunningDistancePr[];
  readonly bestEf: RunningScalarPr | null;
  readonly longestRun: RunningScalarPr | null;
  readonly recentPrCount30d: number;
}

export interface LiftingRmRecord {
  readonly weight_kg: number;
  readonly repetitions: number;
  readonly local_date: string;
  readonly workoutHash: string;
  readonly isRecentPr30d: boolean;
}

export interface LiftingProgressionPoint {
  readonly local_date: string;
  readonly workoutHash: string;
  readonly e1rm_kg: number;
  readonly topSetWeight_kg: number;
  readonly topSetReps: number;
  readonly isNewPr: boolean;
}

export interface LiftingExercisePr {
  readonly exerciseSlug: string;
  readonly totalSessions: number;
  readonly bestE1rm_kg: number;
  readonly bestE1rmDate: string;
  readonly bestE1rmWorkoutHash: string;
  readonly bestE1rmSetLabel: string;
  readonly isE1rmRecentPr30d: boolean;
  readonly e1rmGainKg: number | null;
  readonly maxLoad: LiftingRmRecord | null;
  readonly best3Rm: LiftingRmRecord | null;
  readonly best5Rm: LiftingRmRecord | null;
  readonly ratioBodyWeight: number | null;
  readonly ratioLeanMass: number | null;
  readonly dotsScore: number | null;
  readonly hasRecentPr30d: boolean;
  readonly progression: readonly LiftingProgressionPoint[];
}

export interface LiftingPrBoard {
  readonly referenceDate: string | null;
  readonly exercises: readonly LiftingExercisePr[];
  readonly recentPrCount30d: number;
  readonly topDotsExercise: LiftingExercisePr | null;
}

export interface LiftingPrBoardOptions {
  readonly dailyBiometrics?: readonly ParsedDailyBiometricDto[] | undefined;
  readonly profileBodyMassKg?: number | null | undefined;
  readonly profileSex?: BiologicalSex | undefined;
  readonly referenceDate?: string | undefined;
}

const RUNNING_TARGETS: readonly { key: RunningPrDistanceKey; distance_m: number }[] = [
  { key: "1K", distance_m: 1000 },
  { key: "5K", distance_m: 5000 },
  { key: "10K", distance_m: 10_000 },
  { key: "HM", distance_m: 21_097 },
];

const MS_PER_DAY = 86_400_000;
const MIN_VALID_RUN_SPEED_MPS = 1.65;
const MAX_VALID_RUN_SPEED_MPS = 7.5;

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function isWithin30Days(dateStr: string, refDateStr: string): boolean {
  const dMs = Date.parse(`${dateStr}T00:00:00Z`);
  const rMs = Date.parse(`${refDateStr}T00:00:00Z`);
  const diffDays = (rMs - dMs) / MS_PER_DAY;
  return diffDays >= 0 && diffDays <= 30;
}

function computeBestEffortSecondsInRun(
  workout: ParsedWorkoutDto,
  targetDist_m: number,
): number | null {
  const minThreshold_m = targetDist_m * 0.98;
  let fastestSec: number | null = null;

  // 1. Sliding window across contiguous laps
  const laps = workout.laps;
  for (let i = 0; i < laps.length; i += 1) {
    let cumDist = 0;
    let cumDur = 0;
    for (let j = i; j < laps.length; j += 1) {
      const lap = laps[j];
      if (!lap || lap.duration_sec <= 0) break;
      cumDist += lap.distance_m;
      cumDur += lap.duration_sec;
      if (cumDist >= minThreshold_m) {
        const speedMps = cumDist / cumDur;
        if (speedMps >= MIN_VALID_RUN_SPEED_MPS && speedMps <= MAX_VALID_RUN_SPEED_MPS) {
          const estSec = Math.round(targetDist_m / speedMps);
          if (fastestSec === null || estSec < fastestSec) {
            fastestSec = estSec;
          }
        }
        break;
      }
    }
  }

  // 2. Full-workout summary fallback when laps are absent or incomplete
  if (workout.distance_m >= minThreshold_m && workout.moving_duration_sec > 0) {
    const avgSpeed = workout.distance_m / workout.moving_duration_sec;
    if (avgSpeed >= MIN_VALID_RUN_SPEED_MPS && avgSpeed <= MAX_VALID_RUN_SPEED_MPS) {
      const fullEstSec = Math.round(targetDist_m / avgSpeed);
      if (fastestSec === null || fullEstSec < fastestSec) {
        fastestSec = fullEstSec;
      }
    }
  }

  return fastestSec;
}

/**
 * Builds the Running Personal Records & Progression Board (`1K`, `5K`, `10K`, `HM`,
 * Best Aerobic Efficiency Factor, and Longest Run) across chronologically ordered running workouts.
 */
export function buildRunningPrBoard(
  workouts: readonly ParsedWorkoutDto[],
  referenceDate?: string,
): RunningPrBoard {
  const runs = workouts
    .filter(isRunningWorkout)
    .sort((a, b) => a.local_date.localeCompare(b.local_date));

  const latestRun = runs[runs.length - 1];
  if (!latestRun) {
    return {
      referenceDate: referenceDate ?? null,
      distances: [],
      bestEf: null,
      longestRun: null,
      recentPrCount30d: 0,
    };
  }

  const refDate = referenceDate ?? latestRun.local_date;
  const distances: RunningDistancePr[] = [];

  for (const target of RUNNING_TARGETS) {
    let bestTimeSec: number | null = null;
    let previousBestTimeSec: number | null = null;
    let bestRun: ParsedWorkoutDto | null = null;
    const progression: RunningPrProgressionPoint[] = [];

    for (const run of runs) {
      const effortSec = computeBestEffortSecondsInRun(run, target.distance_m);
      if (effortSec === null) continue;

      if (bestTimeSec === null || effortSec < bestTimeSec) {
        const prev = bestTimeSec;
        previousBestTimeSec = prev;
        bestTimeSec = effortSec;
        bestRun = run;
        const paceSecPerKm = Math.round(effortSec / (target.distance_m / 1000));
        progression.push({
          local_date: run.local_date,
          workoutHash: run.source_file_hash,
          workoutTitle: run.title,
          value: effortSec,
          paceSecPerKm,
          improvementDelta: prev !== null ? effortSec - prev : null,
        });
      }
    }

    if (bestTimeSec !== null && bestRun !== null) {
      const paceSecPerKm = Math.round(bestTimeSec / (target.distance_m / 1000));
      distances.push({
        key: target.key,
        distance_m: target.distance_m,
        bestTimeSec,
        bestPaceSecPerKm: paceSecPerKm,
        local_date: bestRun.local_date,
        workoutHash: bestRun.source_file_hash,
        workoutTitle: bestRun.title,
        isRecentPr30d: isWithin30Days(bestRun.local_date, refDate),
        previousBestTimeSec,
        improvementSec:
          previousBestTimeSec !== null ? bestTimeSec - previousBestTimeSec : null,
        progression,
      });
    }
  }

  // Best Aerobic Efficiency Factor (runs >= 20 min with valid speed & HR)
  let bestEfVal: number | null = null;
  let bestEfPrev: number | null = null;
  let bestEfRun: ParsedWorkoutDto | null = null;
  const efProg: RunningPrProgressionPoint[] = [];

  // Longest run (>= 1 km)
  let longestKm: number | null = null;
  let longestPrevKm: number | null = null;
  let longestRunObj: ParsedWorkoutDto | null = null;
  const longestProg: RunningPrProgressionPoint[] = [];

  for (const run of runs) {
    if (run.moving_duration_sec >= 1200) {
      const ef = computeAerobicEfficiencyFactor(run.avg_speed_mps, run.avg_hr_bpm);
      if (ef !== null && (bestEfVal === null || ef > bestEfVal)) {
        bestEfPrev = bestEfVal;
        bestEfVal = ef;
        bestEfRun = run;
        efProg.push({
          local_date: run.local_date,
          workoutHash: run.source_file_hash,
          workoutTitle: run.title,
          value: ef,
          paceSecPerKm: null,
          improvementDelta: bestEfPrev !== null ? roundTo(ef - bestEfPrev, 3) : null,
        });
      }
    }

    if (run.distance_m >= 1000) {
      const km = roundTo(run.distance_m / 1000, 2);
      if (longestKm === null || km > longestKm) {
        longestPrevKm = longestKm;
        longestKm = km;
        longestRunObj = run;
        longestProg.push({
          local_date: run.local_date,
          workoutHash: run.source_file_hash,
          workoutTitle: run.title,
          value: km,
          paceSecPerKm: null,
          improvementDelta: longestPrevKm !== null ? roundTo(km - longestPrevKm, 2) : null,
        });
      }
    }
  }

  const bestEf: RunningScalarPr | null =
    bestEfVal !== null && bestEfRun !== null
      ? {
          value: bestEfVal,
          local_date: bestEfRun.local_date,
          workoutHash: bestEfRun.source_file_hash,
          workoutTitle: bestEfRun.title,
          isRecentPr30d: isWithin30Days(bestEfRun.local_date, refDate),
          improvementDelta: bestEfPrev !== null ? roundTo(bestEfVal - bestEfPrev, 3) : null,
          progression: efProg,
        }
      : null;

  const longestRun: RunningScalarPr | null =
    longestKm !== null && longestRunObj !== null
      ? {
          value: longestKm,
          local_date: longestRunObj.local_date,
          workoutHash: longestRunObj.source_file_hash,
          workoutTitle: longestRunObj.title,
          isRecentPr30d: isWithin30Days(longestRunObj.local_date, refDate),
          improvementDelta: longestPrevKm !== null ? roundTo(longestKm - longestPrevKm, 2) : null,
          progression: longestProg,
        }
      : null;

  const recentPrCount30d =
    distances.filter((d) => d.isRecentPr30d).length +
    (bestEf?.isRecentPr30d ? 1 : 0) +
    (longestRun?.isRecentPr30d ? 1 : 0);

  return {
    referenceDate: refDate,
    distances,
    bestEf,
    longestRun,
    recentPrCount30d,
  };
}

/**
 * Builds the Lifting Personal Records & Progression Board (`e1RM`, `Max Load`, `3RM`, `5RM`,
 * `DOTS`, `×BW`, `×LBM`) grouped by canonical exercise slug in chronological order.
 */
export function buildLiftingPrBoard(
  workouts: readonly ParsedWorkoutDto[],
  options: LiftingPrBoardOptions = {},
): LiftingPrBoard {
  const dailyBiometrics = options.dailyBiometrics ?? [];
  const profileBodyMassKg = options.profileBodyMassKg ?? null;
  const profileSex = options.profileSex ?? "unspecified";

  const strengthWorkouts = workouts
    .filter((w) => w.strength_sets.length > 0)
    .sort((a, b) => a.local_date.localeCompare(b.local_date));

  const latestLift = strengthWorkouts[strengthWorkouts.length - 1];
  if (!latestLift) {
    return {
      referenceDate: options.referenceDate ?? null,
      exercises: [],
      recentPrCount30d: 0,
      topDotsExercise: null,
    };
  }

  const refDate = options.referenceDate ?? latestLift.local_date;

  interface DailySetSummary {
    local_date: string;
    workoutHash: string;
    dayE1rm: number;
    dayTopWeight: number;
    dayTopReps: number;
    dayMaxLoad: { weight_kg: number; repetitions: number } | null;
    day3Rm: { weight_kg: number; repetitions: number } | null;
    day5Rm: { weight_kg: number; repetitions: number } | null;
  }

  const bySlug = new Map<string, DailySetSummary[]>();

  for (const w of strengthWorkouts) {
    const byDayInWorkout = new Map<string, DailySetSummary>();

    for (const s of w.strength_sets) {
      if (s.set_type === "warmup" || s.weight_kg <= 0 || s.repetitions <= 0) {
        continue;
      }
      const e1rm =
        s.estimated_1rm_kg ?? computeEstimated1RmKg(s.weight_kg, s.repetitions);
      if (e1rm === null) continue;

      const existing = byDayInWorkout.get(s.exercise_slug);
      const entry: DailySetSummary = existing ?? {
        local_date: w.local_date,
        workoutHash: w.source_file_hash,
        dayE1rm: 0,
        dayTopWeight: 0,
        dayTopReps: 0,
        dayMaxLoad: null,
        day3Rm: null,
        day5Rm: null,
      };

      if (e1rm > entry.dayE1rm) {
        entry.dayE1rm = e1rm;
        entry.dayTopWeight = s.weight_kg;
        entry.dayTopReps = s.repetitions;
      }
      if (!entry.dayMaxLoad || s.weight_kg > entry.dayMaxLoad.weight_kg) {
        entry.dayMaxLoad = { weight_kg: s.weight_kg, repetitions: s.repetitions };
      }
      if (s.repetitions >= 3 && (!entry.day3Rm || s.weight_kg > entry.day3Rm.weight_kg)) {
        entry.day3Rm = { weight_kg: s.weight_kg, repetitions: s.repetitions };
      }
      if (s.repetitions >= 5 && (!entry.day5Rm || s.weight_kg > entry.day5Rm.weight_kg)) {
        entry.day5Rm = { weight_kg: s.weight_kg, repetitions: s.repetitions };
      }

      byDayInWorkout.set(s.exercise_slug, entry);
    }

    for (const [slug, summary] of byDayInWorkout.entries()) {
      const list = bySlug.get(slug) ?? [];
      list.push(summary);
      bySlug.set(slug, list);
    }
  }

  const exercises: LiftingExercisePr[] = [];

  for (const [slug, sessions] of bySlug.entries()) {
    let bestE1rmKg = 0;
    let bestE1rmDate = sessions[0]?.local_date ?? refDate;
    let bestE1rmHash = sessions[0]?.workoutHash ?? "";
    let bestE1rmSetLabel = "";
    let maxLoad: LiftingRmRecord | null = null;
    let best3Rm: LiftingRmRecord | null = null;
    let best5Rm: LiftingRmRecord | null = null;
    const progression: LiftingProgressionPoint[] = [];

    for (const sess of sessions) {
      const isNewPr = sess.dayE1rm > bestE1rmKg;
      if (isNewPr) {
        bestE1rmKg = roundTo(sess.dayE1rm, 1);
        bestE1rmDate = sess.local_date;
        bestE1rmHash = sess.workoutHash;
        bestE1rmSetLabel = `${sess.dayTopWeight}kg × ${sess.dayTopReps}`;
      }

      progression.push({
        local_date: sess.local_date,
        workoutHash: sess.workoutHash,
        e1rm_kg: roundTo(sess.dayE1rm, 1),
        topSetWeight_kg: sess.dayTopWeight,
        topSetReps: sess.dayTopReps,
        isNewPr,
      });

      if (sess.dayMaxLoad && (!maxLoad || sess.dayMaxLoad.weight_kg > maxLoad.weight_kg)) {
        maxLoad = {
          weight_kg: sess.dayMaxLoad.weight_kg,
          repetitions: sess.dayMaxLoad.repetitions,
          local_date: sess.local_date,
          workoutHash: sess.workoutHash,
          isRecentPr30d: isWithin30Days(sess.local_date, refDate),
        };
      }
      if (sess.day3Rm && (!best3Rm || sess.day3Rm.weight_kg > best3Rm.weight_kg)) {
        best3Rm = {
          weight_kg: sess.day3Rm.weight_kg,
          repetitions: sess.day3Rm.repetitions,
          local_date: sess.local_date,
          workoutHash: sess.workoutHash,
          isRecentPr30d: isWithin30Days(sess.local_date, refDate),
        };
      }
      if (sess.day5Rm && (!best5Rm || sess.day5Rm.weight_kg > best5Rm.weight_kg)) {
        best5Rm = {
          weight_kg: sess.day5Rm.weight_kg,
          repetitions: sess.day5Rm.repetitions,
          local_date: sess.local_date,
          workoutHash: sess.workoutHash,
          isRecentPr30d: isWithin30Days(sess.local_date, refDate),
        };
      }
    }

    const firstE1rm = progression[0]?.e1rm_kg ?? bestE1rmKg;
    const e1rmGainKg =
      progression.length >= 2 ? roundTo(bestE1rmKg - firstE1rm, 1) : null;

    const resolvedBw =
      resolveBodyMassForDate(bestE1rmDate, dailyBiometrics, profileBodyMassKg)?.massKg ??
      null;
    const resolvedLbm = resolveLeanMassForDate(bestE1rmDate, dailyBiometrics);
    const rel = computeRelativeStrengthMetrics(
      bestE1rmKg,
      resolvedBw,
      resolvedLbm,
      profileSex,
    );

    const isE1rmRecentPr30d = isWithin30Days(bestE1rmDate, refDate);
    const hasRecentPr30d =
      isE1rmRecentPr30d ||
      Boolean(maxLoad?.isRecentPr30d) ||
      Boolean(best3Rm?.isRecentPr30d) ||
      Boolean(best5Rm?.isRecentPr30d);

    exercises.push({
      exerciseSlug: slug,
      totalSessions: sessions.length,
      bestE1rm_kg: bestE1rmKg,
      bestE1rmDate,
      bestE1rmWorkoutHash: bestE1rmHash,
      bestE1rmSetLabel,
      isE1rmRecentPr30d,
      e1rmGainKg,
      maxLoad,
      best3Rm,
      best5Rm,
      ratioBodyWeight: rel.ratioBodyWeight,
      ratioLeanMass: rel.ratioLeanMass,
      dotsScore: rel.dotsScore,
      hasRecentPr30d,
      progression,
    });
  }

  exercises.sort(
    (a, b) => b.totalSessions - a.totalSessions || b.bestE1rm_kg - a.bestE1rm_kg,
  );

  let topDotsExercise: LiftingExercisePr | null = null;
  for (const ex of exercises) {
    if (
      ex.dotsScore !== null &&
      (topDotsExercise === null ||
        ex.dotsScore > (topDotsExercise.dotsScore ?? 0))
    ) {
      topDotsExercise = ex;
    }
  }

  return {
    referenceDate: refDate,
    exercises,
    recentPrCount30d: exercises.filter((e) => e.hasRecentPr30d).length,
    topDotsExercise,
  };
}
