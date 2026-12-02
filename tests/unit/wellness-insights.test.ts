import { describe, expect, it } from "vitest";
import {
  createEmptyDailyBiometricDto,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import {
  buildDailyWellnessEntries,
  buildLoadRecoverySeries,
  computeCircadianConsistency,
  computeHrvBaselineBand,
  computeRestorativeSleepPct,
  computeRhrBaselineBand,
  computeSleepEfficiencyPct,
  computeStressBreakdown,
  summarizeWellnessKpis,
} from "@/domain/biometrics/wellness-insights";

function makeSleepRecord(
  date: string,
  overrides: Partial<ParsedSleepRecordDto> = {},
): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T22:00:00.000Z`,
    sleep_end_at: `${date}T05:30:00.000Z`,
    timezone_iana: "UTC",
    total_sleep_sec: 27_000, // 7.5h
    deep_sleep_sec: 5_400, // 20%
    light_sleep_sec: 16_200, // 60%
    rem_sleep_sec: 5_400, // 20%
    awake_sec: 1_500, // 94.7% efficiency
    nap_total_sec: 0,
    sleep_score: 84,
    sleep_quality_qualifier: "GOOD",
    avg_overnight_hr_bpm: 49,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: 68,
    avg_respiration_brpm: 14.2,
    avg_spo2_pct: 97,
    restless_moments_count: 3,
    hypnogram_stages: [],
    source_payload_hash: "a".repeat(64),
    ...overrides,
  };
}

function makeBioRecord(
  date: string,
  overrides: Partial<ParsedDailyBiometricDto> = {},
): ParsedDailyBiometricDto {
  return {
    ...createEmptyDailyBiometricDto(date),
    resting_hr_bpm: 47,
    hrv_overnight_avg_ms: 68,
    body_battery_charged: 65,
    body_battery_drained: 55,
    body_battery_wake: 88,
    stress_avg: 24,
    stress_rest_sec: 36_000,
    stress_low_sec: 18_000,
    stress_medium_sec: 4_500,
    stress_high_sec: 1_500,
    ...overrides,
  };
}

describe("Wellness & Sleep Insights Domain", () => {
  it("computes sleep efficiency, restorative ratio, BB net, and stress breakdown", () => {
    const sleep = makeSleepRecord("2026-11-29", {
      total_sleep_sec: 27_000,
      deep_sleep_sec: 5_400,
      rem_sleep_sec: 5_400,
      awake_sec: 3_000,
    });
    const bio = makeBioRecord("2026-11-29");

    expect(computeSleepEfficiencyPct(sleep)).toBe(90);
    expect(computeRestorativeSleepPct(sleep)).toBe(40);
    expect(computeStressBreakdown(bio)).toEqual({
      rest_sec: 36_000,
      low_sec: 18_000,
      medium_sec: 4_500,
      high_sec: 1_500,
      total_sec: 60_000,
      rest_pct: 60,
      low_pct: 30,
      medium_pct: 7.5,
      high_pct: 2.5,
    });

    const entries = buildDailyWellnessEntries([sleep], [bio]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.body_battery_net).toBe(10);
    expect(entries[0]?.overnight_rhr_delta_bpm).toBe(-3);

    const zeroSleep = makeSleepRecord("2026-11-28", {
      total_sleep_sec: 0,
      awake_sec: 0,
    });
    expect(computeSleepEfficiencyPct(zeroSleep)).toBeNull();
    expect(computeRestorativeSleepPct(zeroSleep)).toBeNull();
    expect(computeStressBreakdown(createEmptyDailyBiometricDto("2026-11-28"))).toBeNull();
  });

  it("computes circular circadian consistency cleanly across midnight", () => {
    // Bedtimes alternating 23:45 and 00:15 UTC (±15 min around midnight!)
    const records = [
      makeSleepRecord("2026-11-23", {
        sleep_start_at: "2026-11-22T23:45:00.000Z",
        sleep_end_at: "2026-11-23T07:00:00.000Z",
      }),
      makeSleepRecord("2026-11-24", {
        sleep_start_at: "2026-11-24T00:15:00.000Z",
        sleep_end_at: "2026-11-24T07:20:00.000Z",
      }),
      makeSleepRecord("2026-11-25", {
        sleep_start_at: "2026-11-24T23:45:00.000Z",
        sleep_end_at: "2026-11-25T07:00:00.000Z",
      }),
      makeSleepRecord("2026-11-26", {
        sleep_start_at: "2026-11-26T00:15:00.000Z",
        sleep_end_at: "2026-11-26T07:20:00.000Z",
      }),
    ];

    const circadian = computeCircadianConsistency(records, 14);
    expect(circadian.sample_count).toBe(4);
    expect(circadian.bedtime_sd_min).toBeLessThan(20);
    expect(circadian.waketime_sd_min).toBeLessThan(15);
    expect(circadian.status).toBe("consistent");

    const insufficient = computeCircadianConsistency(records.slice(0, 2), 14);
    expect(insufficient.status).toBe("insufficient");
  });

  it("computes 7d sleep debt, KPI deltas vs 30d, and respiration alerts", () => {
    const dates = [
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
    ];

    const sleep = dates.map((d, idx) =>
      makeSleepRecord(d, {
        // Last 7 days sleep 6.5h each (1h debt/day => +7h = +25200s)
        total_sleep_sec: idx >= 3 ? 23_400 : 28_800,
        // Recent 3 days respiration elevated by +2.0 brpm
        avg_respiration_brpm: idx >= 7 ? 16.5 : 14.0,
      }),
    );

    const bio = dates.map((d, idx) =>
      makeBioRecord(d, {
        hrv_overnight_avg_ms: idx >= 3 ? 65 : 75,
        resting_hr_bpm: idx >= 3 ? 49 : 45,
      }),
    );

    const kpis = summarizeWellnessKpis(sleep, bio, 7, 27_000);
    expect(kpis.sleep_debt_days_count).toBe(7);
    expect(kpis.sleep_debt_7d_sec).toBe(25_200);
    expect(kpis.hrv_avg_ms).toBe(65);
    expect(kpis.hrv_delta_vs_30d_pct).toBeLessThan(0);
    expect(kpis.rhr_avg_bpm).toBe(49);
    expect(kpis.rhr_delta_vs_30d_bpm).toBeGreaterThan(0);
    expect(kpis.respiration_alert).toBe(true);
    expect(kpis.respiration_delta_brpm).toBeGreaterThanOrEqual(1.5);
  });

  it("derives HRV and RHR baseline bands with Garmin preference and 30d fallback", () => {
    const bioWithGarminBand = [
      makeBioRecord("2026-11-29", {
        hrv_baseline_low_ms: 60,
        hrv_baseline_high_ms: 80,
      }),
    ];
    expect(computeHrvBaselineBand([], bioWithGarminBand)).toEqual({
      low: 60,
      high: 80,
      mean: 70,
      source: "garmin",
    });

    const rollingBios = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"].map(
      (d, idx) =>
        makeBioRecord(d, {
          hrv_overnight_avg_ms: 60 + idx * 5,
          resting_hr_bpm: 45 + idx,
        }),
    );

    const hrvFallback = computeHrvBaselineBand([], rollingBios);
    expect(hrvFallback?.source).toBe("rolling_30d");
    expect(hrvFallback?.mean).toBe(70);

    const rhrBand = computeRhrBaselineBand(rollingBios);
    expect(rhrBand?.source).toBe("rolling_30d");
    expect(rhrBand?.mean).toBe(47);

    expect(computeRhrBaselineBand(rollingBios.slice(0, 3))).toBeNull();
  });

  it("aligns day d TRIMP load with day d+1 morning recovery markers", () => {
    const workouts = [
      { local_date: "2026-11-28", trimp_banister: 95 },
      { local_date: "2026-11-28", trimp_banister: 25 },
    ];
    const bio = [
      makeBioRecord("2026-11-28", { hrv_overnight_avg_ms: 72, resting_hr_bpm: 46 }),
      makeBioRecord("2026-11-29", { hrv_overnight_avg_ms: 58, resting_hr_bpm: 50 }),
    ];

    const series = buildLoadRecoverySeries(workouts, [], bio, 7);
    const day28 = series.find((p) => p.calendar_date === "2026-11-28");
    expect(day28?.trimp_load).toBe(120);
    expect(day28?.next_calendar_date).toBe("2026-11-29");
    expect(day28?.next_day_hrv_ms).toBe(58);
    expect(day28?.next_day_rhr_bpm).toBe(50);

    // Fallback to sleep HRV when bio is absent + null trimp handling
    const sleepFallback = buildLoadRecoverySeries(
      [{ local_date: "2026-11-27", trimp_banister: null }],
      [
        makeSleepRecord("2026-11-27"),
        makeSleepRecord("2026-11-28", { avg_overnight_hrv_ms: 74 }),
      ],
      [],
      7,
    );
    const day27 = sleepFallback.find((p) => p.calendar_date === "2026-11-27");
    expect(day27?.trimp_load).toBe(0);
    expect(day27?.next_day_hrv_ms).toBe(74);
    expect(day27?.next_day_rhr_bpm).toBeNull();
  });

  it("handles empty inputs, circadian moderate/irregular/identical, invalid timezones, and insufficient baseline samples", () => {
    const emptyKpis = summarizeWellnessKpis([], [], 7);
    expect(emptyKpis.hrv_avg_ms).toBeNull();
    expect(emptyKpis.hrv_delta_vs_30d_pct).toBeNull();
    expect(emptyKpis.rhr_avg_bpm).toBeNull();
    expect(emptyKpis.rhr_delta_vs_30d_bpm).toBeNull();
    expect(emptyKpis.sleep_debt_7d_sec).toBeNull();
    expect(emptyKpis.respiration_delta_brpm).toBeNull();
    expect(emptyKpis.respiration_alert).toBe(false);
    expect(emptyKpis.circadian.status).toBe("insufficient");

    // Moderate circadian (~45m SD)
    const moderate = computeCircadianConsistency(
      [
        makeSleepRecord("2026-11-24", {
          sleep_start_at: "2026-11-23T22:00:00.000Z",
          sleep_end_at: "2026-11-24T06:00:00.000Z",
        }),
        makeSleepRecord("2026-11-25", {
          sleep_start_at: "2026-11-24T23:30:00.000Z",
          sleep_end_at: "2026-11-25T07:30:00.000Z",
        }),
        makeSleepRecord("2026-11-26", {
          sleep_start_at: "2026-11-25T22:00:00.000Z",
          sleep_end_at: "2026-11-26T06:00:00.000Z",
        }),
        makeSleepRecord("2026-11-27", {
          sleep_start_at: "2026-11-26T23:30:00.000Z",
          sleep_end_at: "2026-11-27T07:30:00.000Z",
        }),
      ],
      14,
    );
    expect(moderate.status).toBe("moderate");

    // Irregular circadian (> 60m SD) + invalid timezone fallback + identical times (0 SD)
    const irregular = computeCircadianConsistency(
      [
        makeSleepRecord("2026-11-24", {
          sleep_start_at: "2026-11-23T21:00:00.000Z",
          sleep_end_at: "2026-11-24T05:00:00.000Z",
          timezone_iana: "Invalid/Zone",
        }),
        makeSleepRecord("2026-11-25", {
          sleep_start_at: "2026-11-25T01:00:00.000Z",
          sleep_end_at: "2026-11-25T09:00:00.000Z",
          timezone_iana: "",
        }),
        makeSleepRecord("2026-11-26", {
          sleep_start_at: "2026-11-25T21:00:00.000Z",
          sleep_end_at: "2026-11-26T05:00:00.000Z",
        }),
        makeSleepRecord("2026-11-27", {
          sleep_start_at: "2026-11-27T01:00:00.000Z",
          sleep_end_at: "2026-11-27T09:00:00.000Z",
        }),
      ],
      14,
    );
    expect(irregular.status).toBe("irregular");

    const identical = computeCircadianConsistency(
      [
        makeSleepRecord("2026-11-25"),
        makeSleepRecord("2026-11-26"),
        makeSleepRecord("2026-11-27"),
      ],
      14,
    );
    expect(identical.bedtime_sd_min).toBe(0);
    expect(identical.status).toBe("consistent");

    // Baseline band fallback from sleep records & insufficient (< 5)
    const sleepOnly = ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"].map(
      (d, idx) => makeSleepRecord(d, { avg_overnight_hrv_ms: 60 + idx * 4 }),
    );
    expect(computeHrvBaselineBand(sleepOnly, [])?.source).toBe("rolling_30d");
    expect(computeHrvBaselineBand(sleepOnly.slice(0, 3), [])).toBeNull();
  });
});
