/**
 * Advanced Running Analytics: Heat & Humidity Normalization (Heat-Adjusted Pace & EF)
 * and Automatic Interval / Repeat Detection from structured laps or 1Hz velocity streams
 * (Layer 2: Core Biometrics & Analytics Domain).
 */

import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import type {
  ParsedLapDto,
  ParsedWorkoutDto,
  ParsedWorkoutStreamsDto,
} from "@/domain/ingestion/workout-dto";

export type HeatLoadBand = "optimal" | "mild" | "moderate" | "high" | "extreme";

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
  readonly paceSecPerKm: number | null;
  readonly avgHrBpm: number | null;
  readonly maxHrBpm: number | null;
  readonly recoveryDurationSec: number | null;
  readonly hrr60Bpm: number | null;
}

export interface RunIntervalAnalysis {
  readonly source: "structured_laps" | "stream_velocity";
  readonly summaryLabel: string;
  readonly repCount: number;
  readonly totalWorkDistance_m: number;
  readonly totalWorkDuration_sec: number;
  readonly avgWorkPaceSecPerKm: number | null;
  readonly fastestWorkPaceSecPerKm: number | null;
  readonly slowestWorkPaceSecPerKm: number | null;
  readonly paceFadePct: number | null;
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

function formatSummaryLabel(reps: readonly DetectedRunIntervalRep[]): string {
  const count = reps.length;
  const distances = reps.map((r) => r.distance_m).sort((a, b) => a - b);
  const medianDist = quantile(distances, 0.5);

  const uniformDist =
    medianDist >= 150 &&
    distances.every((d) => Math.abs(d - medianDist) / medianDist <= 0.14);

  if (uniformDist) {
    const step = medianDist >= 800 ? 100 : 50;
    const roundedDist = Math.round(medianDist / step) * step;
    return `${count} × ${roundedDist}m`;
  }

  const durations = reps.map((r) => r.duration_sec).sort((a, b) => a - b);
  const medianDur = Math.round(quantile(durations, 0.5));
  const mins = Math.floor(medianDur / 60);
  const secs = medianDur % 60;
  return `${count} × ${mins}:${String(secs).padStart(2, "0")}`;
}

function buildIntervalSummary(
  source: RunIntervalAnalysis["source"],
  reps: readonly DetectedRunIntervalRep[],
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
  const paceFadePct = roundTo(((p2 - p1) / p1) * 100, 1);

  const hrReps = reps.filter((r): r is DetectedRunIntervalRep & { avgHrBpm: number } => r.avgHrBpm !== null);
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
    summaryLabel: formatSummaryLabel(reps),
    repCount: reps.length,
    totalWorkDistance_m,
    totalWorkDuration_sec,
    avgWorkPaceSecPerKm,
    fastestWorkPaceSecPerKm,
    slowestWorkPaceSecPerKm,
    paceFadePct,
    avgWorkHrBpm,
    avgHrr60Bpm,
    reps,
  };
}

function getLapSpeedMps(lap: ParsedLapDto): number {
  if (lap.avg_speed_mps !== null && lap.avg_speed_mps > 0) {
    return lap.avg_speed_mps;
  }
  return lap.duration_sec > 0 ? lap.distance_m / lap.duration_sec : 0;
}

function detectFromStructuredLaps(
  workout: ParsedWorkoutDto,
  streams?: ParsedWorkoutStreamsDto | null,
): RunIntervalAnalysis | null {
  if (workout.laps.length < 3) return null;

  // Build cumulative end offsets across original laps to locate stream HRR
  const lapWithEnd: { lap: ParsedLapDto; endOffsetSec: number }[] = [];
  let cumSec = 0;
  for (const lap of workout.laps) {
    cumSec += Math.max(0, Math.round(lap.duration_sec));
    lapWithEnd.push({ lap, endOffsetSec: cumSec });
  }

  const core = lapWithEnd.filter(
    (entry) =>
      entry.lap.intensity_type !== "warmup" &&
      entry.lap.intensity_type !== "cooldown" &&
      entry.lap.duration_sec >= 10,
  );
  if (core.length < 3) return null;

  const isRestType = (t: ParsedLapDto["intensity_type"]): boolean =>
    t === "rest" || t === "recovery";

  const activeExplicit = core.filter(
    (e) =>
      e.lap.intensity_type === "active" &&
      e.lap.duration_sec >= 25 &&
      e.lap.distance_m >= 150,
  );
  const restExplicit = core.filter((e) => isRestType(e.lap.intensity_type));

  let isWorkLap: (e: { lap: ParsedLapDto; endOffsetSec: number }) => boolean;
  if (activeExplicit.length >= 2 && restExplicit.length >= 1) {
    isWorkLap = (e) =>
      e.lap.intensity_type === "active" &&
      e.lap.duration_sec >= 25 &&
      e.lap.distance_m >= 150;
  } else {
    const speeds = core
      .map((e) => getLapSpeedMps(e.lap))
      .filter((s) => s > 0.5)
      .sort((a, b) => a - b);
    if (speeds.length < 3) return null;
    const lowSpeed = quantile(speeds, 0.2);
    const highSpeed = quantile(speeds, 0.8);
    if (lowSpeed <= 0 || highSpeed / lowSpeed < 1.15) return null;
    const fastThreshold = (lowSpeed + highSpeed) / 2;
    const candidateFast = core.filter(
      (e) =>
        e.lap.duration_sec >= 25 &&
        e.lap.distance_m >= 150 &&
        getLapSpeedMps(e.lap) >= fastThreshold,
    );
    const candidateSlow = core.filter((e) => getLapSpeedMps(e.lap) < fastThreshold);
    if (candidateFast.length < 2 || candidateSlow.length < 1) {
      return null;
    }
    isWorkLap = (e) =>
      e.lap.duration_sec >= 25 &&
      e.lap.distance_m >= 150 &&
      getLapSpeedMps(e.lap) >= fastThreshold;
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
      recSec += Math.round(next.lap.duration_sec);
      j += 1;
    }

    const lapSpeed = getLapSpeedMps(curr.lap);
    const paceSecPerKm = lapSpeed > 0.5 ? Math.round(1000 / lapSpeed) : null;
    const hrr60Bpm =
      recSec >= 55 ? computeHrr60FromStream(streams, curr.endOffsetSec) : null;

    reps.push({
      repIndex: reps.length + 1,
      distance_m: Math.round(curr.lap.distance_m),
      duration_sec: Math.round(curr.lap.duration_sec),
      paceSecPerKm,
      avgHrBpm: curr.lap.avg_hr_bpm,
      maxHrBpm: curr.lap.max_hr_bpm,
      recoveryDurationSec: recSec > 0 ? recSec : null,
      hrr60Bpm,
    });
  }

  return reps.length >= 2 ? buildIntervalSummary("structured_laps", reps) : null;
}

function detectFromStreamVelocity(
  streams: ParsedWorkoutStreamsDto | null | undefined,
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

    return {
      repIndex: idx + 1,
      distance_m: Math.round(dist),
      duration_sec: durSec,
      paceSecPerKm: avgSpeed > 0.5 ? Math.round(1000 / avgSpeed) : null,
      avgHrBpm: hrCnt > 0 ? Math.round(hrSum / hrCnt) : null,
      maxHrBpm: maxHr,
      recoveryDurationSec,
      hrr60Bpm,
    };
  });

  return buildIntervalSummary("stream_velocity", reps);
}

/**
 * Automatically detects structured running intervals / repeats from either
 * workout laps (active + recovery splits) or 1Hz velocity streams, returning `null`
 * for steady continuous runs to avoid false positives.
 */
export function detectRunIntervals(
  workout: ParsedWorkoutDto,
  streams?: ParsedWorkoutStreamsDto | null,
): RunIntervalAnalysis | null {
  return detectFromStructuredLaps(workout, streams) ?? detectFromStreamVelocity(streams);
}
