import { describe, expect, it } from "vitest";
import type { ParsedSleepRecordDto } from "@/domain/biometrics/biometric-dto";
import {
  analyzeSleepArchitecture,
  summarizeSleepChronobiology,
} from "@/domain/biometrics/sleep-architecture";

function makePsgSleep(
  date: string,
  overrides: Partial<ParsedSleepRecordDto> = {},
): ParsedSleepRecordDto {
  return {
    calendar_date: date,
    sleep_start_at: `${date}T22:30:00.000Z`,
    sleep_end_at: `${date}T06:00:00.000Z`,
    timezone_iana: "UTC",
    total_sleep_sec: 26_100, // 7h 15m
    deep_sleep_sec: 5_400,
    light_sleep_sec: 14_400,
    rem_sleep_sec: 6_300,
    awake_sec: 900,
    nap_total_sec: 0,
    sleep_score: 86,
    sleep_quality_qualifier: "GOOD",
    avg_overnight_hr_bpm: 48,
    lowest_overnight_hr_bpm: 44,
    avg_overnight_hrv_ms: 70,
    avg_respiration_brpm: 14.2,
    avg_spo2_pct: 97,
    restless_moments_count: 3,
    hypnogram_stages: [
      { start_offset_sec: 0, stage: "light" },
      { start_offset_sec: 900, stage: "deep" },
      { start_offset_sec: 3600, stage: "light" },
      { start_offset_sec: 4800, stage: "rem" },
      { start_offset_sec: 5700, stage: "light" },
      { start_offset_sec: 6600, stage: "deep" },
      { start_offset_sec: 9000, stage: "light" },
      { start_offset_sec: 10_200, stage: "rem" },
      { start_offset_sec: 11_700, stage: "awake" },
      { start_offset_sec: 12_150, stage: "light" },
      { start_offset_sec: 13_500, stage: "deep" },
      { start_offset_sec: 15_000, stage: "light" },
      { start_offset_sec: 16_200, stage: "rem" },
      { start_offset_sec: 18_300, stage: "light" },
      { start_offset_sec: 19_800, stage: "awake" },
      { start_offset_sec: 20_250, stage: "light" },
      { start_offset_sec: 21_600, stage: "rem" },
      { start_offset_sec: 24_600, stage: "light" },
    ],
    source_payload_hash: "a".repeat(64),
    ...overrides,
  };
}

describe("Sleep Architecture (PSG) & Chronobiology", () => {
  it("extracts cycles, REM latency, WASO, fragmentation, deep continuity, and 1st/2nd half ratios", () => {
    const arch = analyzeSleepArchitecture(makePsgSleep("2026-11-29"));
    expect(arch.completed_cycles_count).toBe(4);
    expect(arch.avg_cycle_min).toBeGreaterThan(80);
    expect(arch.rem_latency_min).toBe(80);
    expect(arch.waso_min).toBe(15);
    expect(arch.awakenings_count).toBe(2);
    expect(arch.awakening_index_per_h).toBeGreaterThan(0);
    expect(arch.transitions_per_h).toBeGreaterThan(1);
    expect(arch.avg_deep_bout_min).toBeGreaterThan(20);
    expect(arch.longest_deep_bout_min).toBe(45);
    expect(arch.first_half_deep_pct).toBeGreaterThan(60);
    expect(arch.second_half_rem_pct).toBeGreaterThan(55);

    // Empty hypnogram fallback
    const emptyHypno = analyzeSleepArchitecture(
      makePsgSleep("2026-11-28", { hypnogram_stages: [] }),
    );
    expect(emptyHypno.segments).toEqual([]);
    expect(emptyHypno.completed_cycles_count).toBeNull();
    expect(emptyHypno.waso_min).toBe(15);

    // All-awake hypnogram edge case
    const allAwake = analyzeSleepArchitecture(
      makePsgSleep("2026-11-27", {
        hypnogram_stages: [{ start_offset_sec: 0, stage: "awake" }],
      }),
    );
    expect(allAwake.completed_cycles_count).toBe(0);
    expect(allAwake.rem_latency_min).toBeNull();
  });

  it("computes circular midpoint of sleep and weekday-vs-weekend Social Jetlag", () => {
    // 2026-11-23 is Monday .. 2026-11-27 is Friday (sleep 22:30 -> 06:00 => midpoint 02:15)
    // 2026-11-28 is Saturday, 2026-11-29 is Sunday (sleep 00:30 -> 08:00 => midpoint 04:15 => 120m jetlag)
    const weekdays = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"].map(
      (d) =>
        makePsgSleep(d, {
          sleep_start_at: `${d}T22:30:00.000Z`,
          sleep_end_at: `${d}T06:00:00.000Z`, // note: duration still 7.5h if we add +1d for end, let's be exact:
        }),
    );
    const fixedWeekdays = weekdays.map((s) => ({
      ...s,
      sleep_start_at: new Date(Date.parse(`${s.calendar_date}T22:30:00.000Z`) - 86_400_000).toISOString(),
      sleep_end_at: `${s.calendar_date}T06:00:00.000Z`,
    }));

    const weekends = ["2026-11-28", "2026-11-29"].map((d) =>
      makePsgSleep(d, {
        sleep_start_at: `${d}T00:30:00.000Z`,
        sleep_end_at: `${d}T08:00:00.000Z`,
      }),
    );

    const chrono = summarizeSleepChronobiology([...fixedWeekdays, ...weekends], 7);
    expect(chrono.weekday_midpoint_hhmm).toBe("02:15");
    expect(chrono.weekend_midpoint_hhmm).toBe("04:15");
    expect(chrono.social_jetlag_min).toBe(120);
    expect(chrono.social_jetlag_status).toBe("high");
    expect(chrono.avg_deep_min).toBe(90);
    expect(chrono.avg_rem_min).toBe(105);

    const emptyChrono = summarizeSleepChronobiology([], 7);
    expect(emptyChrono.social_jetlag_status).toBe("insufficient");
    expect(emptyChrono.avg_midpoint_hhmm).toBeNull();
  });
});
