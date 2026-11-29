/**
 * Pure mathematical & physiological calculation engine (Layer 2: Biometrics & Analytics Domain).
 * Deterministic across timezones and runtime environments.
 */

import type { SetType } from "@/domain/types/common";

export interface StrengthSetLoadInput {
  readonly setType: SetType;
  readonly repetitions: number;
  readonly weight_kg: number;
}

const WORKING_SET_TYPES: ReadonlySet<SetType> = new Set([
  "working",
  "dropset",
  "amrap",
  "failure",
]);

/**
 * Computes total mechanical Volume Load (sets * reps * weight_kg) across working sets.
 * Warmup and rest intervals are excluded from mechanical tonnage.
 */
export function computeSessionVolumeLoadKg(sets: readonly StrengthSetLoadInput[]): number {
  let totalKg = 0;
  for (const item of sets) {
    if (!WORKING_SET_TYPES.has(item.setType)) {
      continue;
    }
    if (item.repetitions <= 0 || item.weight_kg <= 0) {
      continue;
    }
    totalKg += item.repetitions * item.weight_kg;
  }
  return Math.round(totalKg * 100) / 100;
}

/**
 * Computes Epley estimated 1-Repetition Maximum (e1RM) in kilograms.
 * Returns null when repetitions <= 0, weight_kg <= 0, or repetitions > 12 (low validity).
 */
export function computeEstimated1RmKg(weight_kg: number, repetitions: number): number | null {
  if (weight_kg <= 0 || repetitions <= 0 || repetitions > 12) {
    return null;
  }
  if (repetitions === 1) {
    return Math.round(weight_kg * 100) / 100;
  }
  const e1rm = weight_kg * (1 + repetitions / 30);
  return Math.round(e1rm * 100) / 100;
}

export interface BanisterTrimpInput {
  readonly duration_sec: number;
  readonly avg_hr_bpm: number;
  readonly resting_hr_bpm: number;
  readonly max_hr_bpm: number;
  readonly biologicalSex?: "male" | "female" | "unspecified";
}

/**
 * Computes Banister sex-specific Training Impulse (TRIMP).
 */
export function computeBanisterTrimp(input: BanisterTrimpInput): number {
  const { duration_sec, avg_hr_bpm, resting_hr_bpm, max_hr_bpm, biologicalSex = "unspecified" } = input;
  if (duration_sec <= 0 || max_hr_bpm <= resting_hr_bpm || avg_hr_bpm <= resting_hr_bpm) {
    return 0;
  }

  const durationMin = duration_sec / 60;
  const clampedHr = Math.min(avg_hr_bpm, max_hr_bpm);
  const hrRatio = (clampedHr - resting_hr_bpm) / (max_hr_bpm - resting_hr_bpm);

  const coeffA = biologicalSex === "female" ? 0.86 : 0.64;
  const coeffB = biologicalSex === "female" ? 1.67 : 1.92;

  const trimp = durationMin * hrRatio * coeffA * Math.exp(coeffB * hrRatio);
  return Math.round(trimp * 100) / 100;
}

export interface EwmaAcwrResult {
  readonly acuteLoad: number;
  readonly chronicLoad: number;
  readonly acwr: number | null;
  readonly status: "insufficient_history" | "undertraining" | "optimal" | "caution" | "overload_risk";
}

/**
 * Computes Exponentially Weighted Moving Average (EWMA) 7-day Acute : 28-day Chronic Workload Ratio.
 * Expects chronological daily loads ordered oldest -> newest (1 entry per calendar day).
 */
export function computeEwmaAcwr(dailyLoads: readonly number[]): EwmaAcwrResult {
  const [initialLoad, ...subsequentLoads] = dailyLoads;
  if (initialLoad === undefined) {
    return {
      acuteLoad: 0,
      chronicLoad: 0,
      acwr: null,
      status: "insufficient_history",
    };
  }

  const lambdaAcute = 2 / (7 + 1);
  const lambdaChronic = 2 / (28 + 1);

  let acute = Math.max(0, initialLoad);
  let chronic = Math.max(0, initialLoad);

  for (const rawLoad of subsequentLoads) {
    const load = Math.max(0, rawLoad);
    acute = load * lambdaAcute + (1 - lambdaAcute) * acute;
    chronic = load * lambdaChronic + (1 - lambdaChronic) * chronic;
  }

  const roundedAcute = Math.round(acute * 100) / 100;
  const roundedChronic = Math.round(chronic * 100) / 100;

  if (dailyLoads.length < 21 || roundedChronic <= 0) {
    return {
      acuteLoad: roundedAcute,
      chronicLoad: roundedChronic,
      acwr: null,
      status: "insufficient_history",
    };
  }

  const ratio = Math.round((acute / chronic) * 100) / 100;
  let status: EwmaAcwrResult["status"] = "optimal";
  if (ratio < 0.8) {
    status = "undertraining";
  } else if (ratio <= 1.3) {
    status = "optimal";
  } else if (ratio < 1.5) {
    status = "caution";
  } else {
    status = "overload_risk";
  }

  return {
    acuteLoad: roundedAcute,
    chronicLoad: roundedChronic,
    acwr: ratio,
    status,
  };
}
