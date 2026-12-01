import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";

export interface HrZoneRange {
  readonly zone: "Z1" | "Z2" | "Z3" | "Z4" | "Z5";
  readonly label: string;
  readonly minHr_bpm: number;
  readonly maxHr_bpm: number;
}

export interface HrZoneCalibrationSummary {
  readonly observedMaxHr_bpm: number | null;
  readonly meanRestingHr_bpm: number | null;
  readonly estimatedLthr_bpm: number | null;
  readonly effectiveMaxHr_bpm: number;
  readonly effectiveRestingHr_bpm: number;
  readonly karvonenZones: readonly HrZoneRange[];
  readonly lthrZones: readonly HrZoneRange[] | null;
}

const RUNNING_SPORTS = new Set([
  "running",
  "trail_running",
  "treadmill_running",
]);

function isRunningWorkout(w: ParsedWorkoutDto): boolean {
  return RUNNING_SPORTS.has(w.sport_category);
}

export function buildKarvonenZones(
  maxHr_bpm: number,
  restingHr_bpm: number,
): readonly HrZoneRange[] {
  const safeMax = Math.max(120, Math.min(230, Math.round(maxHr_bpm)));
  const safeRest = Math.max(30, Math.min(safeMax - 30, Math.round(restingHr_bpm)));
  const hrr = safeMax - safeRest;

  const bands: readonly {
    readonly zone: HrZoneRange["zone"];
    readonly label: string;
    readonly lowPct: number;
    readonly highPct: number;
  }[] = [
    { zone: "Z1", label: "Recovery", lowPct: 0.5, highPct: 0.6 },
    { zone: "Z2", label: "Aerobic", lowPct: 0.6, highPct: 0.7 },
    { zone: "Z3", label: "Tempo", lowPct: 0.7, highPct: 0.8 },
    { zone: "Z4", label: "Threshold", lowPct: 0.8, highPct: 0.9 },
    { zone: "Z5", label: "VO2max", lowPct: 0.9, highPct: 1.0 },
  ];

  return bands.map((b, idx) => {
    const min = Math.round(safeRest + hrr * b.lowPct) + (idx > 0 ? 1 : 0);
    const max = Math.round(safeRest + hrr * b.highPct);
    return {
      zone: b.zone,
      label: b.label,
      minHr_bpm: Math.min(min, max),
      maxHr_bpm: max,
    };
  });
}

export function buildFrielLthrZones(
  lthr_bpm: number,
  maxHr_bpm: number,
): readonly HrZoneRange[] {
  const safeLthr = Math.max(100, Math.min(215, Math.round(lthr_bpm)));
  const safeMax = Math.max(safeLthr + 5, Math.min(230, Math.round(maxHr_bpm)));

  const z1Max = Math.round(safeLthr * 0.84);
  const z2Max = Math.round(safeLthr * 0.89);
  const z3Max = Math.round(safeLthr * 0.94);
  const z4Max = Math.round(safeLthr * 0.99);

  return [
    { zone: "Z1", label: "Recovery", minHr_bpm: Math.round(safeLthr * 0.65), maxHr_bpm: z1Max },
    { zone: "Z2", label: "Aerobic", minHr_bpm: z1Max + 1, maxHr_bpm: z2Max },
    { zone: "Z3", label: "Tempo", minHr_bpm: z2Max + 1, maxHr_bpm: z3Max },
    { zone: "Z4", label: "Threshold", minHr_bpm: z3Max + 1, maxHr_bpm: z4Max },
    { zone: "Z5", label: "VO2max", minHr_bpm: z4Max + 1, maxHr_bpm: safeMax },
  ];
}

/**
 * Estimates personalized HR zones (Karvonen HRR & Friel %LTHR) from historical
 * running workouts and resting heart rate biometrics.
 */
export function buildHrZoneCalibration(
  workouts: readonly ParsedWorkoutDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  profileDefaults?: {
    readonly max_hr_bpm?: number | null;
    readonly resting_hr_fallback_bpm?: number | null;
  },
): HrZoneCalibrationSummary {
  const runningWorkouts = workouts.filter(isRunningWorkout);

  let observedMaxHr: number | null = null;
  for (const w of runningWorkouts) {
    if (w.max_hr_bpm !== null && w.max_hr_bpm >= 120 && w.max_hr_bpm <= 230) {
      observedMaxHr = observedMaxHr === null ? w.max_hr_bpm : Math.max(observedMaxHr, w.max_hr_bpm);
    }
  }

  const rhrValues = dailyBiometrics
    .map((b) => b.resting_hr_bpm)
    .filter((v): v is number => v !== null && v >= 30 && v <= 120);
  const meanRestingHr =
    rhrValues.length > 0
      ? Math.round(rhrValues.reduce((a, b) => a + b, 0) / rhrValues.length)
      : null;

  const effectiveMaxHr =
    profileDefaults?.max_hr_bpm ?? observedMaxHr ?? 190;
  const effectiveRestingHr =
    profileDefaults?.resting_hr_fallback_bpm ?? meanRestingHr ?? 55;

  // Estimate LTHR from sustained >= 20 min intense running efforts.
  let estimatedLthr: number | null = null;
  for (const w of runningWorkouts) {
    if (
      w.moving_duration_sec >= 1200 &&
      w.avg_hr_bpm !== null &&
      w.avg_hr_bpm >= Math.round(effectiveMaxHr * 0.75)
    ) {
      const candidate =
        w.moving_duration_sec < 1800
          ? Math.round(w.avg_hr_bpm * 0.95)
          : Math.round(w.avg_hr_bpm);
      estimatedLthr =
        estimatedLthr === null ? candidate : Math.max(estimatedLthr, candidate);
    }
  }

  return {
    observedMaxHr_bpm: observedMaxHr,
    meanRestingHr_bpm: meanRestingHr,
    estimatedLthr_bpm: estimatedLthr,
    effectiveMaxHr_bpm: effectiveMaxHr,
    effectiveRestingHr_bpm: effectiveRestingHr,
    karvonenZones: buildKarvonenZones(effectiveMaxHr, effectiveRestingHr),
    lthrZones:
      estimatedLthr !== null ? buildFrielLthrZones(estimatedLthr, effectiveMaxHr) : null,
  };
}
