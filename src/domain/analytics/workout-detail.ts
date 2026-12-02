import { computeAerobicEfficiencyFactor } from "@/domain/analytics/correlation-forecast";
import { isRunningWorkout } from "@/domain/analytics/running-insights";
import type { HrZoneRange } from "@/domain/analytics/zone-calibration";
import {
  decodeGooglePolyline,
  haversineDistanceMeters,
  type LatLngTuple,
} from "@/domain/ingestion/polyline";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export type RunSessionType =
  | "recovery"
  | "easy_aerobic"
  | "long_run"
  | "tempo"
  | "threshold_intervals";

export type SplitStrategy = "negative_split" | "even_split" | "positive_split";

export interface EnrichedRunLap {
  readonly lapIndex: number;
  readonly distanceKm: number;
  readonly durationSec: number;
  readonly paceSecPerKm: number | null;
  readonly avgHr_bpm: number | null;
  readonly maxHr_bpm: number | null;
  readonly cadenceSpm: number | null;
  readonly elevationGain_m: number | null;
  readonly intensityType: string;
  readonly isBestLap: boolean;
}

export interface EnrichedZoneShare {
  readonly zone: "Z1" | "Z2" | "Z3" | "Z4" | "Z5";
  readonly label: string;
  readonly minHr_bpm: number;
  readonly maxHr_bpm: number;
  readonly durationSec: number;
  readonly sharePct: number;
}

export type CardiacDriftStatus =
  | "coupled"
  | "high_drift"
  | "non_steady"
  | "sensor_dropout"
  | "too_short";

export interface SingleRunDetailAnalysis {
  readonly sessionType: RunSessionType;
  readonly efficiencyFactor: number | null;
  readonly ef30dMean: number | null;
  readonly efDeltaPct: number | null;
  readonly cardiacDriftPct: number | null;
  readonly driftStatus: CardiacDriftStatus;
  readonly pausedDurationSec: number;
  readonly cadenceSpm: number | null;
  readonly strideLength_m: number | null;
  readonly splits: readonly EnrichedRunLap[];
  readonly splitDiffSecPerKm: number | null;
  readonly splitStrategy: SplitStrategy | null;
  readonly paceConsistencyPct: number | null;
  readonly zoneBreakdown: readonly EnrichedZoneShare[];
}

export interface RouteKmMarker {
  readonly km: number;
  readonly lat: number;
  readonly lng: number;
}

export interface ExtractedRouteGeometry {
  readonly coordinates: readonly LatLngTuple[];
  readonly startPoint: LatLngTuple;
  readonly endPoint: LatLngTuple;
  readonly kmMarkers: readonly RouteKmMarker[];
  readonly totalTrackDistance_m: number;
  readonly isPrivacyTrimmed: boolean;
}

function dayDiff(fromDate: string, toDate: string): number {
  const ms = Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function classifyRunSessionType(workout: ParsedWorkoutDto): RunSessionType {
  const z = workout.hr_zone_seconds;
  const totalZ = z.z1 + z.z2 + z.z3 + z.z4 + z.z5;

  if (totalZ > 0) {
    const highShare = (z.z4 + z.z5) / totalZ;
    const modHighShare = (z.z3 + z.z4 + z.z5) / totalZ;
    const z1Share = z.z1 / totalZ;

    if (highShare >= 0.2) {
      return "threshold_intervals";
    }
    if (modHighShare >= 0.35 && workout.distance_m < 14_000) {
      return "tempo";
    }
    if (workout.distance_m >= 13_000 || workout.moving_duration_sec >= 4_500) {
      return "long_run";
    }
    if (workout.moving_duration_sec <= 2_400 && z1Share >= 0.5) {
      return "recovery";
    }
  } else if (workout.distance_m >= 13_000 || workout.moving_duration_sec >= 4_500) {
    return "long_run";
  }

  return "easy_aerobic";
}

function computeSingleWorkoutDrift(
  workout: ParsedWorkoutDto,
): { readonly driftPct: number | null; readonly status: CardiacDriftStatus } {
  if (workout.moving_duration_sec < 1800 || workout.laps.length < 2) {
    return { driftPct: null, status: "too_short" };
  }
  const validLaps = workout.laps.filter(
    (l) =>
      l.intensity_type !== "warmup" &&
      l.intensity_type !== "rest" &&
      l.intensity_type !== "recovery" &&
      l.intensity_type !== "cooldown" &&
      l.distance_m >= 400 &&
      l.duration_sec >= 60 &&
      l.avg_hr_bpm !== null &&
      l.avg_hr_bpm > 60 &&
      l.avg_speed_mps !== null &&
      l.avg_speed_mps >= 1.8,
  );
  if (validLaps.length < 2) {
    return { driftPct: null, status: "too_short" };
  }

  const mid = Math.floor(validLaps.length / 2);
  const firstHalf = validLaps.slice(0, mid);
  const secondHalf = validLaps.slice(mid);

  const halfStats = (
    slice: typeof validLaps,
  ): { ef: number; avgSpeed: number } | null => {
    let dur = 0;
    let wSpeed = 0;
    let wHr = 0;
    for (const l of slice) {
      const d = Number(l.duration_sec);
      dur += d;
      wSpeed += Number(l.avg_speed_mps) * d;
      wHr += Number(l.avg_hr_bpm) * d;
    }
    if (dur <= 0 || wHr <= 0) return null;
    const avgSpeed = wSpeed / dur;
    return { ef: (avgSpeed * 60) / (wHr / dur), avgSpeed };
  };

  const h1 = halfStats(firstHalf);
  const h2 = halfStats(secondHalf);
  if (!h1 || !h2 || h1.ef <= 0 || h1.avgSpeed <= 0) {
    return { driftPct: null, status: "too_short" };
  }

  // Reject non-steady sessions (e.g., warmup + 5k PR test, intervals, fartlek).
  const speedShiftRatio = Math.abs(h2.avgSpeed - h1.avgSpeed) / h1.avgSpeed;
  if (speedShiftRatio > 0.15) {
    return { driftPct: null, status: "non_steady" };
  }

  const driftPct = Math.round(((h1.ef - h2.ef) / h1.ef) * 1000) / 10;
  // At steady pace, extreme negative drift (< -25%) indicates optical wrist HR dropout / sub-harmonic lock.
  if (driftPct < -25) {
    return { driftPct: null, status: "sensor_dropout" };
  }
  return {
    driftPct,
    status: driftPct <= 5 ? "coupled" : "high_drift",
  };
}

export function analyzeSingleRunDetail(
  workout: ParsedWorkoutDto,
  allWorkouts: readonly ParsedWorkoutDto[],
  calibratedZones: readonly HrZoneRange[],
): SingleRunDetailAnalysis {
  const sessionType = classifyRunSessionType(workout);
  const ef = computeAerobicEfficiencyFactor(workout.avg_speed_mps, workout.avg_hr_bpm);

  // Rolling 30-day peer running EF comparison (excluding identical source_file_hash).
  const peerEfs: number[] = [];
  for (const w of allWorkouts) {
    if (
      !isRunningWorkout(w) ||
      w.source_file_hash === workout.source_file_hash
    ) {
      continue;
    }
    const diff = dayDiff(w.local_date, workout.local_date);
    if (diff >= -3 && diff <= 30) {
      const peerEf = computeAerobicEfficiencyFactor(w.avg_speed_mps, w.avg_hr_bpm);
      if (peerEf !== null) peerEfs.push(peerEf);
    }
  }

  const ef30dMean =
    peerEfs.length > 0
      ? Math.round((peerEfs.reduce((a, b) => a + b, 0) / peerEfs.length) * 100) / 100
      : null;
  const efDeltaPct =
    ef !== null && ef30dMean !== null && ef30dMean > 0
      ? Math.round(((ef - ef30dMean) / ef30dMean) * 1000) / 10
      : null;

  const drift = computeSingleWorkoutDrift(workout);
  const pausedDurationSec = Math.max(0, workout.elapsed_duration_sec - workout.moving_duration_sec);

  const cadenceSpm =
    workout.avg_cadence_spm !== null && workout.avg_cadence_spm > 40
      ? workout.avg_cadence_spm < 120
        ? workout.avg_cadence_spm * 2
        : workout.avg_cadence_spm
      : null;

  // Enrich splits (excluding zero/trivial laps < 10m) & detect fastest active lap (>= 400m).
  const nonZeroLaps = workout.laps.filter((l) => l.distance_m >= 10);
  let bestPace: number | null = null;
  let bestLapIdx = -1;
  const prelimLaps = nonZeroLaps.map((l, idx) => {
    const pace =
      l.avg_speed_mps !== null && l.avg_speed_mps > 0.5
        ? Math.round(1000 / l.avg_speed_mps)
        : l.distance_m > 50 && l.duration_sec > 0
          ? Math.round(l.duration_sec / (l.distance_m / 1000))
          : null;

    if (pace !== null && l.distance_m >= 400) {
      if (bestPace === null || pace < bestPace) {
        bestPace = pace;
        bestLapIdx = idx;
      }
    }

    const lapCadence =
      l.avg_cadence_spm !== null && l.avg_cadence_spm > 40
        ? l.avg_cadence_spm < 120
          ? l.avg_cadence_spm * 2
          : l.avg_cadence_spm
        : null;

    return {
      lapIndex: idx,
      distanceKm: Math.round((l.distance_m / 1000) * 100) / 100,
      durationSec: Math.round(l.duration_sec),
      paceSecPerKm: pace,
      avgHr_bpm: l.avg_hr_bpm,
      maxHr_bpm: l.max_hr_bpm,
      cadenceSpm: lapCadence,
      elevationGain_m: l.elevation_gain_m,
      intensityType: l.intensity_type,
    };
  });

  const splits: EnrichedRunLap[] = prelimLaps.map((l) => ({
    ...l,
    isBestLap: l.lapIndex === bestLapIdx && bestLapIdx >= 0,
  }));

  // Split strategy (2nd half vs 1st half pace) and Pace Consistency (100 - CV%).
  const activeScoredLaps = splits.filter(
    (s): s is EnrichedRunLap & { paceSecPerKm: number } =>
      s.paceSecPerKm !== null && s.distanceKm >= 0.4,
  );

  let splitDiffSecPerKm: number | null = null;
  let splitStrategy: SplitStrategy | null = null;
  let paceConsistencyPct: number | null = null;

  if (activeScoredLaps.length >= 2) {
    const mid = Math.floor(activeScoredLaps.length / 2);
    const first = activeScoredLaps.slice(0, mid);
    const second = activeScoredLaps.slice(mid);

    const meanPace = (arr: typeof activeScoredLaps): number => {
      const dist = arr.reduce((a, b) => a + b.distanceKm, 0);
      const dur = arr.reduce((a, b) => a + b.durationSec, 0);
      const firstPace = arr[0]?.paceSecPerKm ?? 0;
      return dist > 0 ? dur / dist : firstPace;
    };

    const p1 = meanPace(first);
    const p2 = meanPace(second);
    splitDiffSecPerKm = Math.round(p2 - p1);
    if (splitDiffSecPerKm < -3) splitStrategy = "negative_split";
    else if (splitDiffSecPerKm > 3) splitStrategy = "positive_split";
    else splitStrategy = "even_split";

    const paces = activeScoredLaps.map((s) => s.paceSecPerKm);
    const avg = paces.reduce((a, b) => a + b, 0) / paces.length;
    const variance =
      paces.reduce((acc, val) => acc + (val - avg) * (val - avg), 0) / paces.length;
    const cvPct = avg > 0 ? (Math.sqrt(variance) / avg) * 100 : 0;
    paceConsistencyPct = Math.round(Math.max(0, Math.min(100, 100 - cvPct)) * 10) / 10;
  }

  // Proportional HR Zone breakdown.
  const zSec = workout.hr_zone_seconds;
  const zoneKeyMap: Record<EnrichedZoneShare["zone"], number> = {
    Z1: zSec.z1,
    Z2: zSec.z2,
    Z3: zSec.z3,
    Z4: zSec.z4,
    Z5: zSec.z5,
  };
  const totalZoneSec = zSec.z1 + zSec.z2 + zSec.z3 + zSec.z4 + zSec.z5;

  const zoneBreakdown: EnrichedZoneShare[] = calibratedZones.map((cz) => {
    const sec = zoneKeyMap[cz.zone];
    return {
      zone: cz.zone,
      label: cz.label,
      minHr_bpm: cz.minHr_bpm,
      maxHr_bpm: cz.maxHr_bpm,
      durationSec: sec,
      sharePct: totalZoneSec > 0 ? Math.round((sec / totalZoneSec) * 1000) / 10 : 0,
    };
  });

  return {
    sessionType,
    efficiencyFactor: ef,
    ef30dMean,
    efDeltaPct,
    cardiacDriftPct: drift.driftPct,
    driftStatus: drift.status,
    pausedDurationSec,
    cadenceSpm,
    strideLength_m: workout.avg_stride_length_m,
    splits,
    splitDiffSecPerKm,
    splitStrategy,
    paceConsistencyPct,
    zoneBreakdown,
  };
}

/**
 * Decodes a Google route polyline, optionally trims start/end privacy buffer meters,
 * and computes interpolated WGS84 kilometer markers (`1 km`, `2 km`, ...).
 */
export function extractRouteGeometry(
  encodedPolyline: string | null,
  trimPrivacyMeters = 0,
): ExtractedRouteGeometry | null {
  if (!encodedPolyline) return null;
  const rawCoords = decodeGooglePolyline(encodedPolyline);
  if (rawCoords.length < 2) return null;

  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < rawCoords.length; i++) {
    const prev = rawCoords[i - 1];
    const curr = rawCoords[i];
    if (!prev || !curr) continue;
    total += haversineDistanceMeters(prev, curr);
    cumDist.push(total);
  }

  // Compute km markers along the untrimmed track so kilometer distances remain exact.
  const allKmMarkers: RouteKmMarker[] = [];
  let nextKmMeters = 1000;
  for (let i = 1; i < rawCoords.length; i++) {
    const d0 = cumDist[i - 1];
    const d1 = cumDist[i];
    const p0 = rawCoords[i - 1];
    const p1 = rawCoords[i];
    if (d0 === undefined || d1 === undefined || !p0 || !p1) continue;
    while (d1 >= nextKmMeters && d1 > d0) {
      const ratio = (nextKmMeters - d0) / (d1 - d0);
      const lat = p0[0] + (p1[0] - p0[0]) * ratio;
      const lng = p0[1] + (p1[1] - p0[1]) * ratio;
      allKmMarkers.push({
        km: Math.round(nextKmMeters / 1000),
        lat: Math.round(lat * 1e6) / 1e6,
        lng: Math.round(lng * 1e6) / 1e6,
      });
      nextKmMeters += 1000;
    }
  }

  const safeTrim = Math.max(0, trimPrivacyMeters);
  const canTrim = safeTrim > 0 && total > safeTrim * 2.5;

  let visibleCoords: LatLngTuple[] = [...rawCoords];
  let visibleMarkers = allKmMarkers;

  if (canTrim) {
    const minD = safeTrim;
    const maxD = total - safeTrim;
    const filtered = rawCoords.filter((_, idx) => {
      const d = cumDist[idx] ?? 0;
      return d >= minD && d <= maxD;
    });
    if (filtered.length >= 2) {
      visibleCoords = filtered;
      visibleMarkers = allKmMarkers.filter(
        (m) => m.km * 1000 >= minD && m.km * 1000 <= maxD,
      );
    }
  }

  const startPoint = visibleCoords[0];
  const endPoint = visibleCoords[visibleCoords.length - 1];
  if (!startPoint || !endPoint) return null;

  return {
    coordinates: visibleCoords,
    startPoint,
    endPoint,
    kmMarkers: visibleMarkers,
    totalTrackDistance_m: Math.round(total),
    isPrivacyTrimmed: canTrim && visibleCoords.length < rawCoords.length,
  };
}
