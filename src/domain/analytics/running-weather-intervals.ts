/**
 * Advanced Running Analytics: Heat & Humidity Normalization (Heat-Adjusted Pace & EF)
 * and Automatic Interval / Repeat Detection from Garmin/Kiprun structured workouts,
 * structured laps, or 1Hz velocity streams (Layer 2: Core Biometrics & Analytics Domain).
 */

import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import type {
  LapIntensity,
  ParsedLapDto,
  ParsedWorkoutDto,
  ParsedWorkoutStreamsDto,
  StructuredWorkoutTargetType,
} from "@/domain/ingestion/workout-dto";

export type HeatLoadBand = "optimal" | "mild" | "moderate" | "high" | "extreme";
export type IntervalTargetCompliance = "in_target" | "too_fast" | "too_slow";

export interface HeatAdjustedMetrics {
  readonly temp_c: number;
  readonly humidity_pct: number | null;
  readonly dewPoint_c: number;
  readonly heatIndexSumF: number;
  readonly heatBand: HeatLoadBand;
  readonly slowdownPct: number;
  readonly heatAdjustedSpeed_mps: number;
  readonly heatAdjustedPaceSecPerKm: number;
  readonly rawEf: number | null;
  readonly heatAdjustedEf: number | null;
}

export interface DetectedRunIntervalRep {
  readonly repIndex: number;
  readonly distance_m: number;
  readonly duration_sec: number;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
  readonly paceSecPerKm: number | null;
  readonly avgHrBpm: number | null;
  readonly maxHrBpm: number | null;
  readonly recoveryDurationSec: number | null;
  readonly hrr60Bpm: number | null;
  readonly stepName: string | null;
  readonly plannedDurationSec: number | null;
  readonly plannedDistanceM: number | null;
  readonly targetType: StructuredWorkoutTargetType | null;
  readonly targetPaceLowSecPerKm: number | null;
  readonly targetPaceHighSecPerKm: number | null;
  readonly targetHrLowBpm: number | null;
  readonly targetHrHighBpm: number | null;
  readonly targetCompliance: IntervalTargetCompliance | null;
}

export interface RunIntervalAnalysis {
  readonly source: "workout_steps" | "structured_laps" | "stream_velocity";
  readonly workoutName: string | null;
  readonly isUniformStructure: boolean;
  readonly summaryLabel: string;
  readonly repCount: number;
  readonly totalWorkDistance_m: number;
  readonly totalWorkDuration_sec: number;
  readonly avgWorkPaceSecPerKm: number | null;
  readonly fastestWorkPaceSecPerKm: number | null;
  readonly slowestWorkPaceSecPerKm: number | null;
  readonly paceFadePct: number | null;
  readonly targetCompliancePct: number | null;
  readonly targetEvaluatedCount: number;
  readonly avgWorkHrBpm: number | null;
  readonly avgHrr60Bpm: number | null;
  readonly reps: readonly DetectedRunIntervalRep[];
}

const HEAT_ANCHOR_SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [100, 0, 110, 0.5],
  [110, 0.5, 120, 1.5],
  [120, 1.5, 130, 3.0],
  [130, 3.0, 140, 4.5],
  [140, 4.5, 150, 6.5],
  [150, 6.5, 160, 9.0],
  [160, 9.0, 175, 12.0],
];

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

/**
 * Computes atmospheric dew point (°C) using the Magnus-Tetens approximation.
 */
export function computeDewPointC(tempC: number, humidityPct: number): number {
  const a = 17.625;
  const b = 243.04;
  const rh = Math.max(1, Math.min(100, humidityPct));
  const gamma = (a * tempC) / (b + tempC) + Math.log(rh / 100);
  const dewPoint = (b * gamma) / (a - gamma);
  return roundTo(dewPoint, 1);
}

function interpolateSlowdownPct(sumF: number): number {
  if (sumF <= 100) return 0;
  for (const [minS, minP, maxS, maxP] of HEAT_ANCHOR_SEGMENTS) {
    if (sumF <= maxS) {
      const ratio = (sumF - minS) / (maxS - minS);
      return roundTo(minP + ratio * (maxP - minP), 1);
    }
  }
  return 12.0;
}

function classifyHeatBand(sumF: number): HeatLoadBand {
  if (sumF < 110) return "optimal";
  if (sumF < 120) return "mild";
  if (sumF < 130) return "moderate";
  if (sumF < 150) return "high";
  return "extreme";
}

/**
 * Normalizes running pace and Aerobic Efficiency Factor (EF) for thermal stress
 * using combined ambient temperature and dew point (°F thermal index).
 */
export function computeHeatAdjustedMetrics(params: {
  readonly avgSpeed_mps: number | null;
  readonly avgHr_bpm: number | null;
  readonly temp_c: number | null | undefined;
  readonly humidity_pct: number | null | undefined;
}): HeatAdjustedMetrics | null {
  const { avgSpeed_mps, avgHr_bpm, temp_c, humidity_pct } = params;
  if (
    temp_c === null ||
    temp_c === undefined ||
    !Number.isFinite(temp_c) ||
    avgSpeed_mps === null ||
    !Number.isFinite(avgSpeed_mps) ||
    avgSpeed_mps <= 0.5
  ) {
    return null;
  }

  const validHumidity =
    humidity_pct !== null &&
    humidity_pct !== undefined &&
    Number.isFinite(humidity_pct) &&
    humidity_pct >= 1 &&
    humidity_pct <= 100
      ? Math.round(humidity_pct)
      : null;

  const dewPoint_c =
    validHumidity !== null ? computeDewPointC(temp_c, validHumidity) : roundTo(temp_c - 6, 1);

  const heatIndexSumF = roundTo(cToF(temp_c) + cToF(dewPoint_c), 1);
  const slowdownPct = interpolateSlowdownPct(heatIndexSumF);
  const heatBand = classifyHeatBand(heatIndexSumF);

  const heatAdjustedSpeed_mps = roundTo(avgSpeed_mps * (1 + slowdownPct / 100), 3);
  const heatAdjustedPaceSecPerKm = Math.round(1000 / heatAdjustedSpeed_mps);
  const rawEf = computeAerobicEfficiencyFactor(avgSpeed_mps, avgHr_bpm);
  const heatAdjustedEf = computeAerobicEfficiencyFactor(heatAdjustedSpeed_mps, avgHr_bpm);

  return {
    temp_c: roundTo(temp_c, 1),
    humidity_pct: validHumidity,
    dewPoint_c,
    heatIndexSumF,
    heatBand,
    slowdownPct,
    heatAdjustedSpeed_mps,
    heatAdjustedPaceSecPerKm,
    rawEf,
    heatAdjustedEf,
  };
}

function quantile(sortedAsc: readonly number[], q: number): number {
  const pos = (sortedAsc.length - 1) * q;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  const loVal = sortedAsc[lower] ?? 0;
  const hiVal = sortedAsc[upper] ?? loVal;
  return loVal + (hiVal - loVal) * (pos - lower);
}

function computeHrr60FromStream(
  streams: ParsedWorkoutStreamsDto | null | undefined,
  repEndOffsetSec: number,
): number | null {
  if (!streams?.hr_bpm || streams.offset_sec.length !== streams.hr_bpm.length) {
    return null;
  }
  const offsets = streams.offset_sec;
  const hrs = streams.hr_bpm;

  let endHr: number | null = null;
  let recoveryHr: number | null = null;
  let bestEndDiff = Number.POSITIVE_INFINITY;
  let bestRecDiff = Number.POSITIVE_INFINITY;

  for (let i = 0; i < offsets.length; i += 1) {
    const t = offsets[i];
    const hr = hrs[i];
    if (t === undefined || hr === undefined || hr < 30 || hr > 240) continue;
    const endDiff = Math.abs(t - repEndOffsetSec);
    if (endDiff <= 10 && endDiff < bestEndDiff) {
      bestEndDiff = endDiff;
      endHr = hr;
    }
    const recDiff = Math.abs(t - (repEndOffsetSec + 60));
    if (recDiff <= 10 && recDiff < bestRecDiff) {
      bestRecDiff = recDiff;
      recoveryHr = hr;
    }
  }

  if (endHr === null || recoveryHr === null) return null;
  return Math.max(0, Math.round(endHr - recoveryHr));
}

function formatCompactDuration(totalSec: number): string {
  const rounded = Math.max(1, Math.round(totalSec));
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (mins > 0 && secs === 0) return `${mins}'`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatRepToken(rep: DetectedRunIntervalRep): string {
  if (rep.plannedDistanceM !== null) {
    return `${Math.round(rep.plannedDistanceM)}m`;
  }
  if (rep.plannedDurationSec !== null) {
    return formatCompactDuration(rep.plannedDurationSec);
  }
  const step = rep.distance_m >= 800 ? 100 : 50;
  return `${Math.round(rep.distance_m / step) * step}m`;
}

function analyzeStructureAndLabel(reps: readonly DetectedRunIntervalRep[]): {
  isUniformStructure: boolean;
  summaryLabel: string;
} {
  const count = reps.length;
  const distances = reps.map((r) => r.distance_m).sort((a, b) => a - b);
  const medianDist = quantile(distances, 0.5);

  const uniformDist =
    medianDist >= 100 &&
    distances.every((d) => Math.abs(d - medianDist) / medianDist <= 0.14);

  if (uniformDist) {
    const step = medianDist >= 800 ? 100 : 50;
    const roundedDist = Math.round(medianDist / step) * step;
    return { isUniformStructure: true, summaryLabel: `${count} × ${roundedDist}m` };
  }

  const durations = reps.map((r) => r.duration_sec).sort((a, b) => a - b);
  const medianDur = Math.round(quantile(durations, 0.5));
  const uniformDur =
    medianDur >= 20 &&
    durations.every((d) => Math.abs(d - medianDur) / medianDur <= 0.14);

  if (uniformDur) {
    return {
      isUniformStructure: true,
      summaryLabel: `${count} × ${formatCompactDuration(medianDur)}`,
    };
  }

  const groups: { token: string; count: number }[] = [];
  for (const rep of reps) {
    const token = formatRepToken(rep);
    const prev = groups[groups.length - 1];
    if (prev && prev.token === token) {
      prev.count += 1;
    } else {
      groups.push({ token, count: 1 });
    }
  }

  const allSingletons = groups.every((g) => g.count === 1);
  if (allSingletons) {
    const head = groups.slice(0, 5).map((g) => g.token);
    const suffix = groups.length > 5 ? ` / … (${count})` : "";
    return {
      isUniformStructure: false,
      summaryLabel: `${head.join(" / ")}${suffix}`,
    };
  }

  const head = groups.slice(0, 4).map((g) => `${g.count}×${g.token}`);
  const suffix = groups.length > 4 ? " + …" : "";
  return {
    isUniformStructure: false,
    summaryLabel: `${head.join(" + ")}${suffix}`,
  };
}

export function evaluateTargetCompliance(params: {
  readonly paceSecPerKm: number | null;
  readonly avgHrBpm: number | null;
  readonly targetPaceLowSecPerKm: number | null;
  readonly targetPaceHighSecPerKm: number | null;
  readonly targetHrLowBpm: number | null;
  readonly targetHrHighBpm: number | null;
}): IntervalTargetCompliance | null {
  const {
    paceSecPerKm,
    avgHrBpm,
    targetPaceLowSecPerKm,
    targetPaceHighSecPerKm,
    targetHrLowBpm,
    targetHrHighBpm,
  } = params;

  if (
    targetPaceLowSecPerKm !== null &&
    targetPaceHighSecPerKm !== null &&
    paceSecPerKm !== null
  ) {
    if (paceSecPerKm < targetPaceLowSecPerKm) return "too_fast";
    if (paceSecPerKm > targetPaceHighSecPerKm) return "too_slow";
    return "in_target";
  }

  if (
    targetHrLowBpm !== null &&
    targetHrHighBpm !== null &&
    avgHrBpm !== null
  ) {
    if (avgHrBpm > targetHrHighBpm) return "too_fast";
    if (avgHrBpm < targetHrLowBpm) return "too_slow";
    return "in_target";
  }

  return null;
}

function buildIntervalSummary(
  source: RunIntervalAnalysis["source"],
  reps: readonly DetectedRunIntervalRep[],
  workoutName: string | null = null,
): RunIntervalAnalysis {
  const totalWorkDistance_m = Math.round(reps.reduce((acc, r) => acc + r.distance_m, 0));
  const totalWorkDuration_sec = Math.round(reps.reduce((acc, r) => acc + r.duration_sec, 0));
  const avgWorkPaceSecPerKm = Math.round(
    totalWorkDuration_sec / (totalWorkDistance_m / 1000),
  );

  const validPaces = reps
    .map((r) => r.paceSecPerKm)
    .filter((p): p is number => p !== null && p > 0);
  const fastestWorkPaceSecPerKm = validPaces.length > 0 ? Math.min(...validPaces) : null;
  const slowestWorkPaceSecPerKm = validPaces.length > 0 ? Math.max(...validPaces) : null;

  const { isUniformStructure, summaryLabel } = analyzeStructureAndLabel(reps);

  let paceFadePct: number | null = null;
  if (isUniformStructure) {
    const mid = Math.floor(reps.length / 2);
    const firstHalf = reps.slice(0, mid);
    const secondHalf = reps.slice(mid);
    const halfPace = (slice: readonly DetectedRunIntervalRep[]): number => {
      const dist = slice.reduce((acc, r) => acc + r.distance_m, 0);
      const dur = slice.reduce((acc, r) => acc + r.duration_sec, 0);
      return dur / (dist / 1000);
    };
    const p1 = halfPace(firstHalf);
    const p2 = halfPace(secondHalf);
    paceFadePct = roundTo(((p2 - p1) / p1) * 100, 1);
  }

  const evaluated = reps.filter((r) => r.targetCompliance !== null);
  const targetEvaluatedCount = evaluated.length;
  const targetCompliancePct =
    targetEvaluatedCount > 0
      ? Math.round(
          (evaluated.filter((r) => r.targetCompliance === "in_target").length /
            targetEvaluatedCount) *
            100,
        )
      : null;

  const hrReps = reps.filter(
    (r): r is DetectedRunIntervalRep & { avgHrBpm: number } => r.avgHrBpm !== null,
  );
  const avgWorkHrBpm =
    hrReps.length > 0
      ? Math.round(hrReps.reduce((acc, r) => acc + r.avgHrBpm, 0) / hrReps.length)
      : null;

  const hrrValues = reps
    .map((r) => r.hrr60Bpm)
    .filter((v): v is number => v !== null);
  const avgHrr60Bpm =
    hrrValues.length > 0
      ? Math.round(hrrValues.reduce((acc, v) => acc + v, 0) / hrrValues.length)
      : null;

  return {
    source,
    workoutName,
    isUniformStructure,
    summaryLabel,
    repCount: reps.length,
    totalWorkDistance_m,
    totalWorkDuration_sec,
    avgWorkPaceSecPerKm,
    fastestWorkPaceSecPerKm,
    slowestWorkPaceSecPerKm,
    paceFadePct,
    targetCompliancePct,
    targetEvaluatedCount,
    avgWorkHrBpm,
    avgHrr60Bpm,
    reps,
  };
}

function makeUnTargetedRep(
  base: Omit<
    DetectedRunIntervalRep,
    | "stepName"
    | "plannedDurationSec"
    | "plannedDistanceM"
    | "targetType"
    | "targetPaceLowSecPerKm"
    | "targetPaceHighSecPerKm"
    | "targetHrLowBpm"
    | "targetHrHighBpm"
    | "targetCompliance"
  >,
): DetectedRunIntervalRep {
  return {
    ...base,
    stepName: null,
    plannedDurationSec: null,
    plannedDistanceM: null,
    targetType: null,
    targetPaceLowSecPerKm: null,
    targetPaceHighSecPerKm: null,
    targetHrLowBpm: null,
    targetHrHighBpm: null,
    targetCompliance: null,
  };
}

function detectFromStructuredWorkout(
  workout: ParsedWorkoutDto,
  streams?: ParsedWorkoutStreamsDto | null,
): RunIntervalAnalysis | null {
  const sw = workout.structured_workout;
  if (!sw || sw.steps.length < 2) return null;

  let cumSec = 0;
  const stepsWithEnd = sw.steps.map((step) => {
    const startOffsetSec = cumSec;
    cumSec += Math.max(0, Math.round(step.duration_sec));
    return { step, startOffsetSec, endOffsetSec: cumSec };
  });

  const core = stepsWithEnd.filter(
    (entry) =>
      entry.step.intensity_type !== "warmup" &&
      entry.step.intensity_type !== "cooldown" &&
      entry.step.duration_sec >= 10,
  );
  if (core.length < 2) return null;

  const isWorkStep = (s: (typeof core)[number]["step"]): boolean =>
    s.intensity_type === "active" && s.duration_sec >= 15 && s.distance_m >= 50;

  const reps: DetectedRunIntervalRep[] = [];
  for (let i = 0; i < core.length; i += 1) {
    const curr = core[i];
    if (!curr || !isWorkStep(curr.step)) continue;

    let recSec = 0;
    let j = i + 1;
    while (j < core.length) {
      const next = core[j];
      if (!next || isWorkStep(next.step)) break;
      recSec += Math.round(next.step.duration_sec);
      j += 1;
    }

    const s = curr.step;
    const rawSpeed = s.avg_speed_mps ?? 0;
    const speedMps = rawSpeed > 0 ? rawSpeed : s.distance_m / s.duration_sec;
    const paceSecPerKm = speedMps > 0.5 ? Math.round(1000 / speedMps) : null;
    const avgHrBpm = s.avg_hr_bpm ?? null;
    const targetPaceLowSecPerKm = s.target_pace_low_sec_per_km ?? null;
    const targetPaceHighSecPerKm = s.target_pace_high_sec_per_km ?? null;
    const targetHrLowBpm = s.target_hr_low_bpm ?? null;
    const targetHrHighBpm = s.target_hr_high_bpm ?? null;

    const hrr60Bpm =
      recSec >= 55 ? computeHrr60FromStream(streams, curr.endOffsetSec) : null;

    reps.push({
      repIndex: reps.length + 1,
      distance_m: Math.round(s.distance_m),
      duration_sec: Math.round(s.duration_sec),
      startOffsetSec: curr.startOffsetSec,
      endOffsetSec: curr.endOffsetSec,
      paceSecPerKm,
      avgHrBpm,
      maxHrBpm: s.max_hr_bpm ?? null,
      recoveryDurationSec: recSec > 0 ? recSec : null,
      hrr60Bpm,
      stepName: s.step_name ?? null,
      plannedDurationSec: s.planned_duration_sec ?? null,
      plannedDistanceM: s.planned_distance_m ?? null,
      targetType: s.target_type ?? null,
      targetPaceLowSecPerKm,
      targetPaceHighSecPerKm,
      targetHrLowBpm,
      targetHrHighBpm,
      targetCompliance: evaluateTargetCompliance({
        paceSecPerKm,
        avgHrBpm,
        targetPaceLowSecPerKm,
        targetPaceHighSecPerKm,
        targetHrLowBpm,
        targetHrHighBpm,
      }),
    });
  }

  return reps.length >= 2
    ? buildIntervalSummary("workout_steps", reps, sw.workout_name ?? workout.title)
    : null;
}

interface MergedLapEntry {
  readonly duration_sec: number;
  readonly distance_m: number;
  readonly avg_speed_mps: number | null;
  readonly avg_hr_bpm: number | null;
  readonly max_hr_bpm: number | null;
  readonly intensity_type: LapIntensity;
  readonly wkt_step_index: number | null;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
}

function mergeConsecutiveLapsByStep(laps: readonly ParsedLapDto[]): MergedLapEntry[] {
  const merged: {
    duration_sec: number;
    distance_m: number;
    hrWeightedSum: number;
    hrWeightSec: number;
    max_hr_bpm: number | null;
    intensity_type: LapIntensity;
    wkt_step_index: number | null;
    startOffsetSec: number;
    endOffsetSec: number;
    explicitSpeed: number | null;
    lapCount: number;
  }[] = [];

  let cumSec = 0;
  for (const lap of laps) {
    const startSec = cumSec;
    const dur = Math.max(0, Math.round(lap.duration_sec));
    cumSec += dur;
    const stepIdx = lap.wkt_step_index ?? null;
    const prev = merged[merged.length - 1];
    const weight = lap.duration_sec > 0 ? lap.duration_sec : 1;

    if (prev && stepIdx !== null && prev.wkt_step_index === stepIdx) {
      prev.duration_sec += lap.duration_sec;
      prev.distance_m += lap.distance_m;
      if (lap.avg_hr_bpm !== null) {
        prev.hrWeightedSum += lap.avg_hr_bpm * weight;
        prev.hrWeightSec += weight;
      }
      if (lap.max_hr_bpm !== null) {
        prev.max_hr_bpm =
          prev.max_hr_bpm === null ? lap.max_hr_bpm : Math.max(prev.max_hr_bpm, lap.max_hr_bpm);
      }
      prev.endOffsetSec = cumSec;
      prev.explicitSpeed = null;
      prev.lapCount += 1;
    } else {
      merged.push({
        duration_sec: lap.duration_sec,
        distance_m: lap.distance_m,
        hrWeightedSum: lap.avg_hr_bpm !== null ? lap.avg_hr_bpm * weight : 0,
        hrWeightSec: lap.avg_hr_bpm !== null ? weight : 0,
        max_hr_bpm: lap.max_hr_bpm,
        intensity_type: lap.intensity_type,
        wkt_step_index: stepIdx,
        startOffsetSec: startSec,
        endOffsetSec: cumSec,
        explicitSpeed: lap.avg_speed_mps,
        lapCount: 1,
      });
    }
  }

  return merged.map((m) => ({
    duration_sec: m.duration_sec,
    distance_m: m.distance_m,
    avg_speed_mps:
      m.lapCount === 1 && m.explicitSpeed !== null
        ? m.explicitSpeed
        : m.duration_sec > 0
          ? m.distance_m / m.duration_sec
          : null,
    avg_hr_bpm: m.hrWeightSec > 0 ? Math.round(m.hrWeightedSum / m.hrWeightSec) : null,
    max_hr_bpm: m.max_hr_bpm,
    intensity_type: m.intensity_type,
    wkt_step_index: m.wkt_step_index,
    startOffsetSec: m.startOffsetSec,
    endOffsetSec: m.endOffsetSec,
  }));
}

function getMergedLapSpeed(entry: MergedLapEntry): number {
  if (entry.avg_speed_mps !== null && entry.avg_speed_mps > 0) {
    return entry.avg_speed_mps;
  }
  return entry.duration_sec > 0 ? entry.distance_m / entry.duration_sec : 0;
}

function detectFromStructuredLaps(
  workout: ParsedWorkoutDto,
  streams?: ParsedWorkoutStreamsDto | null,
): RunIntervalAnalysis | null {
  if (workout.laps.length < 3) return null;

  const mergedLaps = mergeConsecutiveLapsByStep(workout.laps);
  const core = mergedLaps.filter(
    (entry) =>
      entry.intensity_type !== "warmup" &&
      entry.intensity_type !== "cooldown" &&
      entry.duration_sec >= 10,
  );
  if (core.length < 3) return null;

  const isRestType = (t: LapIntensity): boolean => t === "rest" || t === "recovery";

  const activeExplicit = core.filter(
    (e) =>
      e.intensity_type === "active" &&
      e.duration_sec >= 20 &&
      e.distance_m >= 80,
  );
  const restExplicit = core.filter((e) => isRestType(e.intensity_type));

  let isWorkLap: (e: MergedLapEntry) => boolean;
  if (activeExplicit.length >= 2 && restExplicit.length >= 1) {
    isWorkLap = (e) =>
      e.intensity_type === "active" &&
      e.duration_sec >= 20 &&
      e.distance_m >= 80;
  } else {
    const speeds = core
      .map((e) => getMergedLapSpeed(e))
      .filter((s) => s > 0.5)
      .sort((a, b) => a - b);
    if (speeds.length < 3) return null;
    const lowSpeed = quantile(speeds, 0.2);
    const highSpeed = quantile(speeds, 0.8);
    if (lowSpeed <= 0 || highSpeed / lowSpeed < 1.15) return null;
    const fastThreshold = (lowSpeed + highSpeed) / 2;
    const candidateFast = core.filter(
      (e) =>
        e.duration_sec >= 20 &&
        e.distance_m >= 80 &&
        getMergedLapSpeed(e) >= fastThreshold,
    );
    const candidateSlow = core.filter((e) => getMergedLapSpeed(e) < fastThreshold);
    if (candidateFast.length < 2 || candidateSlow.length < 1) {
      return null;
    }
    isWorkLap = (e) =>
      e.duration_sec >= 20 &&
      e.distance_m >= 80 &&
      getMergedLapSpeed(e) >= fastThreshold;
  }

  const reps: DetectedRunIntervalRep[] = [];
  for (let i = 0; i < core.length; i += 1) {
    const curr = core[i];
    if (!curr || !isWorkLap(curr)) continue;

    let recSec = 0;
    let j = i + 1;
    while (j < core.length) {
      const next = core[j];
      if (!next || isWorkLap(next)) break;
      recSec += Math.round(next.duration_sec);
      j += 1;
    }

    const lapSpeed = getMergedLapSpeed(curr);
    const paceSecPerKm = lapSpeed > 0.5 ? Math.round(1000 / lapSpeed) : null;
    const hrr60Bpm =
      recSec >= 55 ? computeHrr60FromStream(streams, curr.endOffsetSec) : null;

    reps.push(
      makeUnTargetedRep({
        repIndex: reps.length + 1,
        distance_m: Math.round(curr.distance_m),
        duration_sec: Math.round(curr.duration_sec),
        startOffsetSec: curr.startOffsetSec,
        endOffsetSec: curr.endOffsetSec,
        paceSecPerKm,
        avgHrBpm: curr.avg_hr_bpm,
        maxHrBpm: curr.max_hr_bpm,
        recoveryDurationSec: recSec > 0 ? recSec : null,
        hrr60Bpm,
      }),
    );
  }

  return reps.length >= 2
    ? buildIntervalSummary("structured_laps", reps, workout.title)
    : null;
}

function detectFromStreamVelocity(
  streams: ParsedWorkoutStreamsDto | null | undefined,
  workoutTitle: string | null = null,
): RunIntervalAnalysis | null {
  if (
    !streams?.speed_mps ||
    streams.offset_sec.length < 60 ||
    streams.speed_mps.length !== streams.offset_sec.length
  ) {
    return null;
  }

  const offsets = streams.offset_sec;
  const rawSpeeds = streams.speed_mps;
  const n = offsets.length;

  // Centered ~7-sample moving average to suppress single-second GPS spikes
  const smoothed: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    let cnt = 0;
    const lo = Math.max(0, i - 3);
    const hi = Math.min(n - 1, i + 3);
    for (let k = lo; k <= hi; k += 1) {
      const v = rawSpeeds[k];
      if (v !== undefined && Number.isFinite(v) && v >= 0) {
        sum += v;
        cnt += 1;
      }
    }
    smoothed[i] = cnt > 0 ? sum / cnt : 0;
  }

  const movingSpeeds = smoothed.filter((s) => s > 1.2).sort((a, b) => a - b);
  if (movingSpeeds.length < 40) return null;

  const lowSpeed = quantile(movingSpeeds, 0.25);
  const highSpeed = quantile(movingSpeeds, 0.85);
  if (lowSpeed <= 0 || highSpeed / lowSpeed < 1.15) {
    return null;
  }

  const workThreshold = Math.max(lowSpeed * 1.12, (lowSpeed + highSpeed) / 2);

  interface RawSegment {
    startIdx: number;
    endIdx: number;
    startSec: number;
    endSec: number;
  }

  const rawWork: RawSegment[] = [];
  let segStart = -1;
  for (let i = 0; i < n; i += 1) {
    const s = smoothed[i] ?? 0;
    if (s >= workThreshold) {
      if (segStart < 0) segStart = i;
    } else if (segStart >= 0) {
      rawWork.push({
        startIdx: segStart,
        endIdx: i - 1,
        startSec: offsets[segStart] ?? 0,
        endSec: offsets[i - 1] ?? 0,
      });
      segStart = -1;
    }
  }
  if (segStart >= 0) {
    rawWork.push({
      startIdx: segStart,
      endIdx: n - 1,
      startSec: offsets[segStart] ?? 0,
      endSec: offsets[n - 1] ?? 0,
    });
  }

  // Merge tiny drops < 10s inside an interval
  const mergedWork: RawSegment[] = [];
  for (const seg of rawWork) {
    const prev = mergedWork[mergedWork.length - 1];
    if (prev && seg.startSec - prev.endSec < 10) {
      mergedWork[mergedWork.length - 1] = {
        startIdx: prev.startIdx,
        endIdx: seg.endIdx,
        startSec: prev.startSec,
        endSec: seg.endSec,
      };
    } else {
      mergedWork.push(seg);
    }
  }

  const qualified: RawSegment[] = [];
  for (const seg of mergedWork) {
    const dur = seg.endSec - seg.startSec;
    if (dur < 30) continue;

    let dist = 0;
    for (let idx = seg.startIdx + 1; idx <= seg.endIdx; idx += 1) {
      const dt = Math.max(0, (offsets[idx] ?? 0) - (offsets[idx - 1] ?? 0));
      const sp = Math.max(0, rawSpeeds[idx] ?? 0);
      dist += sp * dt;
    }
    if (dist < 150) continue;

    const prevQual = qualified[qualified.length - 1];
    if (prevQual && seg.startSec - prevQual.endSec < 20) {
      qualified[qualified.length - 1] = {
        startIdx: prevQual.startIdx,
        endIdx: seg.endIdx,
        startSec: prevQual.startSec,
        endSec: seg.endSec,
      };
    } else {
      qualified.push(seg);
    }
  }

  if (qualified.length < 2) return null;

  const reps: DetectedRunIntervalRep[] = qualified.map((seg, idx) => {
    const nextSeg = qualified[idx + 1];
    const durSec = Math.max(1, seg.endSec - seg.startSec);
    let dist = 0;
    let hrSum = 0;
    let hrCnt = 0;
    let maxHr: number | null = null;

    for (let k = seg.startIdx; k <= seg.endIdx; k += 1) {
      if (k > seg.startIdx) {
        const dt = Math.max(0, (offsets[k] ?? 0) - (offsets[k - 1] ?? 0));
        dist += Math.max(0, rawSpeeds[k] ?? 0) * dt;
      }
      const hr = streams.hr_bpm?.[k];
      if (hr !== undefined && hr >= 30 && hr <= 240) {
        hrSum += hr;
        hrCnt += 1;
        maxHr = maxHr === null || hr > maxHr ? hr : maxHr;
      }
    }

    const avgSpeed = dist / durSec;
    const recoveryDurationSec = nextSeg ? Math.max(0, nextSeg.startSec - seg.endSec) : null;
    const hrr60Bpm =
      recoveryDurationSec !== null && recoveryDurationSec >= 55
        ? computeHrr60FromStream(streams, seg.endSec)
        : null;

    return makeUnTargetedRep({
      repIndex: idx + 1,
      distance_m: Math.round(dist),
      duration_sec: durSec,
      startOffsetSec: seg.startSec,
      endOffsetSec: seg.endSec,
      paceSecPerKm: avgSpeed > 0.5 ? Math.round(1000 / avgSpeed) : null,
      avgHrBpm: hrCnt > 0 ? Math.round(hrSum / hrCnt) : null,
      maxHrBpm: maxHr,
      recoveryDurationSec,
      hrr60Bpm,
    });
  });

  return buildIntervalSummary("stream_velocity", reps, workoutTitle);
}

/**
 * Automatically detects structured running intervals / repeats from structured workout steps
 * (Priority 0), merged Garmin laps (Priority 1), or 1Hz velocity streams (Priority 2),
 * returning `null` for steady continuous runs to avoid false positives.
 */
export function detectRunIntervals(
  workout: ParsedWorkoutDto,
  streams?: ParsedWorkoutStreamsDto | null,
): RunIntervalAnalysis | null {
  return (
    detectFromStructuredWorkout(workout, streams) ??
    detectFromStructuredLaps(workout, streams) ??
    detectFromStreamVelocity(streams, workout.title)
  );
}
