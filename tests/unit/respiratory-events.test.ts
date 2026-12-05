import { describe, expect, it } from "vitest";
import {
  mergeSleepRecordDtos,
  SleepStreamsDtoSchema,
} from "@/domain/biometrics/biometric-dto";
import {
  analyzeSleepRespiratoryEvents,
  MIN_SCREENING_COVERAGE_SEC,
} from "@/domain/biometrics/respiratory-events";
import { parseGarminWellnessJsonBytes } from "@/domain/ingestion/garmin-wellness-parser";

function buildCleanNightStreams(hours = 7) {
  const count = hours * 60;
  const spo2Offsets: number[] = [];
  const spo2Pct: number[] = [];
  const spo2Conf: number[] = [];
  const hrOffsets: number[] = [];
  const hrBpm: number[] = [];
  const moveOffsets: number[] = [];
  const moveLvl: number[] = [];

  for (let m = 0; m < count; m++) {
    const t = m * 60;
    spo2Offsets.push(t);
    spo2Pct.push(97);
    spo2Conf.push(4);
    moveOffsets.push(t);
    moveLvl.push(0.2);
    if (m % 2 === 0) {
      hrOffsets.push(t);
      hrBpm.push(54);
    }
  }

  return SleepStreamsDtoSchema.parse({
    hr_offset_sec: hrOffsets,
    hr_bpm: hrBpm,
    spo2_offset_sec: spo2Offsets,
    spo2_pct: spo2Pct,
    spo2_confidence: spo2Conf,
    movement_offset_sec: moveOffsets,
    movement_level: moveLvl,
  });
}

describe("respiratory event screening engine", () => {
  it("reports normal band and zero events on a clean 7-hour night", () => {
    const streams = buildCleanNightStreams(7);
    const res = analyzeSleepRespiratoryEvents({ streams, hypnogramStages: [] });

    expect(res.valid_spo2_sec).toBeGreaterThanOrEqual(MIN_SCREENING_COVERAGE_SEC);
    expect(res.est_odi3_per_hour).toBe(0);
    expect(res.est_odi4_per_hour).toBe(0);
    expect(res.spo2_t90_sec).toBe(0);
    expect(res.spo2_min_pct).toBe(97);
    expect(res.severity_band).toBe("normal");
    expect(res.events).toHaveLength(0);
  });

  it("detects corroborated >=4% desaturations with HR surge and arousal as high confidence", () => {
    const streams = buildCleanNightStreams(6);
    const spo2 = [...streams.spo2_pct];
    const hr = [...streams.hr_bpm];
    const move = [...streams.movement_level];

    // Inject 10 periodic desaturation events (every 30 min -> ~1.7/h, or inject 36 for mild/moderate)
    // Inject 36 events (every 10 minutes starting at minute 15) -> 6.0 / hour ("mild")
    for (let ev = 0; ev < 36; ev++) {
      const m = 15 + ev * 10;
      spo2[m] = 92; // -5% drop from 97
      spo2[m + 1] = 89; // nadir < 90% (-8% drop)
      spo2[m + 2] = 96; // recovery

      // HR trough before, surge >= +10 bpm after nadir
      const hrIdx = Math.floor(m / 2);
      if (hrIdx + 1 < hr.length) {
        hr[hrIdx] = 52;
        hr[hrIdx + 1] = 66;
      }
      // Arousal movement at recovery (not preceding)
      move[m + 2] = 8.0;
    }

    const modified = {
      ...streams,
      spo2_pct: spo2,
      hr_bpm: hr,
      movement_level: move,
    };

    const res = analyzeSleepRespiratoryEvents({
      streams: modified,
      hypnogramStages: [],
    });

    expect(res.events.length).toBeGreaterThanOrEqual(30);
    expect(res.events[0]?.confidence).toBe("high");
    expect(res.events[0]?.hr_surge_bpm).toBeGreaterThanOrEqual(10);
    expect(res.spo2_min_pct).toBe(89);
    expect(res.spo2_t90_sec).toBeGreaterThan(0);
    expect(res.est_odi3_per_hour).toBeGreaterThanOrEqual(5);
    expect(res.severity_band).toBe("mild");
  });

  it("classifies desaturations preceded by high wrist movement as artifacts", () => {
    const streams = buildCleanNightStreams(5);
    const spo2 = [...streams.spo2_pct];
    const move = [...streams.movement_level];

    // Movement spike BEFORE SpO2 drop
    move[30] = 12.0;
    spo2[31] = 91;
    spo2[32] = 97;

    const res = analyzeSleepRespiratoryEvents({
      streams: { ...streams, spo2_pct: spo2, movement_level: move },
      hypnogramStages: [],
    });

    expect(res.events).toHaveLength(1);
    expect(res.events[0]?.confidence).toBe("artifact");
    expect(res.est_odi3_per_hour).toBe(0);
  });

  it("returns insufficient_data severity when SpO2 coverage is under 4 hours", () => {
    const streams = buildCleanNightStreams(2);
    const res = analyzeSleepRespiratoryEvents({ streams, hypnogramStages: [] });

    expect(res.valid_spo2_sec).toBeLessThan(MIN_SCREENING_COVERAGE_SEC);
    expect(res.severity_band).toBe("insufficient_data");
  });

  it("parses Garmin get_sleep_data intra-night arrays and computes deterministic respiratory summary", async () => {
    const startMs = Date.parse("2026-12-03T23:00:00.000Z");
    const endMs = startMs + 5 * 3600 * 1000;

    const sleepHeartRate = Array.from({ length: 150 }, (_, idx) => ({
      startGMT: startMs + idx * 120_000,
      value: idx === 30 ? 68 : 54,
    }));
    const wellnessEpochSPO2DataDTOList = Array.from({ length: 300 }, (_, idx) => ({
      epochTimestamp: startMs + idx * 60_000,
      spo2Reading: idx === 59 ? 91 : 97,
      readingConfidence: 4,
    }));
    const wellnessEpochRespirationDataDTOList = Array.from({ length: 150 }, (_, idx) => ({
      startTimeGMT: startMs + idx * 120_000,
      respirationValue: 14.5,
    }));
    const sleepMovement = Array.from({ length: 300 }, (_, idx) => ({
      startGMT: startMs + idx * 60_000,
      endGMT: startMs + (idx + 1) * 60_000,
      activityLevel: idx === 60 ? 6.5 : 0.3,
    }));

    const payload = [
      {
        dailySleepDTO: {
          calendarDate: "2026-12-04",
          sleepStartTimestampGMT: startMs,
          sleepEndTimestampGMT: endMs,
          sleepTimeSeconds: 18000,
          deepSleepSeconds: 3600,
          lightSleepSeconds: 10800,
          remSleepSeconds: 3600,
          awakeSleepSeconds: 0,
          averageSpO2Value: 97,
          averageRespirationValue: 14.5,
          avgOvernightHrv: 71,
        },
        hrvStatus: "BALANCED",
        sleepHeartRate,
        wellnessEpochSPO2DataDTOList,
        wellnessEpochRespirationDataDTOList,
        sleepMovement,
        breathingDisruptionData: [
          { startGMT: startMs + 59 * 60_000, endGMT: startMs + 60 * 60_000, value: 1 },
        ],
      },
    ];

    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const parsed = await parseGarminWellnessJsonBytes(bytes, {
      defaultTimezone: "Europe/Rome",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.sleepRecords).toHaveLength(1);
    const rec = parsed.sleepRecords[0];
    expect(rec?.streams?.hr_bpm).toHaveLength(150);
    expect(rec?.streams?.spo2_pct).toHaveLength(300);
    expect(rec?.streams?.resp_brpm).toHaveLength(150);
    expect(rec?.streams?.movement_level).toHaveLength(300);
    expect(rec?.streams?.breathing_disruption_events).toHaveLength(1);
    expect(rec?.spo2_min_pct).toBe(91);
    expect(rec?.est_odi3_per_hour).toBeGreaterThan(0);
    expect(rec?.respiratory_algorithm_version).toBe("1.0.0");
    expect(parsed.dailyBiometrics[0]?.hrv_status).toBe("BALANCED");
    expect(parsed.dailyBiometrics[0]?.hrv_overnight_avg_ms).toBe(71);

    // Verify backfilling streams onto an existing record with the same source_payload_hash
    if (rec) {
      const legacyExisting = {
        ...rec,
        est_odi3_per_hour: null,
        est_odi4_per_hour: null,
        spo2_min_pct: null,
        spo2_t90_sec: null,
        cvhr_index_per_hour: null,
        valid_spo2_sec: null,
        respiratory_algorithm_version: null,
        streams: undefined,
      };
      const merged = mergeSleepRecordDtos(legacyExisting, rec);
      expect(merged.streams?.spo2_pct).toHaveLength(300);
      expect(merged.respiratory_algorithm_version).toBe("1.0.0");
      expect(merged.spo2_min_pct).toBe(91);
    }
  });

  it("handles null streams, HR-only streams, and short HR spans", () => {
    const nullRes = analyzeSleepRespiratoryEvents({ streams: null, hypnogramStages: [] });
    expect(nullRes.severity_band).toBe("insufficient_data");
    expect(nullRes.cvhr_index_per_hour).toBeNull();

    const shortHr = SleepStreamsDtoSchema.parse({
      hr_offset_sec: [0, 120, 240, 360, 480, 600, 720, 840, 960, 1080],
      hr_bpm: [50, 60, 50, 62, 51, 60, 50, 60, 50, 60],
    });
    expect(
      analyzeSleepRespiratoryEvents({ streams: shortHr, hypnogramStages: [] }).cvhr_index_per_hour,
    ).toBeNull();

    const hrOnly = SleepStreamsDtoSchema.parse({
      hr_offset_sec: Array.from({ length: 60 }, (_, idx) => idx * 120),
      hr_bpm: Array.from({ length: 60 }, (_, idx) => (idx % 2 === 1 ? 65 : 52)),
    });
    const hrRes = analyzeSleepRespiratoryEvents({ streams: hrOnly, hypnogramStages: [] });
    expect(hrRes.cvhr_index_per_hour).toBeGreaterThan(0);
    expect(hrRes.est_odi3_per_hour).toBeNull();
  });

  it("filters long awake blocks, handles low confidence/medium/low/gap events, and classifies moderate/severe bands", () => {
    const base = buildCleanNightStreams(5);
    const hypnogram = [
      { start_offset_sec: 120, stage: "light" as const },
      { start_offset_sec: 600, stage: "awake" as const }, // 600s > 300s (long awake block)
      { start_offset_sec: 1200, stage: "deep" as const },
      { start_offset_sec: 2400, stage: "awake" as const }, // 120s <= 300s (short awake block)
      { start_offset_sec: 2520, stage: "light" as const },
    ];

    const spo2 = [...base.spo2_pct];
    const conf = [...base.spo2_confidence];
    const hr = [...base.hr_bpm];

    // Dip inside long awake block (minute 12 -> 720s) should be ignored
    spo2[12] = 88;
    // Dip at minute 30 with low sensor confidence -> artifact
    spo2[30] = 90;
    conf[30] = 0;
    // Dip at minute 42 (2520s) aligned with short awake->light transition + no HR surge -> medium
    spo2[42] = 93;
    // Isolated dip at minute 55 with flat/decreasing HR and no arousal -> low
    spo2[55] = 93;
    hr[Math.floor(55 / 2)] = 58;
    hr[Math.floor(55 / 2) + 1] = 54;

    const resMixed = analyzeSleepRespiratoryEvents({
      streams: SleepStreamsDtoSchema.parse({
        hr_offset_sec: base.hr_offset_sec,
        hr_bpm: hr,
        spo2_offset_sec: base.spo2_offset_sec,
        spo2_pct: spo2,
        spo2_confidence: conf,
        movement_offset_sec: [],
        movement_level: [],
      }),
      hypnogramStages: hypnogram,
    });

    expect(resMixed.events.some((e) => e.confidence === "artifact")).toBe(true);
    expect(resMixed.events.some((e) => e.confidence === "medium")).toBe(true);
    expect(resMixed.events.some((e) => e.confidence === "low")).toBe(true);

    // Gap > 180s and prolonged desaturation (> 150s recovery cap) + short total valid < 1800s
    const gappedStreams = SleepStreamsDtoSchema.parse({
      spo2_offset_sec: [0, 60, 120, 180, 240, 600, 660, 720, 780, 840, 900, 960, 1020, 1250],
      spo2_pct: [97, 97, 97, 93, 92, 97, 97, 97, 92, 92, 92, 92, 92, 92],
      spo2_confidence: [4, 4, 4, 4, 1, 4, 4, 4, 4, 4, 4, 4, 4, 4],
    });
    const resGap = analyzeSleepRespiratoryEvents({ streams: gappedStreams, hypnogramStages: [] });
    expect(resGap.est_odi3_per_hour).toBeNull();
    expect(resGap.events.length).toBeGreaterThanOrEqual(1);

    // Moderate (20/h -> cycle 180s) & severe (36/h -> cycle 100s) bands
    const buildCycledNight = (cycleSec: number) => {
      const offsets: number[] = [];
      const sp: number[] = [];
      const cf: number[] = [];
      const hOff: number[] = [];
      const h: number[] = [];
      const mOff: number[] = [];
      const mv: number[] = [];
      for (let s = 0; s < 5 * 3600; s += 20) {
        offsets.push(s);
        const mod = s % cycleSec;
        const isDip = s >= 2 * cycleSec && mod === 0;
        sp.push(isDip ? 91 : 97);
        cf.push(4);
        mOff.push(s);
        mv.push(s >= 2 * cycleSec && mod === 20 ? 5.0 : 0.2);
        if (mod === 0 || mod === 20) {
          hOff.push(s);
          h.push(s >= 2 * cycleSec && mod === 20 ? 68 : 52);
        }
      }
      return SleepStreamsDtoSchema.parse({
        hr_offset_sec: hOff,
        hr_bpm: h,
        spo2_offset_sec: offsets,
        spo2_pct: sp,
        spo2_confidence: cf,
        movement_offset_sec: mOff,
        movement_level: mv,
      });
    };

    const modRes = analyzeSleepRespiratoryEvents({
      streams: buildCycledNight(180),
      hypnogramStages: [],
    });
    expect(modRes.severity_band).toBe("moderate");

    const sevRes = analyzeSleepRespiratoryEvents({
      streams: buildCycledNight(100),
      hypnogramStages: [],
    });
    expect(sevRes.severity_band).toBe("severe");
  });

  it("parses hrvData, sleepStress, unsorted/out-of-range samples, and empty streams cleanly", async () => {
    const startMs = Date.parse("2026-12-03T23:00:00.000Z");
    const endMs = startMs + 5 * 3600 * 1000;

    const payload = [
      {
        dailySleepDTO: {
          calendarDate: "2026-12-04",
          sleepStartTimestampGMT: startMs,
          sleepEndTimestampGMT: endMs,
          sleepTimeSeconds: 18000,
          deepSleepSeconds: 3600,
          lightSleepSeconds: 10800,
          remSleepSeconds: 3600,
          awakeSleepSeconds: 0,
        },
        sleepHeartRate: [
          { startGMT: startMs - 60_000, value: 55 }, // negative offset skipped
          { startGMT: startMs + 120_000, value: 999 }, // out of range skipped
          { startGMT: startMs + 240_000, value: 54 },
          { startGMT: startMs + 240_000, value: 56 }, // duplicate offset skipped
          { startGMT: startMs + 120_000, value: 52 }, // unsorted
        ],
        hrvData: [{ startGMT: startMs + 300_000, value: 74 }],
        sleepStress: [{ startGMT: startMs + 180_000, value: 22 }],
        breathingDisruptionData: [
          { startGMT: startMs + 60_000, value: null }, // missing endGMT
          { bad: true }, // invalid entry skipped
        ],
      },
      {
        dailySleepDTO: {
          calendarDate: "2026-12-03",
          sleepStartTimestampGMT: startMs - 86_400_000,
          sleepEndTimestampGMT: endMs - 86_400_000,
          sleepTimeSeconds: 18000,
          deepSleepSeconds: 3600,
          lightSleepSeconds: 10800,
          remSleepSeconds: 3600,
          awakeSleepSeconds: 0,
        },
      },
    ];

    const parsed = await parseGarminWellnessJsonBytes(
      new TextEncoder().encode(JSON.stringify(payload)),
      { defaultTimezone: "Europe/Rome" },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const withStreams = parsed.sleepRecords.find((r) => r.calendar_date === "2026-12-04");
    const withoutStreams = parsed.sleepRecords.find((r) => r.calendar_date === "2026-12-03");
    expect(withStreams?.streams?.hr_bpm).toEqual([52, 54]);
    expect(withStreams?.streams?.hrv_ms).toEqual([74]);
    expect(withStreams?.streams?.stress_level).toEqual([22]);
    expect(withStreams?.streams?.breathing_disruption_events[0]?.end_offset_sec).toBe(90);
    expect(withoutStreams?.streams).toBeNull();
  });
});
