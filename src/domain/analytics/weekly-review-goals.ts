/**
 * Pure Weekly Review (Mon–Sun) & Active Training Goal Coordinator Engine
 * (Layer 2: Core Biometrics & Analytics Domain).
 */

import { z } from "zod";
import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import type { RacePredictionsSummary } from "@/domain/analytics/running-advanced";
import { isRunningWorkout } from "@/domain/analytics/running-insights";
import { computeBanisterTrimp } from "@/domain/analytics/workload";
import {
  CalendarDateSchema,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export const TrainingGoalPlanSourceSchema = z.enum(["kiprun", "garmin", "custom"]);
export type TrainingGoalPlanSource = z.infer<typeof TrainingGoalPlanSourceSchema>;

export const TrainingGoalTypeSchema = z.enum(["race", "time_trial", "vma_test"]);
export type TrainingGoalType = z.infer<typeof TrainingGoalTypeSchema>;

export const TrainingGoalStatusSchema = z.enum(["active", "completed", "archived"]);
export type TrainingGoalStatus = z.infer<typeof TrainingGoalStatusSchema>;

export const TrainingGoalDtoSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(100),
  plan_source: TrainingGoalPlanSourceSchema,
  goal_type: TrainingGoalTypeSchema,
  distance_m: z.number().int().min(400).max(100_000),
  target_time_sec: z.number().int().min(60).max(36_000).nullable(),
  target_date: CalendarDateSchema,
  status: TrainingGoalStatusSchema,
  notes: z.string().nullable(),
});
export type TrainingGoalDto = z.infer<typeof TrainingGoalDtoSchema>;

export const TrainingGoalInputSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    plan_source: TrainingGoalPlanSourceSchema.default("kiprun"),
    goal_type: TrainingGoalTypeSchema.default("race"),
    distance_m: z.number().int().min(400).max(100_000),
    target_time_sec: z.number().int().min(60).max(36_000).nullable().optional(),
    target_date: CalendarDateSchema,
    status: TrainingGoalStatusSchema.default("active"),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const TrainingGoalUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    plan_source: TrainingGoalPlanSourceSchema.optional(),
    goal_type: TrainingGoalTypeSchema.optional(),
    distance_m: z.number().int().min(400).max(100_000).optional(),
    target_time_sec: z.number().int().min(60).max(36_000).nullable().optional(),
    target_date: CalendarDateSchema.optional(),
    status: TrainingGoalStatusSchema.optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export interface WeeklyReviewDeltas {
  readonly runDistanceDeltaPct: number | null;
  readonly trimpDeltaPct: number | null;
  readonly strengthVolumeDeltaPct: number | null;
  readonly hrvDeltaPct: number | null;
  readonly sleepDeltaMin: number | null;
  readonly weightDeltaKg: number | null;
}

export interface WeeklyReviewSummary {
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly workoutCount: number;
  readonly runCount: number;
  readonly runDistanceKm: number;
  readonly runDurationSec: number;
  readonly avgRunEf: number | null;
  readonly polarizedLowPct: number | null;
  readonly polarizedModPct: number | null;
  readonly polarizedHighPct: number | null;
  readonly liftingCount: number;
  readonly strengthVolumeKg: number;
  readonly strengthSets: number;
  readonly totalTrimp: number;
  readonly sleepNightsCount: number;
  readonly avgSleepSec: number | null;
  readonly avgSleepScore: number | null;
  readonly avgHrvMs: number | null;
  readonly avgRhrBpm: number | null;
  readonly avgBodyBatteryWake: number | null;
  readonly avgBodyMassKg: number | null;
  readonly vsPrevWeek: WeeklyReviewDeltas;
}

export type GoalCyclePhase =
  | "base"
  | "build"
  | "peak"
  | "taper"
  | "race_day"
  | "completed_due";

export type GoalReadinessStatus =
  | "on_track"
  | "within_reach"
  | "stretch"
  | "unprojected";

export interface GarminRacePredictionSnapshot {
  readonly pred5kSec: number | null;
  readonly pred10kSec: number | null;
  readonly predHalfSec: number | null;
  readonly predMarathonSec: number | null;
}

export interface ActiveGoalEvaluation {
  readonly goal: TrainingGoalDto;
  readonly daysRemaining: number;
  readonly weeksRemaining: number;
  readonly phase: GoalCyclePhase;
  readonly targetPaceSecPerKm: number | null;
  readonly projectedTimeSec: number | null;
  readonly projectedPaceSecPerKm: number | null;
  readonly projectionSource: "benchmark_riegel" | "garmin_prediction" | null;
  readonly gapTimeSec: number | null;
  readonly gapPaceSecPerKm: number | null;
  readonly readinessStatus: GoalReadinessStatus;
  readonly taperGuardrailActive: boolean;
}

const MS_PER_DAY = 86_400_000;
const RIEGEL_EXPONENT = 1.06;

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function meanOf(values: readonly number[], decimals = 1): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return roundTo(total / values.length, decimals);
}

function parseUtcDateMs(isoDate: string): number {
  return Date.parse(`${isoDate}T00:00:00Z`);
}

function formatUtcIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function shiftUtcDateDays(isoDate: string, deltaDays: number): string {
  return formatUtcIsoDate(parseUtcDateMs(isoDate) + deltaDays * MS_PER_DAY);
}

/**
 * Returns the ISO Monday (`YYYY-MM-DD`) of the Monday–Sunday week containing `isoDate`.
 */
export function getIsoMondayDate(isoDate: string): string {
  const ms = parseUtcDateMs(isoDate);
  const utcDay = new Date(ms).getUTCDay();
  const offsetFromMonday = (utcDay + 6) % 7;
  return formatUtcIsoDate(ms - offsetFromMonday * MS_PER_DAY);
}

function dateDiffDays(fromDate: string, toDate: string): number {
  return Math.round((parseUtcDateMs(toDate) - parseUtcDateMs(fromDate)) / MS_PER_DAY);
}

function computeDeltaPct(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null;
  return roundTo(((current - previous) / previous) * 100, 1);
}

/**
 * Aggregates workouts, sleep nights, and daily biometrics into consecutive
 * Monday–Sunday (`Mon–Sun`) weekly reviews with week-over-week deltas, newest first.
 */
export function buildWeeklyReviews(
  workouts: readonly (ParsedWorkoutDto & { readonly trimp_banister?: number | null })[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  options?: { readonly maxWeeks?: number; readonly referenceDate?: string },
): WeeklyReviewSummary[] {
  const maxWeeks = Math.max(1, Math.min(26, options?.maxWeeks ?? 8));

  const allDates: string[] = [];
  for (const w of workouts) {
    if (CalendarDateSchema.safeParse(w.local_date).success) allDates.push(w.local_date);
  }
  for (const s of sleepRecords) {
    if (CalendarDateSchema.safeParse(s.calendar_date).success) allDates.push(s.calendar_date);
  }
  for (const b of dailyBiometrics) {
    if (CalendarDateSchema.safeParse(b.calendar_date).success) allDates.push(b.calendar_date);
  }

  if (allDates.length === 0) {
    return [];
  }

  allDates.sort();
  const latestDataDate = allDates[allDates.length - 1] ?? "";
  const anchorDate =
    options?.referenceDate && CalendarDateSchema.safeParse(options.referenceDate).success
      ? options.referenceDate
      : latestDataDate;
  const anchorMonday = getIsoMondayDate(anchorDate);

  interface Bucket {
    workouts: (ParsedWorkoutDto & { readonly trimp_banister?: number | null })[];
    sleep: ParsedSleepRecordDto[];
    bios: ParsedDailyBiometricDto[];
  }

  const buckets = new Map<string, Bucket>();
  const ensureBucket = (monday: string): Bucket => {
    const existing = buckets.get(monday);
    if (existing) return existing;
    const created: Bucket = { workouts: [], sleep: [], bios: [] };
    buckets.set(monday, created);
    return created;
  };

  for (const w of workouts) {
    if (!CalendarDateSchema.safeParse(w.local_date).success) continue;
    ensureBucket(getIsoMondayDate(w.local_date)).workouts.push(w);
  }
  for (const s of sleepRecords) {
    if (!CalendarDateSchema.safeParse(s.calendar_date).success) continue;
    ensureBucket(getIsoMondayDate(s.calendar_date)).sleep.push(s);
  }
  for (const b of dailyBiometrics) {
    if (!CalendarDateSchema.safeParse(b.calendar_date).success) continue;
    ensureBucket(getIsoMondayDate(b.calendar_date)).bios.push(b);
  }

  // Build maxWeeks + 1 chronologically oldest -> newest so the oldest returned week still has week-over-week deltas when prior data exists
  const windowMondaysAsc: string[] = [];
  for (let i = maxWeeks; i >= 0; i -= 1) {
    windowMondaysAsc.push(shiftUtcDateDays(anchorMonday, -i * 7));
  }

  const rawSummaries: Omit<WeeklyReviewSummary, "vsPrevWeek">[] = [];
  for (const monday of windowMondaysAsc) {
    const b = buckets.get(monday);
    const hasActivity =
      b !== undefined &&
      (b.workouts.length > 0 || b.sleep.length > 0 || b.bios.length > 0);
    if (!hasActivity) {
      rawSummaries.push({
        weekStart: monday,
        weekEnd: shiftUtcDateDays(monday, 6),
        workoutCount: 0,
        runCount: 0,
        runDistanceKm: 0,
        runDurationSec: 0,
        avgRunEf: null,
        polarizedLowPct: null,
        polarizedModPct: null,
        polarizedHighPct: null,
        liftingCount: 0,
        strengthVolumeKg: 0,
        strengthSets: 0,
        totalTrimp: 0,
        sleepNightsCount: 0,
        avgSleepSec: null,
        avgSleepScore: null,
        avgHrvMs: null,
        avgRhrBpm: null,
        avgBodyBatteryWake: null,
        avgBodyMassKg: null,
      });
      continue;
    }

    let runCount = 0;
    let runDistM = 0;
    let runDurSec = 0;
    const runEfs: number[] = [];
    let zLowSec = 0;
    let zModSec = 0;
    let zHighSec = 0;
    let liftingCount = 0;
    let strengthVol = 0;
    let strengthSets = 0;
    let totalTrimp = 0;

    for (const w of b.workouts) {
      const trimpVal =
        w.trimp_banister !== null &&
        w.trimp_banister !== undefined &&
        Number.isFinite(w.trimp_banister)
          ? w.trimp_banister
          : w.avg_hr_bpm !== null
            ? computeBanisterTrimp({
                duration_sec: w.moving_duration_sec,
                avg_hr_bpm: w.avg_hr_bpm,
                resting_hr_bpm: 52,
                max_hr_bpm: 190,
                biologicalSex: "unspecified",
              })
            : 0;
      totalTrimp += trimpVal;

      if (isRunningWorkout(w)) {
        runCount += 1;
        runDistM += w.distance_m;
        runDurSec += w.moving_duration_sec;
        const ef = computeAerobicEfficiencyFactor(w.avg_speed_mps, w.avg_hr_bpm);
        if (ef !== null) runEfs.push(ef);
        zLowSec += w.hr_zone_seconds.z1 + w.hr_zone_seconds.z2;
        zModSec += w.hr_zone_seconds.z3;
        zHighSec += w.hr_zone_seconds.z4 + w.hr_zone_seconds.z5;
      }

      if (w.strength_sets.length > 0 || w.total_sets > 0) {
        liftingCount += 1;
        strengthVol += w.total_volume_load_kg;
        strengthSets += w.total_sets;
      }
    }

    const totalZoneSec = zLowSec + zModSec + zHighSec;
    const polarizedLowPct =
      totalZoneSec > 0 ? roundTo((zLowSec / totalZoneSec) * 100, 1) : null;
    const polarizedModPct =
      totalZoneSec > 0 ? roundTo((zModSec / totalZoneSec) * 100, 1) : null;
    const polarizedHighPct =
      totalZoneSec > 0 ? roundTo((zHighSec / totalZoneSec) * 100, 1) : null;

    const sleepDurs = b.sleep.map((s) => s.total_sleep_sec).filter((v) => v > 0);
    const sleepScores = b.sleep
      .map((s) => s.sleep_score)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const hrvVals: number[] = [];
    const hrvDatesSeen = new Set<string>();
    for (const bio of b.bios) {
      if (bio.hrv_overnight_avg_ms !== null && Number.isFinite(bio.hrv_overnight_avg_ms)) {
        hrvVals.push(bio.hrv_overnight_avg_ms);
        hrvDatesSeen.add(bio.calendar_date);
      }
    }
    for (const s of b.sleep) {
      if (
        !hrvDatesSeen.has(s.calendar_date) &&
        s.avg_overnight_hrv_ms !== null &&
        Number.isFinite(s.avg_overnight_hrv_ms)
      ) {
        hrvVals.push(s.avg_overnight_hrv_ms);
      }
    }

    const rhrVals = b.bios
      .map((row) => row.resting_hr_bpm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const bbVals = b.bios
      .map((row) => row.body_battery_wake)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const massVals = b.bios
      .map((row) => row.body_mass_kg)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const avgSleepSecRaw = meanOf(sleepDurs, 0);

    rawSummaries.push({
      weekStart: monday,
      weekEnd: shiftUtcDateDays(monday, 6),
      workoutCount: b.workouts.length,
      runCount,
      runDistanceKm: roundTo(runDistM / 1000, 2),
      runDurationSec: Math.round(runDurSec),
      avgRunEf: meanOf(runEfs, 3),
      polarizedLowPct,
      polarizedModPct,
      polarizedHighPct,
      liftingCount,
      strengthVolumeKg: Math.round(strengthVol),
      strengthSets,
      totalTrimp: Math.round(totalTrimp),
      sleepNightsCount: b.sleep.length,
      avgSleepSec: avgSleepSecRaw,
      avgSleepScore: meanOf(sleepScores, 0),
      avgHrvMs: meanOf(hrvVals, 1),
      avgRhrBpm: meanOf(rhrVals, 1),
      avgBodyBatteryWake: meanOf(bbVals, 0),
      avgBodyMassKg: meanOf(massVals, 2),
    });
  }

  const withDeltas: WeeklyReviewSummary[] = [];
  for (let i = 1; i < rawSummaries.length; i += 1) {
    const curr = rawSummaries[i];
    const prev = rawSummaries[i - 1];
    if (!curr || !prev) continue;

    const sleepDeltaMin =
      curr.avgSleepSec !== null && prev.avgSleepSec !== null
        ? Math.round((curr.avgSleepSec - prev.avgSleepSec) / 60)
        : null;
    const weightDeltaKg =
      curr.avgBodyMassKg !== null && prev.avgBodyMassKg !== null
        ? roundTo(curr.avgBodyMassKg - prev.avgBodyMassKg, 2)
        : null;

    withDeltas.push({
      ...curr,
      vsPrevWeek: {
        runDistanceDeltaPct: computeDeltaPct(curr.runDistanceKm, prev.runDistanceKm),
        trimpDeltaPct: computeDeltaPct(curr.totalTrimp, prev.totalTrimp),
        strengthVolumeDeltaPct: computeDeltaPct(curr.strengthVolumeKg, prev.strengthVolumeKg),
        hrvDeltaPct: computeDeltaPct(curr.avgHrvMs, prev.avgHrvMs),
        sleepDeltaMin,
        weightDeltaKg,
      },
    });
  }

  // Trim leading empty padding weeks so UI shows meaningful weeks up to latest activity
  const populated = withDeltas.filter(
    (w) =>
      w.workoutCount > 0 ||
      w.sleepNightsCount > 0 ||
      w.avgHrvMs !== null ||
      w.avgRhrBpm !== null ||
      w.avgBodyMassKg !== null,
  );

  return populated.reverse();
}

function pickProjectedBase(
  goalDistanceKm: number,
  racePredictions: RacePredictionsSummary | null,
  garminPreds: GarminRacePredictionSnapshot | null,
): {
  baseKm: number;
  baseSec: number;
  source: "benchmark_riegel" | "garmin_prediction";
} | null {
  if (racePredictions && racePredictions.predictions.length > 0) {
    let closest = racePredictions.predictions[0] ?? null;
    let bestDiff = closest ? Math.abs(closest.distanceKm - goalDistanceKm) : Number.POSITIVE_INFINITY;
    for (const p of racePredictions.predictions) {
      const diff = Math.abs(p.distanceKm - goalDistanceKm);
      if (diff < bestDiff) {
        bestDiff = diff;
        closest = p;
      }
    }
    if (closest && closest.predictedTimeSec > 0) {
      return {
        baseKm: closest.distanceKm,
        baseSec: closest.predictedTimeSec,
        source: "benchmark_riegel",
      };
    }
  }

  if (garminPreds) {
    const candidates: { km: number; sec: number | null }[] = [
      { km: 5, sec: garminPreds.pred5kSec },
      { km: 10, sec: garminPreds.pred10kSec },
      { km: 21.0975, sec: garminPreds.predHalfSec },
      { km: 42.195, sec: garminPreds.predMarathonSec },
    ];
    const valid = candidates.filter(
      (c): c is { km: number; sec: number } =>
        c.sec !== null && Number.isFinite(c.sec) && c.sec > 0,
    );
    if (valid.length > 0) {
      valid.sort((a, b) => Math.abs(a.km - goalDistanceKm) - Math.abs(b.km - goalDistanceKm));
      const best = valid[0];
      if (best) {
        return { baseKm: best.km, baseSec: best.sec, source: "garmin_prediction" };
      }
    }
  }

  return null;
}

function classifyGoalPhase(daysRemaining: number): GoalCyclePhase {
  if (daysRemaining < 0) return "completed_due";
  if (daysRemaining === 0) return "race_day";
  if (daysRemaining <= 14) return "taper";
  if (daysRemaining <= 35) return "peak";
  if (daysRemaining <= 70) return "build";
  return "base";
}

/**
 * Evaluates the athlete's active training goal (e.g., a Kiprun Pacer race or VMA test)
 * against current physiological race projections, computing countdown, cycle phase,
 * target-vs-projected pace gap, and taper readiness guardrails.
 */
export function evaluateActiveTrainingGoal(
  goals: readonly TrainingGoalDto[],
  racePredictions: RacePredictionsSummary | null,
  garminPreds: GarminRacePredictionSnapshot | null,
  referenceDate: string,
): ActiveGoalEvaluation | null {
  const activeGoals = goals.filter((g) => g.status === "active");
  if (activeGoals.length === 0) return null;

  const upcoming = activeGoals
    .filter((g) => g.target_date >= referenceDate)
    .sort((a, b) => a.target_date.localeCompare(b.target_date));
  const pastActive = activeGoals
    .filter((g) => g.target_date < referenceDate)
    .sort((a, b) => b.target_date.localeCompare(a.target_date));

  const primaryGoal = upcoming[0] ?? pastActive[0] ?? null;
  if (!primaryGoal) return null;

  const daysRemaining = dateDiffDays(referenceDate, primaryGoal.target_date);
  const weeksRemaining = roundTo(Math.max(0, daysRemaining) / 7, 1);
  const phase = classifyGoalPhase(daysRemaining);

  const distanceKm = primaryGoal.distance_m / 1000;
  const targetPaceSecPerKm =
    primaryGoal.target_time_sec !== null && distanceKm > 0
      ? Math.round(primaryGoal.target_time_sec / distanceKm)
      : null;

  const base = pickProjectedBase(distanceKm, racePredictions, garminPreds);
  let projectedTimeSec: number | null = null;
  let projectedPaceSecPerKm: number | null = null;
  let projectionSource: ActiveGoalEvaluation["projectionSource"] = null;

  if (base && distanceKm > 0) {
    projectedTimeSec = Math.round(
      base.baseSec * (distanceKm / base.baseKm) ** RIEGEL_EXPONENT,
    );
    projectedPaceSecPerKm = Math.round(projectedTimeSec / distanceKm);
    projectionSource = base.source;
  }

  const gapTimeSec =
    projectedTimeSec !== null && primaryGoal.target_time_sec !== null
      ? projectedTimeSec - primaryGoal.target_time_sec
      : null;
  const gapPaceSecPerKm =
    projectedPaceSecPerKm !== null && targetPaceSecPerKm !== null
      ? projectedPaceSecPerKm - targetPaceSecPerKm
      : null;

  let readinessStatus: GoalReadinessStatus = "unprojected";
  if (gapPaceSecPerKm !== null) {
    if (gapPaceSecPerKm <= 3) readinessStatus = "on_track";
    else if (gapPaceSecPerKm <= 15) readinessStatus = "within_reach";
    else readinessStatus = "stretch";
  }

  return {
    goal: primaryGoal,
    daysRemaining,
    weeksRemaining,
    phase,
    targetPaceSecPerKm,
    projectedTimeSec,
    projectedPaceSecPerKm,
    projectionSource,
    gapTimeSec,
    gapPaceSecPerKm,
    readinessStatus,
    taperGuardrailActive: phase === "taper" || phase === "race_day",
  };
}
