import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export interface WeeklyRunningBucket {
  readonly weekStart: string;
  readonly runCount: number;
  readonly distanceKm: number;
  readonly durationMin: number;
}

export interface PolarizedMixSummary {
  readonly totalZoneMinutes: number;
  readonly lowPct: number;
  readonly moderatePct: number;
  readonly highPct: number;
}

export interface WeeklyRunningSummary {
  readonly weeks: readonly WeeklyRunningBucket[];
  readonly totalDistanceKm: number;
  readonly totalRuns: number;
  readonly polarizedMix: PolarizedMixSummary | null;
}

export interface AerobicDriftSummary {
  readonly sampleCount: number;
  readonly avgDriftPct: number | null;
  readonly latestDriftPct: number | null;
  readonly isWellCoupled: boolean | null;
}

export interface RunningBenchmarks {
  readonly totalRuns: number;
  readonly totalDistanceKm: number;
  readonly longestRunKm: number | null;
  readonly fastest5kPaceSecPerKm: number | null;
  readonly fastest10kPaceSecPerKm: number | null;
  readonly avgCadenceSpm: number | null;
}

const RUNNING_SPORTS = new Set([
  "running",
  "trail_running",
  "treadmill_running",
]);

/**
 * Strictly identifies true running sessions while excluding walking/hiking
 * tracks (even if recorded with a trail sub-sport or slow stroll speed < 1.65 m/s).
 */
export function isRunningWorkout(w: ParsedWorkoutDto): boolean {
  if (!RUNNING_SPORTS.has(w.sport_category)) return false;
  const rawSport = (w.garmin_sport_raw ?? "").toLowerCase();
  const rawSub = (w.garmin_sub_sport_raw ?? "").toLowerCase();
  const title = (w.title ?? "").toLowerCase();
  if (
    rawSport.includes("walk") ||
    rawSport.includes("hik") ||
    rawSub.includes("walk") ||
    rawSub.includes("hik") ||
    title.includes("walk") ||
    title.includes("camminat") ||
    title.includes("trek")
  ) {
    return false;
  }
  if (w.avg_speed_mps !== null && w.avg_speed_mps > 0 && w.avg_speed_mps < 1.65) {
    return false;
  }
  return true;
}

function isRunning(w: ParsedWorkoutDto): boolean {
  return isRunningWorkout(w);
}

function isoWeekMonday(localDate: string): string {
  const ms = Date.parse(`${localDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return localDate;
  const d = new Date(ms);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d.toISOString().slice(0, 10);
}

export function buildWeeklyRunningSummary(
  workouts: readonly ParsedWorkoutDto[],
  maxWeeks = 8,
): WeeklyRunningSummary {
  const runs = workouts.filter(isRunning);
  const byWeek = new Map<
    string,
    { runCount: number; distanceM: number; durationSec: number }
  >();

  let zLowSec = 0;
  let zModSec = 0;
  let zHighSec = 0;
  let totalDistanceM = 0;

  for (const w of runs) {
    const wk = isoWeekMonday(w.local_date);
    const cur = byWeek.get(wk) ?? { runCount: 0, distanceM: 0, durationSec: 0 };
    cur.runCount += 1;
    cur.distanceM += w.distance_m;
    cur.durationSec += w.moving_duration_sec;
    byWeek.set(wk, cur);

    totalDistanceM += w.distance_m;
    const zones = w.hr_zone_seconds;
    zLowSec += zones.z1 + zones.z2;
    zModSec += zones.z3;
    zHighSec += zones.z4 + zones.z5;
  }

  const weeks: WeeklyRunningBucket[] = Array.from(byWeek.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-maxWeeks)
    .map(([weekStart, agg]) => ({
      weekStart,
      runCount: agg.runCount,
      distanceKm: Math.round((agg.distanceM / 1000) * 10) / 10,
      durationMin: Math.round(agg.durationSec / 60),
    }));

  const totalZoneSec = zLowSec + zModSec + zHighSec;
  const polarizedMix: PolarizedMixSummary | null =
    totalZoneSec > 0
      ? {
          totalZoneMinutes: Math.round(totalZoneSec / 60),
          lowPct: Math.round((zLowSec / totalZoneSec) * 100),
          moderatePct: Math.round((zModSec / totalZoneSec) * 100),
          highPct: Math.round((zHighSec / totalZoneSec) * 100),
        }
      : null;

  return {
    weeks,
    totalDistanceKm: Math.round((totalDistanceM / 1000) * 10) / 10,
    totalRuns: runs.length,
    polarizedMix,
  };
}

/**
 * Computes first-half vs. second-half Aerobic Decoupling (Pa:HR drift %) across
 * steady running sessions >= 30 min that contain >= 2 laps with HR and speed.
 */
export function buildAerobicDriftSummary(
  workouts: readonly ParsedWorkoutDto[],
): AerobicDriftSummary {
  const runs = workouts
    .filter((w) => isRunning(w) && w.moving_duration_sec >= 1800 && w.laps.length >= 2)
    .sort((a, b) => a.local_date.localeCompare(b.local_date));

  const drifts: number[] = [];

  for (const run of runs) {
    const validLaps = run.laps.filter(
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
    if (validLaps.length < 2) continue;

    const midIdx = Math.floor(validLaps.length / 2);
    const firstHalf = validLaps.slice(0, midIdx);
    const secondHalf = validLaps.slice(midIdx);

    const halfStats = (
      slice: typeof validLaps,
    ): { ef: number; avgSpeed: number } | null => {
      let durSum = 0;
      let weightedSpeed = 0;
      let weightedHr = 0;
      for (const l of slice) {
        const d = Number(l.duration_sec);
        durSum += d;
        weightedSpeed += Number(l.avg_speed_mps) * d;
        weightedHr += Number(l.avg_hr_bpm) * d;
      }
      if (durSum <= 0 || weightedHr <= 0) return null;
      const avgSpeed = weightedSpeed / durSum;
      const hr = weightedHr / durSum;
      return { ef: (avgSpeed * 60) / hr, avgSpeed };
    };

    const h1 = halfStats(firstHalf);
    const h2 = halfStats(secondHalf);
    if (h1 && h2 && h1.ef > 0 && h1.avgSpeed > 0) {
      // Only compute aerobic decoupling on steady-state runs (<= 15% speed shift between halves).
      const speedShiftRatio = Math.abs(h2.avgSpeed - h1.avgSpeed) / h1.avgSpeed;
      if (speedShiftRatio <= 0.15) {
        const driftPct = Math.round(((h1.ef - h2.ef) / h1.ef) * 1000) / 10;
        if (driftPct >= -25 && driftPct <= 40) {
          drifts.push(driftPct);
        }
      }
    }
  }

  if (drifts.length === 0) {
    return {
      sampleCount: 0,
      avgDriftPct: null,
      latestDriftPct: null,
      isWellCoupled: null,
    };
  }

  const avgDriftPct =
    Math.round((drifts.reduce((a, b) => a + b, 0) / drifts.length) * 10) / 10;
  const latestDriftPct = drifts[drifts.length - 1] ?? null;

  return {
    sampleCount: drifts.length,
    avgDriftPct,
    latestDriftPct,
    isWellCoupled: avgDriftPct <= 5.0,
  };
}

export function buildRunningBenchmarks(
  workouts: readonly ParsedWorkoutDto[],
): RunningBenchmarks {
  const runs = workouts.filter(isRunning);
  if (runs.length === 0) {
    return {
      totalRuns: 0,
      totalDistanceKm: 0,
      longestRunKm: null,
      fastest5kPaceSecPerKm: null,
      fastest10kPaceSecPerKm: null,
      avgCadenceSpm: null,
    };
  }

  let totalDistanceM = 0;
  let longestM = 0;
  let fastest5k: number | null = null;
  let fastest10k: number | null = null;
  const cadences: number[] = [];

  for (const r of runs) {
    totalDistanceM += r.distance_m;
    if (r.distance_m > longestM) longestM = r.distance_m;

    if (r.avg_speed_mps !== null && r.avg_speed_mps > 0.5) {
      const pace = Math.round(1000 / r.avg_speed_mps);
      if (r.distance_m >= 4800) {
        fastest5k = fastest5k === null ? pace : Math.min(fastest5k, pace);
      }
      if (r.distance_m >= 9800) {
        fastest10k = fastest10k === null ? pace : Math.min(fastest10k, pace);
      }
    }

    if (r.avg_cadence_spm !== null && r.avg_cadence_spm > 40) {
      cadences.push(r.avg_cadence_spm < 120 ? r.avg_cadence_spm * 2 : r.avg_cadence_spm);
    }
  }

  return {
    totalRuns: runs.length,
    totalDistanceKm: Math.round((totalDistanceM / 1000) * 10) / 10,
    longestRunKm: longestM > 0 ? Math.round((longestM / 1000) * 10) / 10 : null,
    fastest5kPaceSecPerKm: fastest5k,
    fastest10kPaceSecPerKm: fastest10k,
    avgCadenceSpm:
      cadences.length > 0
        ? Math.round(cadences.reduce((a, b) => a + b, 0) / cadences.length)
        : null,
  };
}
