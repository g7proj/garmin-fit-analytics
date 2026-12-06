/**
 * Pure Overview Analytics: Daily Actionable Brief & Body Composition Trend
 * (Layer 2: Core Biometrics & Analytics Domain).
 */

import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { WellnessKpiSummary } from "@/domain/biometrics/wellness-insights";

export interface ReadinessBriefInput {
  readonly score: number | null;
  readonly band: "peak" | "ready" | "moderate" | "recover" | "insufficient_data";
}

export interface AcwrBriefInput {
  readonly acwr: number | null;
}

export type ActionBriefStatus = "go" | "caution" | "recover";

export type ActionBriefReasonCode =
  | "readiness_optimal"
  | "readiness_moderate"
  | "readiness_low"
  | "acwr_overload"
  | "acwr_underload"
  | "respiration_elevated"
  | "hrv_suppressed"
  | "sleep_debt_high"
  | "circadian_irregular"
  | "hydration_low"
  | "aggressive_deficit";

export interface DailyActionBriefBodyCompFlags {
  readonly hydrationAlert?: boolean;
  readonly aggressiveDeficitAlert?: boolean;
}

export interface DailyActionBrief {
  readonly status: ActionBriefStatus;
  readonly reasons: readonly ActionBriefReasonCode[];
}

export interface BodyCompositionPoint {
  readonly calendar_date: string;
  readonly body_mass_kg: number;
  readonly body_fat_pct: number | null;
}

export interface BodyCompositionSummary {
  readonly latestMassKg: number | null;
  readonly latestDate: string | null;
  readonly rolling7dMassKg: number | null;
  readonly rolling14dMassKg: number | null;
  readonly massDeltaVs14dKg: number | null;
  readonly latestBodyFatPct: number | null;
  readonly latestLeanMassKg: number | null;
  readonly latestBoneMassKg: number | null;
  readonly latestWaterMassKg: number | null;
  readonly latestWaterPct: number | null;
  readonly latestBmrKcal: number | null;
  readonly avgActiveKcal7d: number | null;
  readonly points: readonly BodyCompositionPoint[];
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function meanOf(values: readonly number[], decimals = 1): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return roundTo(sum / values.length, decimals);
}

/**
 * Synthesizes readiness, ACWR workload, HRV deviation, sleep debt, circadian
 * regularity, and respiration alerts into an actionable daily training brief.
 */
export function buildDailyActionBrief(
  readiness: ReadinessBriefInput,
  acwr: AcwrBriefInput,
  wellness: WellnessKpiSummary,
  bodyCompFlags?: DailyActionBriefBodyCompFlags,
): DailyActionBrief {
  const reasons: ActionBriefReasonCode[] = [];
  let recoverFlags = 0;
  let cautionFlags = 0;

  if (readiness.band === "recover") {
    reasons.push("readiness_low");
    recoverFlags += 1;
  } else if (readiness.band === "moderate") {
    reasons.push("readiness_moderate");
    cautionFlags += 1;
  } else if (readiness.band === "peak" || readiness.band === "ready") {
    reasons.push("readiness_optimal");
  }

  if (acwr.acwr !== null) {
    if (acwr.acwr > 1.4) {
      reasons.push("acwr_overload");
      recoverFlags += 1;
    } else if (acwr.acwr < 0.8) {
      reasons.push("acwr_underload");
    }
  }

  if (wellness.respiration_alert) {
    reasons.push("respiration_elevated");
    recoverFlags += 1;
  }

  if (wellness.hrv_delta_vs_30d_pct !== null && wellness.hrv_delta_vs_30d_pct <= -12) {
    reasons.push("hrv_suppressed");
    cautionFlags += 1;
  }

  if (wellness.sleep_debt_7d_sec !== null && wellness.sleep_debt_7d_sec > 10_800) {
    reasons.push("sleep_debt_high");
    cautionFlags += 1;
  }

  if (wellness.circadian.status === "irregular") {
    reasons.push("circadian_irregular");
    cautionFlags += 1;
  }

  if (bodyCompFlags?.aggressiveDeficitAlert) {
    reasons.push("aggressive_deficit");
    recoverFlags += 1;
  }

  if (bodyCompFlags?.hydrationAlert) {
    reasons.push("hydration_low");
    cautionFlags += 1;
  }

  let status: ActionBriefStatus = "go";
  if (recoverFlags >= 1 || cautionFlags >= 3) {
    status = "recover";
  } else if (cautionFlags >= 1) {
    status = "caution";
  }

  return {
    status,
    reasons: reasons.slice(0, 3),
  };
}

/**
 * Computes 7d/14d moving averages for body mass (filtering out daily water/glycogen
 * noise) and 7-day average active kilocalories.
 */
export function buildBodyCompositionSummary(
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  limitDays = 30,
): BodyCompositionSummary {
  const sortedDesc = [...dailyBiometrics].sort((a, b) =>
    b.calendar_date.localeCompare(a.calendar_date),
  );

  const massEntries = sortedDesc.filter(
    (b): b is ParsedDailyBiometricDto & { body_mass_kg: number } =>
      b.body_mass_kg !== null && Number.isFinite(b.body_mass_kg),
  );

  const latest = massEntries[0] ?? null;
  const rolling7dMassKg = meanOf(
    massEntries.slice(0, 7).map((b) => b.body_mass_kg),
    2,
  );
  const rolling14dMassKg = meanOf(
    massEntries.slice(0, 14).map((b) => b.body_mass_kg),
    2,
  );
  const massDeltaVs14dKg =
    rolling7dMassKg !== null && rolling14dMassKg !== null
      ? roundTo(rolling7dMassKg - rolling14dMassKg, 2)
      : null;

  const latestFatEntry = sortedDesc.find((b) => b.body_fat_pct !== null);
  const latestLeanEntry = sortedDesc.find(
    (b) => b.lean_body_mass_kg !== null && b.lean_body_mass_kg !== undefined,
  );
  const latestBoneEntry = sortedDesc.find(
    (b) => b.bone_mass_kg !== null && b.bone_mass_kg !== undefined,
  );
  const latestWaterEntry = sortedDesc.find(
    (b) => b.body_water_mass_kg !== null && b.body_water_mass_kg !== undefined,
  );
  const latestBmrEntry = sortedDesc.find(
    (b) => b.bmr_kcal !== null && b.bmr_kcal !== undefined,
  );
  const latestWaterPct =
    latestWaterEntry?.body_water_mass_kg !== null &&
    latestWaterEntry?.body_water_mass_kg !== undefined &&
    latestWaterEntry.body_mass_kg !== null &&
    latestWaterEntry.body_mass_kg > 0
      ? roundTo((latestWaterEntry.body_water_mass_kg / latestWaterEntry.body_mass_kg) * 100, 1)
      : null;

  const activeKcals = sortedDesc
    .slice(0, 7)
    .map((b) => b.active_kilocalories)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const avgActiveKcal7d = meanOf(activeKcals, 0);

  const points: BodyCompositionPoint[] = massEntries
    .slice(0, limitDays)
    .reverse()
    .map((b) => ({
      calendar_date: b.calendar_date,
      body_mass_kg: b.body_mass_kg,
      body_fat_pct: b.body_fat_pct,
    }));

  return {
    latestMassKg: latest?.body_mass_kg ?? null,
    latestDate: latest?.calendar_date ?? null,
    rolling7dMassKg,
    rolling14dMassKg,
    massDeltaVs14dKg,
    latestBodyFatPct: latestFatEntry?.body_fat_pct ?? null,
    latestLeanMassKg: latestLeanEntry?.lean_body_mass_kg ?? null,
    latestBoneMassKg: latestBoneEntry?.bone_mass_kg ?? null,
    latestWaterMassKg: latestWaterEntry?.body_water_mass_kg ?? null,
    latestWaterPct,
    latestBmrKcal: latestBmrEntry?.bmr_kcal ?? null,
    avgActiveKcal7d,
    points,
  };
}
