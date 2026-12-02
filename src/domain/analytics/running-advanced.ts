/**
 * Advanced Running Analytics: Race Time Predictions (Riegel / VO2max),
 * Grade Adjusted Pace (GAP), and Head-to-Head Run Comparison
 * (Layer 2: Core Biometrics & Analytics Domain).
 */

import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import type { RunningBenchmarks } from "@/domain/analytics/running-insights";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export interface RacePredictionEntry {
  readonly distanceLabel: "5K" | "10K" | "Half Marathon" | "Marathon";
  readonly distanceKm: number;
  readonly predictedTimeSec: number;
  readonly predictedPaceSecPerKm: number;
}

export interface TrainingPaceZones {
  readonly easyPaceSecPerKm: number;
  readonly tempoPaceSecPerKm: number;
  readonly thresholdPaceSecPerKm: number;
}

export interface RacePredictionsSummary {
  readonly source: "5k_benchmark" | "10k_benchmark" | "vo2max";
  readonly predictions: readonly RacePredictionEntry[];
  readonly trainingPaces: TrainingPaceZones;
}

export interface RunComparisonDelta {
  readonly runA: ParsedWorkoutDto;
  readonly runB: ParsedWorkoutDto;
  readonly distanceDeltaM: number;
  readonly durationDeltaSec: number;
  readonly paceASecPerKm: number | null;
  readonly paceBSecPerKm: number | null;
  readonly paceDeltaSecPerKm: number | null;
  readonly gapASecPerKm: number | null;
  readonly gapBSecPerKm: number | null;
  readonly gapDeltaSecPerKm: number | null;
  readonly hrDeltaBpm: number | null;
  readonly efA: number | null;
  readonly efB: number | null;
  readonly efDelta: number | null;
  readonly cadenceDeltaSpm: number | null;
  readonly elevationDeltaM: number | null;
  readonly trimpDelta: number | null;
}

const RIEGEL_EXPONENT = 1.06;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Estimates Grade Adjusted Pace (sec/km) using a polynomial energy-cost curve
 * derived from Minetti et al. (2002) for net average grade.
 * Returns `null` when distance or duration is invalid.
 */
export function computeGradeAdjustedPaceSecPerKm(
  distance_m: number,
  movingDuration_sec: number,
  elevationGain_m: number | null,
  elevationLoss_m: number | null,
): number | null {
  if (distance_m <= 100 || movingDuration_sec <= 0) return null;
  const flatPaceSecPerKm = movingDuration_sec / (distance_m / 1000);
  if (!Number.isFinite(flatPaceSecPerKm) || flatPaceSecPerKm <= 0) return null;

  const gain = Math.max(0, elevationGain_m ?? 0);
  const loss = Math.max(0, elevationLoss_m ?? 0);
  // Effective grade accounts for uphill penalty and partial downhill recovery
  const netGrade = Math.max(-0.25, Math.min(0.25, (gain - 0.5 * loss) / distance_m));
  if (Math.abs(netGrade) < 0.002) {
    return Math.round(flatPaceSecPerKm);
  }

  // Minetti-style relative metabolic cost multiplier normalized to flat (1.0)
  const g = netGrade;
  const costRatio =
    1 + 3.4 * g + 16.5 * g * g;
  const clampedRatio = Math.max(0.75, Math.min(2.6, costRatio));
  return Math.round(flatPaceSecPerKm / clampedRatio);
}

/**
 * Computes GAP-based Aerobic Efficiency Factor: `(gap_speed_m_per_min) / avg_hr_bpm`.
 */
export function computeGapEfficiencyFactor(
  distance_m: number,
  movingDuration_sec: number,
  elevationGain_m: number | null,
  elevationLoss_m: number | null,
  avgHr_bpm: number | null,
): number | null {
  if (avgHr_bpm === null || avgHr_bpm < 20) return null;
  const gapSecPerKm = computeGradeAdjustedPaceSecPerKm(
    distance_m,
    movingDuration_sec,
    elevationGain_m,
    elevationLoss_m,
  );
  if (gapSecPerKm === null || gapSecPerKm <= 0) return null;
  const gapSpeedMetersPerMin = (1000 / gapSecPerKm) * 60;
  return roundTo(gapSpeedMetersPerMin / avgHr_bpm, 3);
}

/**
 * Predicts equivalent race times (`5K`, `10K`, `Half Marathon`, `Marathon`) and
 * training paces using Riegel's formula from 5k/10k benchmarks, or falling back
 * to a VO2max-derived 5K estimate when benchmarks are absent.
 */
export function predictRaceTimes(
  benchmarks: RunningBenchmarks,
  latestVo2max: number | null,
): RacePredictionsSummary | null {
  let baseDistanceKm: number | null = null;
  let baseTimeSec: number | null = null;
  let source: RacePredictionsSummary["source"] | null = null;

  if (benchmarks.fastest5kPaceSecPerKm !== null && benchmarks.fastest5kPaceSecPerKm > 0) {
    baseDistanceKm = 5;
    baseTimeSec = benchmarks.fastest5kPaceSecPerKm * 5;
    source = "5k_benchmark";
  } else if (benchmarks.fastest10kPaceSecPerKm !== null && benchmarks.fastest10kPaceSecPerKm > 0) {
    baseDistanceKm = 10;
    baseTimeSec = benchmarks.fastest10kPaceSecPerKm * 10;
    source = "10k_benchmark";
  } else if (latestVo2max !== null && latestVo2max >= 25 && latestVo2max <= 85) {
    // Approximate 5K velocity (m/min) from Daniels/Gilbert VO2max relationship
    const velocityMPerMin = 29.54 + 5.000663 * latestVo2max - 0.007546 * latestVo2max * latestVo2max;
    // Actually Daniels formula gives velocity at VO2max (~95% 5K intensity)
    const fiveKSpeedMps = ((velocityMPerMin * 0.94) / 60);
    if (fiveKSpeedMps > 1.5) {
      baseDistanceKm = 5;
      baseTimeSec = 5000 / fiveKSpeedMps;
      source = "vo2max";
    }
  }

  if (baseDistanceKm === null || baseTimeSec === null || source === null) {
    return null;
  }

  const targets: readonly { label: RacePredictionEntry["distanceLabel"]; km: number }[] = [
    { label: "5K", km: 5 },
    { label: "10K", km: 10 },
    { label: "Half Marathon", km: 21.0975 },
    { label: "Marathon", km: 42.195 },
  ];

  const predictions: RacePredictionEntry[] = targets.map((t) => {
    const predictedTimeSec = Math.round(
      baseTimeSec * (t.km / baseDistanceKm) ** RIEGEL_EXPONENT,
    );
    return {
      distanceLabel: t.label,
      distanceKm: t.km,
      predictedTimeSec,
      predictedPaceSecPerKm: Math.round(predictedTimeSec / t.km),
    };
  });

  const tenKPace = predictions[1]?.predictedPaceSecPerKm ?? 300;
  const marathonPace = predictions[3]?.predictedPaceSecPerKm ?? 330;

  return {
    source,
    predictions,
    trainingPaces: {
      easyPaceSecPerKm: Math.round(marathonPace * 1.15),
      tempoPaceSecPerKm: Math.round(marathonPace * 0.98),
      thresholdPaceSecPerKm: Math.round(tenKPace * 1.03),
    },
  };
}

function paceFromWorkout(w: ParsedWorkoutDto): number | null {
  if (w.avg_speed_mps !== null && w.avg_speed_mps > 0.4) {
    return Math.round(1000 / w.avg_speed_mps);
  }
  if (w.distance_m > 100 && w.moving_duration_sec > 0) {
    return Math.round(w.moving_duration_sec / (w.distance_m / 1000));
  }
  return null;
}

/**
 * Compares two running workouts (`runA` baseline vs `runB` target), returning
 * absolute deltas (`runB - runA`).
 */
export function compareTwoRuns(
  runA: ParsedWorkoutDto & { readonly trimp_banister?: number | null },
  runB: ParsedWorkoutDto & { readonly trimp_banister?: number | null },
): RunComparisonDelta {
  const paceA = paceFromWorkout(runA);
  const paceB = paceFromWorkout(runB);
  const gapA = computeGradeAdjustedPaceSecPerKm(
    runA.distance_m,
    runA.moving_duration_sec,
    runA.elevation_gain_m,
    runA.elevation_loss_m,
  );
  const gapB = computeGradeAdjustedPaceSecPerKm(
    runB.distance_m,
    runB.moving_duration_sec,
    runB.elevation_gain_m,
    runB.elevation_loss_m,
  );
  const efA = computeAerobicEfficiencyFactor(runA.avg_speed_mps, runA.avg_hr_bpm);
  const efB = computeAerobicEfficiencyFactor(runB.avg_speed_mps, runB.avg_hr_bpm);

  return {
    runA,
    runB,
    distanceDeltaM: Math.round(runB.distance_m - runA.distance_m),
    durationDeltaSec: Math.round(runB.moving_duration_sec - runA.moving_duration_sec),
    paceASecPerKm: paceA,
    paceBSecPerKm: paceB,
    paceDeltaSecPerKm: paceA !== null && paceB !== null ? paceB - paceA : null,
    gapASecPerKm: gapA,
    gapBSecPerKm: gapB,
    gapDeltaSecPerKm: gapA !== null && gapB !== null ? gapB - gapA : null,
    hrDeltaBpm:
      runA.avg_hr_bpm !== null && runB.avg_hr_bpm !== null
        ? Math.round(runB.avg_hr_bpm - runA.avg_hr_bpm)
        : null,
    efA,
    efB,
    efDelta: efA !== null && efB !== null ? roundTo(efB - efA, 3) : null,
    cadenceDeltaSpm:
      runA.avg_cadence_spm !== null && runB.avg_cadence_spm !== null
        ? Math.round(runB.avg_cadence_spm - runA.avg_cadence_spm)
        : null,
    elevationDeltaM:
      runA.elevation_gain_m !== null && runB.elevation_gain_m !== null
        ? Math.round(runB.elevation_gain_m - runA.elevation_gain_m)
        : null,
    trimpDelta:
      runA.trimp_banister !== undefined &&
      runA.trimp_banister !== null &&
      runB.trimp_banister !== undefined &&
      runB.trimp_banister !== null
        ? roundTo(runB.trimp_banister - runA.trimp_banister, 1)
        : null,
  };
}
