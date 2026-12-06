import { describe, expect, it } from "vitest";
import {
  buildBodyCompositionSummary,
  buildDailyActionBrief,
} from "@/domain/analytics/overview-insights";
import { createEmptyDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { WellnessKpiSummary } from "@/domain/biometrics/wellness-insights";

function makeWellness(overrides: Partial<WellnessKpiSummary> = {}): WellnessKpiSummary {
  return {
    windowDays: 7,
    hrv_avg_ms: 70,
    hrv_delta_vs_30d_pct: 2,
    rhr_avg_bpm: 47,
    rhr_delta_vs_30d_bpm: 0,
    sleep_avg_sec: 27_000,
    sleep_efficiency_avg_pct: 92,
    restorative_sleep_avg_pct: 42,
    sleep_debt_7d_sec: 0,
    sleep_debt_days_count: 7,
    circadian: {
      bedtime_sd_min: 15,
      waketime_sd_min: 15,
      combined_sd_min: 15,
      sample_count: 7,
      status: "consistent",
    },
    respiration_avg_brpm: 14.2,
    respiration_delta_brpm: 0.1,
    respiration_alert: false,
    ...overrides,
  };
}

describe("Overview Insights: Daily Action Brief & Body Composition", () => {
  it("produces go, caution, and recover briefs based on readiness, ACWR, and wellness flags", () => {
    const goBrief = buildDailyActionBrief(
      { score: 86, band: "peak" },
      { acwr: 1.09 },
      makeWellness(),
    );
    expect(goBrief.status).toBe("go");
    expect(goBrief.reasons).toContain("readiness_optimal");

    const cautionBrief = buildDailyActionBrief(
      { score: 62, band: "moderate" },
      { acwr: 0.73 },
      makeWellness({ hrv_delta_vs_30d_pct: -14 }),
    );
    expect(cautionBrief.status).toBe("caution");
    expect(cautionBrief.reasons).toContain("readiness_moderate");
    expect(cautionBrief.reasons).toContain("acwr_underload");
    expect(cautionBrief.reasons).toContain("hrv_suppressed");

    const recoverBrief = buildDailyActionBrief(
      { score: 38, band: "recover" },
      { acwr: 1.58 },
      makeWellness({
        respiration_alert: true,
        sleep_debt_7d_sec: 14_400,
        circadian: {
          bedtime_sd_min: 75,
          waketime_sd_min: 70,
          combined_sd_min: 73,
          sample_count: 7,
          status: "irregular",
        },
      }),
    );
    expect(recoverBrief.status).toBe("recover");
    expect(recoverBrief.reasons.length).toBeLessThanOrEqual(3);

    const bodyCompFlagBrief = buildDailyActionBrief(
      { score: 82, band: "ready" },
      { acwr: 1.05 },
      makeWellness(),
      { aggressiveDeficitAlert: true },
    );
    expect(bodyCompFlagBrief.status).toBe("recover");
    expect(bodyCompFlagBrief.reasons).toContain("aggressive_deficit");

    const taperBrief = buildDailyActionBrief(
      { score: 86, band: "peak" },
      { acwr: 1.02 },
      makeWellness(),
      { goalTaperActive: true },
    );
    expect(taperBrief.status).toBe("go");
    expect(taperBrief.reasons).toContain("goal_taper_protect");
  });

  it("computes rolling 7d/14d body mass averages, delta, body fat, and active kcal", () => {
    const empty = buildBodyCompositionSummary([]);
    expect(empty.latestMassKg).toBeNull();
    expect(empty.massDeltaVs14dKg).toBeNull();
    expect(empty.points).toEqual([]);

    const bios = Array.from({ length: 14 }, (_, idx) => {
      const day = String(10 + idx).padStart(2, "0");
      return {
        ...createEmptyDailyBiometricDto(`2026-11-${day}`),
        body_mass_kg: idx >= 7 ? 74.0 : 75.0,
        body_fat_pct: idx === 13 ? 11.8 : null,
        lean_body_mass_kg: idx === 13 ? 62.0 : null,
        bone_mass_kg: idx === 13 ? 3.25 : null,
        bmr_kcal: idx === 13 ? 1760 : null,
        active_kilocalories: 650,
      };
    });

    const summary = buildBodyCompositionSummary(bios, 30);
    expect(summary.latestMassKg).toBe(74.0);
    expect(summary.rolling7dMassKg).toBe(74.0);
    expect(summary.rolling14dMassKg).toBe(74.5);
    expect(summary.massDeltaVs14dKg).toBe(-0.5);
    expect(summary.latestBodyFatPct).toBe(11.8);
    expect(summary.latestLeanMassKg).toBe(62.0);
    expect(summary.latestBoneMassKg).toBe(3.25);
    expect(summary.latestBmrKcal).toBe(1760);
    expect(summary.avgActiveKcal7d).toBe(650);
    expect(summary.points).toHaveLength(14);
  });
});
