/**
 * Unified Running Splits & Structured Workout Row Builders
 * (Layer 2: Core Biometrics & Analytics Domain).
 * Computes exact 1 km splits with GAP from 1Hz streams, builds full-session
 * structured workout rows (with both pace and km/h target speeds), and aligns lap offsets.
 */

import { computeGradeAdjustedPaceSecPerKm } from "@/domain/analytics/running-advanced";
import {
  evaluateTargetCompliance,
  type IntervalTargetCompliance,
  type RunIntervalAnalysis,
} from "@/domain/analytics/running-weather-intervals";
import type { SplitStrategy } from "@/domain/analytics/workout-detail";
import type {
  LapIntensity,
  ParsedLapDto,
  ParsedWorkoutDto,
  ParsedWorkoutStreamsDto,
  StructuredWorkoutTargetType,
} from "@/domain/ingestion/workout-dto";

export interface OneKmSplitRow {
  readonly kmIndex: number;
  readonly distanceKm: number;
  readonly durationSec: number;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
  readonly paceSecPerKm: number | null;
  readonly speedKmh: number | null;
  readonly gapSecPerKm: number | null;
  readonly avgHrBpm: number | null;
  readonly maxHrBpm: number | null;
  readonly cadenceSpm: number | null;
  readonly elevationGainM: number | null;
  readonly isBestSplit: boolean;
}

export interface OneKmSplitsAnalysis {
  readonly splits: readonly OneKmSplitRow[];
  readonly splitStrategy: SplitStrategy | null;
  readonly splitDiffSecPerKm: number | null;
  readonly paceConsistencyPct: number | null;
  readonly avgPaceSecPerKm: number | null;
  readonly avgSpeedKmh: number | null;
  readonly fastestPaceSecPerKm: number | null;
}

export interface UnifiedWorkoutStepRow {
  readonly stepIndex: number;
  readonly repNumber: number | null;
  readonly isWorkRep: boolean;
  readonly intensityType: LapIntensity;
  readonly stepName: string | null;
  readonly distance_m: number;
  readonly duration_sec: number;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
  readonly paceSecPerKm: number | null;
  readonly speedKmh: number | null;
  readonly avgHrBpm: number | null;
  readonly maxHrBpm: number | null;
  readonly recoveryDurationSec: number | null;
  readonly hrr60Bpm: number | null;
  readonly targetType: StructuredWorkoutTargetType | null;
  readonly targetPaceLowSecPerKm: number | null;
  readonly targetPaceHighSecPerKm: number | null;
  readonly targetSpeedLowKmh: number | null;
  readonly targetSpeedHighKmh: number | null;
  readonly targetHrLowBpm: number | null;
  readonly targetHrHighBpm: number | null;
  readonly targetCompliance: IntervalTargetCompliance | null;
}

export interface LapTimingOffset {
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Converts pace (`sec/km`) into horizontal speed (`km/h`).
 */
export function paceToSpeedKmh(paceSecPerKm: number | null): number | null {
  if (paceSecPerKm === null || !Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) {
    return null;
  }
  return roundTo(3600 / paceSecPerKm, 1);
}

/**
 * Derives exact 1 km splits (plus trailing >= 100 m split) with GAP, HR, cadence,
 * and elevation gain from recorded workout velocity streams.
 */
export function buildOneKmSplitsFromStream(
  streams: ParsedWorkoutStreamsDto | null | undefined,
): OneKmSplitsAnalysis | null {
  if (
    !streams?.speed_mps ||
    streams.offset_sec.length < 10 ||
    streams.speed_mps.length !== streams.offset_sec.length
  ) {
    return null;
  }

  const offsets = streams.offset_sec;
  const speeds = streams.speed_mps;

  interface SplitAccumulator {
    startOffsetSec: number;
    distanceM: number;
    durationSec: number;
    hrSum: number;
    hrCnt: number;
    maxHr: number | null;
    cadSum: number;
    cadCnt: number;
    elevGain: number;
    elevLoss: number;
    hasAlt: boolean;
    prevAlt: number | null;
  }

  const makeAcc = (startSec: number, initAlt: number | null): SplitAccumulator => ({
    startOffsetSec: startSec,
    distanceM: 0,
    durationSec: 0,
    hrSum: 0,
    hrCnt: 0,
    maxHr: null,
    cadSum: 0,
    cadCnt: 0,
    elevGain: 0,
    elevLoss: 0,
    hasAlt: initAlt !== null,
    prevAlt: initAlt,
  });

  const initialAlt = streams.altitude_m?.[0] ?? null;
  let acc = makeAcc(offsets[0] ?? 0, initialAlt);
  const rawSplits: Omit<OneKmSplitRow, "kmIndex" | "isBestSplit">[] = [];
  const TARGET_SPLIT_M = 1000;

  const finalizeAcc = (currAcc: SplitAccumulator, endSec: number) => {
    const durSec = Math.max(1, Math.round(currAcc.durationSec));
    const distKm = roundTo(currAcc.distanceM / 1000, 2);
    const speedMps = currAcc.distanceM / currAcc.durationSec;
    const paceSecPerKm = speedMps > 0.4 ? Math.round(1000 / speedMps) : null;
    const elevGain = currAcc.hasAlt ? Math.round(currAcc.elevGain) : null;
    const elevLoss = currAcc.hasAlt ? Math.round(currAcc.elevLoss) : null;
    const gapSecPerKm = computeGradeAdjustedPaceSecPerKm(
      currAcc.distanceM,
      currAcc.durationSec,
      elevGain,
      elevLoss,
    );

    rawSplits.push({
      distanceKm: distKm,
      durationSec: durSec,
      startOffsetSec: Math.round(currAcc.startOffsetSec),
      endOffsetSec: Math.round(endSec),
      paceSecPerKm,
      speedKmh: paceToSpeedKmh(paceSecPerKm),
      gapSecPerKm,
      avgHrBpm: currAcc.hrCnt > 0 ? Math.round(currAcc.hrSum / currAcc.hrCnt) : null,
      maxHrBpm: currAcc.maxHr,
      cadenceSpm: currAcc.cadCnt > 0 ? Math.round(currAcc.cadSum / currAcc.cadCnt) : null,
      elevationGainM: elevGain,
    });
  };

  for (let i = 1; i < offsets.length; i += 1) {
    const tPrev = offsets[i - 1] ?? 0;
    const tCurr = offsets[i] ?? tPrev;
    const dt = Math.max(0, tCurr - tPrev);
    if (dt === 0) continue;

    const rawSpd = speeds[i];
    const spd = rawSpd !== undefined && Number.isFinite(rawSpd) && rawSpd >= 0 ? rawSpd : 0;
    const hr = streams.hr_bpm?.[i];
    const cad = streams.cadence_spm?.[i];
    const alt = streams.altitude_m?.[i] ?? null;

    let remDt = dt;
    let remDist = spd * dt;
    let segStartT = tPrev;

    while (acc.distanceM + remDist >= TARGET_SPLIT_M && remDist > 0) {
      const neededDist = TARGET_SPLIT_M - acc.distanceM;
      const frac = neededDist / remDist;
      const sliceDt = remDt * frac;
      const crossT = segStartT + sliceDt;

      acc.distanceM += neededDist;
      acc.durationSec += sliceDt;
      if (hr !== undefined && hr >= 30 && hr <= 245) {
        acc.hrSum += hr;
        acc.hrCnt += 1;
        acc.maxHr = acc.maxHr === null || hr > acc.maxHr ? hr : acc.maxHr;
      }
      if (cad !== undefined && cad > 0 && cad <= 260) {
        acc.cadSum += cad;
        acc.cadCnt += 1;
      }

      finalizeAcc(acc, crossT);
      acc = makeAcc(crossT, acc.prevAlt);
      remDt -= sliceDt;
      remDist -= neededDist;
      segStartT = crossT;
    }

    acc.distanceM += remDist;
    acc.durationSec += remDt;

    if (hr !== undefined && hr >= 30 && hr <= 245) {
      acc.hrSum += hr;
      acc.hrCnt += 1;
      acc.maxHr = acc.maxHr === null || hr > acc.maxHr ? hr : acc.maxHr;
    }
    if (cad !== undefined && cad > 0 && cad <= 260) {
      acc.cadSum += cad;
      acc.cadCnt += 1;
    }
    if (alt !== null) {
      acc.hasAlt = true;
      if (acc.prevAlt !== null) {
        const dAlt = alt - acc.prevAlt;
        if (dAlt > 0) acc.elevGain += dAlt;
        else if (dAlt < 0) acc.elevLoss += Math.abs(dAlt);
      }
      acc.prevAlt = alt;
    }
  }

  if (acc.distanceM >= 100 && acc.durationSec > 0) {
    finalizeAcc(acc, offsets[offsets.length - 1] ?? acc.startOffsetSec + acc.durationSec);
  }

  if (rawSplits.length === 0) return null;

  const fullSplits = rawSplits.filter(
    (s): s is Omit<OneKmSplitRow, "kmIndex" | "isBestSplit"> & { paceSecPerKm: number } =>
      s.distanceKm >= 0.95 && s.paceSecPerKm !== null,
  );
  const fastestPace =
    fullSplits.length > 0 ? Math.min(...fullSplits.map((s) => s.paceSecPerKm)) : null;

  let bestMarked = false;
  const splits: OneKmSplitRow[] = rawSplits.map((s, idx) => {
    const isBest =
      !bestMarked &&
      fastestPace !== null &&
      s.distanceKm >= 0.95 &&
      s.paceSecPerKm === fastestPace;
    if (isBest) bestMarked = true;
    return {
      ...s,
      kmIndex: idx + 1,
      isBestSplit: isBest,
    };
  });

  let splitStrategy: SplitStrategy | null = null;
  let splitDiffSecPerKm: number | null = null;
  let paceConsistencyPct: number | null = null;

  if (fullSplits.length >= 2) {
    const mid = Math.floor(fullSplits.length / 2);
    const first = fullSplits.slice(0, mid);
    const second = fullSplits.slice(mid);
    const avgOf = (slice: typeof fullSplits): number =>
      slice.reduce((accSum, s) => accSum + s.paceSecPerKm, 0) / slice.length;

    const diff = Math.round(avgOf(second) - avgOf(first));
    splitDiffSecPerKm = diff;
    splitStrategy =
      diff <= -3 ? "negative_split" : diff >= 3 ? "positive_split" : "even_split";

    const paces = fullSplits.map((s) => s.paceSecPerKm);
    const meanPace = paces.reduce((a, b) => a + b, 0) / paces.length;
    const variance =
      paces.reduce((a, p) => a + (p - meanPace) ** 2, 0) / paces.length;
    const cvPct = (Math.sqrt(variance) / meanPace) * 100;
    paceConsistencyPct = Math.max(0, Math.min(100, roundTo(100 - cvPct, 1)));
  }

  const totalDistM = rawSplits.reduce((sum, s) => sum + s.distanceKm * 1000, 0);
  const totalDurSec = rawSplits.reduce((sum, s) => sum + s.durationSec, 0);
  const avgPaceSecPerKm =
    totalDistM > 50 ? Math.round(totalDurSec / (totalDistM / 1000)) : null;

  return {
    splits,
    splitStrategy,
    splitDiffSecPerKm,
    paceConsistencyPct,
    avgPaceSecPerKm,
    avgSpeedKmh: paceToSpeedKmh(avgPaceSecPerKm),
    fastestPaceSecPerKm: fastestPace,
  };
}

/**
 * Builds unified full-session rows for the Workout / Intervals view, attaching both
 * pace (`min/km`) and horizontal speed (`km/h`) targets, rest durations, and HRR 60s.
 */
export function buildStructuredSessionRows(
  workout: ParsedWorkoutDto,
  intervalAnalysis: RunIntervalAnalysis | null,
): UnifiedWorkoutStepRow[] {
  const sw = workout.structured_workout;
  if (sw && sw.steps.length > 0) {
    const repByStartOffset = new Map<number, (typeof intervalAnalysis extends null ? never : NonNullable<RunIntervalAnalysis>["reps"][number])>();
    for (const rep of intervalAnalysis?.reps ?? []) {
      repByStartOffset.set(rep.startOffsetSec, rep);
    }

    let cumSec = 0;
    let repCounter = 0;
    return sw.steps.map((step, idx) => {
      const startOffsetSec = cumSec;
      const dur = Math.round(step.duration_sec);
      cumSec += Math.max(0, dur);
      const isWorkRep =
        step.intensity_type === "active" && step.duration_sec >= 15 && step.distance_m >= 50;
      if (isWorkRep) repCounter += 1;

      const rawSpd = step.avg_speed_mps ?? 0;
      const speedMps =
        rawSpd > 0 ? rawSpd : step.duration_sec > 0 ? step.distance_m / step.duration_sec : 0;
      const paceSecPerKm = speedMps > 0.5 ? Math.round(1000 / speedMps) : null;

      const targetPaceLow = step.target_pace_low_sec_per_km ?? null;
      const targetPaceHigh = step.target_pace_high_sec_per_km ?? null;
      const targetHrLow = step.target_hr_low_bpm ?? null;
      const targetHrHigh = step.target_hr_high_bpm ?? null;
      const matchedRep = isWorkRep ? repByStartOffset.get(startOffsetSec) : undefined;

      return {
        stepIndex: idx + 1,
        repNumber: isWorkRep ? repCounter : null,
        isWorkRep,
        intensityType: step.intensity_type,
        stepName: step.step_name ?? null,
        distance_m: Math.round(step.distance_m),
        duration_sec: dur,
        startOffsetSec,
        endOffsetSec: cumSec,
        paceSecPerKm,
        speedKmh: paceToSpeedKmh(paceSecPerKm),
        avgHrBpm: step.avg_hr_bpm ?? null,
        maxHrBpm: step.max_hr_bpm ?? null,
        recoveryDurationSec: matchedRep?.recoveryDurationSec ?? null,
        hrr60Bpm: matchedRep?.hrr60Bpm ?? null,
        targetType: step.target_type ?? null,
        targetPaceLowSecPerKm: targetPaceLow,
        targetPaceHighSecPerKm: targetPaceHigh,
        targetSpeedLowKmh: paceToSpeedKmh(targetPaceHigh),
        targetSpeedHighKmh: paceToSpeedKmh(targetPaceLow),
        targetHrLowBpm: targetHrLow,
        targetHrHighBpm: targetHrHigh,
        targetCompliance: evaluateTargetCompliance({
          paceSecPerKm,
          avgHrBpm: step.avg_hr_bpm ?? null,
          targetPaceLowSecPerKm: targetPaceLow,
          targetPaceHighSecPerKm: targetPaceHigh,
          targetHrLowBpm: targetHrLow,
          targetHrHighBpm: targetHrHigh,
        }),
      };
    });
  }

  if (intervalAnalysis && intervalAnalysis.reps.length > 0) {
    return intervalAnalysis.reps.map((rep, idx) => ({
      stepIndex: idx + 1,
      repNumber: rep.repIndex,
      isWorkRep: true,
      intensityType: "active",
      stepName: rep.stepName,
      distance_m: rep.distance_m,
      duration_sec: rep.duration_sec,
      startOffsetSec: rep.startOffsetSec,
      endOffsetSec: rep.endOffsetSec,
      paceSecPerKm: rep.paceSecPerKm,
      speedKmh: paceToSpeedKmh(rep.paceSecPerKm),
      avgHrBpm: rep.avgHrBpm,
      maxHrBpm: rep.maxHrBpm,
      recoveryDurationSec: rep.recoveryDurationSec,
      hrr60Bpm: rep.hrr60Bpm,
      targetType: rep.targetType,
      targetPaceLowSecPerKm: rep.targetPaceLowSecPerKm,
      targetPaceHighSecPerKm: rep.targetPaceHighSecPerKm,
      targetSpeedLowKmh: paceToSpeedKmh(rep.targetPaceHighSecPerKm),
      targetSpeedHighKmh: paceToSpeedKmh(rep.targetPaceLowSecPerKm),
      targetHrLowBpm: rep.targetHrLowBpm,
      targetHrHighBpm: rep.targetHrHighBpm,
      targetCompliance: rep.targetCompliance,
    }));
  }

  return [];
}

export interface MergedGarminLapRow {
  readonly lapIndex: number;
  readonly wktStepIndex: number | null;
  readonly stepName: string | null;
  readonly intensityType: LapIntensity;
  readonly mergedLapCount: number;
  readonly distanceKm: number;
  readonly durationSec: number;
  readonly startOffsetSec: number;
  readonly endOffsetSec: number;
  readonly paceSecPerKm: number | null;
  readonly avgHrBpm: number | null;
  readonly maxHrBpm: number | null;
  readonly cadenceSpm: number | null;
  readonly elevationGainM: number | null;
  readonly isBestLap: boolean;
  readonly targetPaceLowSecPerKm: number | null;
  readonly targetPaceHighSecPerKm: number | null;
  readonly targetHrLowBpm: number | null;
  readonly targetHrHighBpm: number | null;
  readonly targetCompliance: IntervalTargetCompliance | null;
}

export interface MergedGarminLapsAnalysis {
  readonly laps: readonly MergedGarminLapRow[];
  readonly splitStrategy: SplitStrategy | null;
  readonly splitDiffSecPerKm: number | null;
  readonly paceConsistencyPct: number | null;
}

/**
 * Merges consecutive Garmin FIT Auto-Lap splits sharing the same `wkt_step_index`
 * so structured intervals longer than 1 km stay intact as single program steps.
 */
export function buildMergedGarminLaps(
  workout: ParsedWorkoutDto,
): MergedGarminLapsAnalysis {
  if (workout.laps.length === 0) {
    return {
      laps: [],
      splitStrategy: null,
      splitDiffSecPerKm: null,
      paceConsistencyPct: null,
    };
  }

  interface AccGroup {
    wktStepIndex: number | null;
    intensityType: LapIntensity;
    mergedLapCount: number;
    distanceM: number;
    durationSec: number;
    startOffsetSec: number;
    endOffsetSec: number;
    hrSum: number;
    hrWeight: number;
    maxHr: number | null;
    cadSum: number;
    cadWeight: number;
    elevGainSum: number;
    hasElev: boolean;
  }

  const groups: AccGroup[] = [];
  let cumSec = 0;

  for (const lap of workout.laps) {
    const startSec = cumSec;
    const dur = Math.max(0, Math.round(lap.duration_sec));
    cumSec += dur;
    const stepIdx = lap.wkt_step_index ?? null;
    const prev = groups[groups.length - 1];
    const w = lap.duration_sec > 0 ? lap.duration_sec : 1;

    if (prev && stepIdx !== null && prev.wktStepIndex === stepIdx) {
      prev.mergedLapCount += 1;
      prev.distanceM += lap.distance_m;
      prev.durationSec += lap.duration_sec;
      prev.endOffsetSec = cumSec;
      if (lap.avg_hr_bpm !== null) {
        prev.hrSum += lap.avg_hr_bpm * w;
        prev.hrWeight += w;
      }
      if (lap.max_hr_bpm !== null) {
        prev.maxHr = prev.maxHr === null ? lap.max_hr_bpm : Math.max(prev.maxHr, lap.max_hr_bpm);
      }
      if (lap.avg_cadence_spm !== null) {
        prev.cadSum += lap.avg_cadence_spm * w;
        prev.cadWeight += w;
      }
      if (lap.elevation_gain_m !== null) {
        prev.elevGainSum += lap.elevation_gain_m;
        prev.hasElev = true;
      }
    } else {
      groups.push({
        wktStepIndex: stepIdx,
        intensityType: lap.intensity_type,
        mergedLapCount: 1,
        distanceM: lap.distance_m,
        durationSec: lap.duration_sec,
        startOffsetSec: startSec,
        endOffsetSec: cumSec,
        hrSum: lap.avg_hr_bpm !== null ? lap.avg_hr_bpm * w : 0,
        hrWeight: lap.avg_hr_bpm !== null ? w : 0,
        maxHr: lap.max_hr_bpm,
        cadSum: lap.avg_cadence_spm !== null ? lap.avg_cadence_spm * w : 0,
        cadWeight: lap.avg_cadence_spm !== null ? w : 0,
        elevGainSum: lap.elevation_gain_m ?? 0,
        hasElev: lap.elevation_gain_m !== null,
      });
    }
  }

  const swSteps = workout.structured_workout?.steps ?? [];
  const stepByWktIdx = new Map<number, (typeof swSteps)[number]>();
  for (const s of swSteps) {
    if (s.wkt_step_index !== null && s.wkt_step_index !== undefined) {
      stepByWktIdx.set(s.wkt_step_index, s);
    }
  }

  const prelim = groups.map((g, idx) => {
    const matchedStep =
      (g.wktStepIndex !== null ? stepByWktIdx.get(g.wktStepIndex) : undefined) ??
      (swSteps.length === groups.length ? swSteps[idx] : undefined);

    const durRounded = Math.round(g.durationSec);
    const distKm = roundTo(g.distanceM / 1000, 2);
    const speedMps = durRounded > 0 ? g.distanceM / g.durationSec : 0;
    const paceSecPerKm = speedMps > 0.5 ? Math.round(1000 / speedMps) : null;
    const avgHr = g.hrWeight > 0 ? Math.round(g.hrSum / g.hrWeight) : null;

    const targetPaceLow = matchedStep?.target_pace_low_sec_per_km ?? null;
    const targetPaceHigh = matchedStep?.target_pace_high_sec_per_km ?? null;
    const targetHrLow = matchedStep?.target_hr_low_bpm ?? null;
    const targetHrHigh = matchedStep?.target_hr_high_bpm ?? null;

    return {
      lapIndex: idx,
      wktStepIndex: g.wktStepIndex,
      stepName: matchedStep?.step_name ?? null,
      intensityType: matchedStep?.intensity_type ?? g.intensityType,
      mergedLapCount: g.mergedLapCount,
      distanceKm: distKm,
      durationSec: durRounded,
      startOffsetSec: g.startOffsetSec,
      endOffsetSec: g.endOffsetSec,
      paceSecPerKm,
      avgHrBpm: avgHr,
      maxHrBpm: g.maxHr,
      cadenceSpm: g.cadWeight > 0 ? Math.round(g.cadSum / g.cadWeight) : null,
      elevationGainM: g.hasElev ? Math.round(g.elevGainSum) : null,
      targetPaceLowSecPerKm: targetPaceLow,
      targetPaceHighSecPerKm: targetPaceHigh,
      targetHrLowBpm: targetHrLow,
      targetHrHighBpm: targetHrHigh,
      targetCompliance: evaluateTargetCompliance({
        paceSecPerKm,
        avgHrBpm: avgHr,
        targetPaceLowSecPerKm: targetPaceLow,
        targetPaceHighSecPerKm: targetPaceHigh,
        targetHrLowBpm: targetHrLow,
        targetHrHighBpm: targetHrHigh,
      }),
    };
  });

  const qualifying = prelim.filter(
    (l): l is (typeof prelim)[number] & { paceSecPerKm: number } =>
      l.distanceKm >= 0.4 && l.paceSecPerKm !== null,
  );
  const fastestPace =
    qualifying.length > 0 ? Math.min(...qualifying.map((l) => l.paceSecPerKm)) : null;

  let bestMarked = false;
  const laps: MergedGarminLapRow[] = prelim.map((l) => {
    const isBest =
      !bestMarked &&
      fastestPace !== null &&
      l.distanceKm >= 0.4 &&
      l.paceSecPerKm === fastestPace;
    if (isBest) bestMarked = true;
    return { ...l, isBestLap: isBest };
  });

  let splitStrategy: SplitStrategy | null = null;
  let splitDiffSecPerKm: number | null = null;
  let paceConsistencyPct: number | null = null;

  if (qualifying.length >= 2) {
    const mid = Math.floor(qualifying.length / 2);
    const first = qualifying.slice(0, mid);
    const second = qualifying.slice(mid);
    const avgOf = (slice: typeof qualifying): number =>
      slice.reduce((acc, l) => acc + l.paceSecPerKm, 0) / slice.length;

    const diff = Math.round(avgOf(second) - avgOf(first));
    splitDiffSecPerKm = diff;
    splitStrategy =
      diff <= -3 ? "negative_split" : diff >= 3 ? "positive_split" : "even_split";

    const paces = qualifying.map((l) => l.paceSecPerKm);
    const meanPace = paces.reduce((a, b) => a + b, 0) / paces.length;
    const variance = paces.reduce((a, p) => a + (p - meanPace) ** 2, 0) / paces.length;
    const cvPct = (Math.sqrt(variance) / meanPace) * 100;
    paceConsistencyPct = Math.max(0, Math.min(100, roundTo(100 - cvPct, 1)));
  }

  return {
    laps,
    splitStrategy,
    splitDiffSecPerKm,
    paceConsistencyPct,
  };
}

/**
 * Computes cumulative elapsed timing offsets aligned 1-to-1 with `workout.laps`.
 */
export function computeLapTimingOffsets(
  laps: readonly ParsedLapDto[],
): LapTimingOffset[] {
  let cumSec = 0;
  return laps.map((lap) => {
    const startOffsetSec = cumSec;
    cumSec += Math.max(0, Math.round(lap.duration_sec));
    return {
      startOffsetSec,
      endOffsetSec: cumSec,
    };
  });
}
