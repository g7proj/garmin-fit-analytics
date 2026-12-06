import {
  Encoder,
  type FileIdMesg,
  type HrvStatusSummaryMesg,
  type MaxMetDataMesg,
  type MonitoringHrDataMesg,
  type MonitoringMesg,
  type NapEventMesg,
  Profile,
  type SleepAssessmentMesg,
  type SleepLevelMesg,
  type StressLevelMesg,
  type WeightScaleMesg,
} from "@garmin/fitsdk";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  createEmptyDailyBiometricDto,
  isDaytimeNapEpisode,
  mergeDailyBiometricDtos,
  mergeSleepRecordDtos,
  normalizeHrvStatus,
  normalizeSleepQualifier,
} from "@/domain/biometrics/biometric-dto";
import {
  ingestBiometricsUpload,
  parseSingleBiometricFile,
} from "@/domain/ingestion/biometrics-dispatcher";
import { parseFitBiometricsBytes } from "@/domain/ingestion/fit-biometrics-parser";
import {
  parseGarminWellnessCsvBytes,
  parseGarminWellnessJsonBytes,
} from "@/domain/ingestion/garmin-wellness-parser";

function buildDstSleepAndMonitoringFitBytes(): Uint8Array {
  const enc = new Encoder();
  // Europe/Rome Spring-Forward DST night: starts 2026-03-28 22:30 UTC, wakes 2026-03-29 06:00 UTC (08:00 CEST)
  const sleepStartMs = Date.parse("2026-03-28T22:30:00.000Z");
  const wakeMs = Date.parse("2026-03-29T06:00:00.000Z");

  const fileId: FileIdMesg = {
    type: "monitoringDaily",
    manufacturer: "garmin",
    timeCreated: new Date(sleepStartMs),
  };
  enc.onMesg(Number(Profile.MesgNum["FILE_ID"]), fileId);

  const stages: { offsetMin: number; level: "light" | "deep" | "rem" | "awake" }[] = [
    { offsetMin: 0, level: "light" },
    { offsetMin: 60, level: "deep" },
    { offsetMin: 150, level: "light" },
    { offsetMin: 270, level: "rem" },
    { offsetMin: 360, level: "awake" },
    { offsetMin: 375, level: "light" },
    { offsetMin: 450, level: "awake" },
  ];

  for (const st of stages) {
    const sleepMsg: SleepLevelMesg = {
      timestamp: new Date(sleepStartMs + st.offsetMin * 60_000),
      sleepLevel: st.level,
    };
    enc.onMesg(Number(Profile.MesgNum["SLEEP_LEVEL"]), sleepMsg);
  }

  const assessment: SleepAssessmentMesg = {
    overallSleepScore: 91,
    awakeningsCount: 2,
  };
  enc.onMesg(Number(Profile.MesgNum["SLEEP_ASSESSMENT"]), assessment);

  const activeNap: NapEventMesg = {
    startTime: new Date("2026-03-29T12:00:00.000Z"),
    endTime: new Date("2026-03-29T12:30:00.000Z"),
    isDeleted: 0,
  };
  const deletedNap: NapEventMesg = {
    startTime: new Date("2026-03-29T14:00:00.000Z"),
    endTime: new Date("2026-03-29T14:30:00.000Z"),
    isDeleted: 1,
  };
  enc.onMesg(Number(Profile.MesgNum["NAP_EVENT"]), activeNap);
  enc.onMesg(Number(Profile.MesgNum["NAP_EVENT"]), deletedNap);

  const monHr: MonitoringHrDataMesg = {
    timestamp: new Date(wakeMs),
    currentDayRestingHeartRate: 46,
    restingHeartRate: 47,
  };
  enc.onMesg(Number(Profile.MesgNum["MONITORING_HR_DATA"]), monHr);

  const mon: MonitoringMesg = {
    timestamp: new Date(wakeMs),
    activityType: "walking",
    cycles: 5710, // 5710 walking cycles = 11,420 steps in Garmin FIT profile
    activeCalories: 640,
    calories: 2490,
    moderateActivityMinutes: 35,
    vigorousActivityMinutes: 25,
  };
  enc.onMesg(Number(Profile.MesgNum["MONITORING"]), mon);

  const hrvSummary: HrvStatusSummaryMesg = {
    timestamp: new Date(wakeMs),
    lastNightAverage: 74,
    lastNight5MinHigh: 96,
    weeklyAverage: 70,
    baselineBalancedLower: 63,
    baselineBalancedUpper: 79,
    status: "balanced",
  };
  enc.onMesg(Number(Profile.MesgNum["HRV_STATUS_SUMMARY"]), hrvSummary);

  const stress1: StressLevelMesg = {
    stressLevelTime: new Date(wakeMs + 3_600_000),
    stressLevelValue: 22,
  };
  const stress2: StressLevelMesg = {
    stressLevelTime: new Date(wakeMs + 7_200_000),
    stressLevelValue: 38,
  };
  enc.onMesg(Number(Profile.MesgNum["STRESS_LEVEL"]), stress1);
  enc.onMesg(Number(Profile.MesgNum["STRESS_LEVEL"]), stress2);

  const scale: WeightScaleMesg = {
    timestamp: new Date(wakeMs),
    weight: 74.6,
    percentFat: 12.4,
  };
  enc.onMesg(Number(Profile.MesgNum["WEIGHT_SCALE"]), scale);

  const maxMet: MaxMetDataMesg = {
    updateTime: new Date(wakeMs),
    vo2Max: 56.5,
  };
  enc.onMesg(Number(Profile.MesgNum["MAX_MET_DATA"]), maxMet);

  return enc.close();
}

describe("Biometric DTO COALESCE Merger & Daytime Nap Attribution", () => {
  it("merges partial daily biometric updates non-destructively without nullifying existing columns", () => {
    const base = mergeDailyBiometricDtos(createEmptyDailyBiometricDto("2026-11-29"), {
      calendar_date: "2026-11-29",
      resting_hr_bpm: 47,
      stress_avg: 26,
      body_battery_wake: 88,
    });

    const enriched = mergeDailyBiometricDtos(base, {
      calendar_date: "2026-11-29",
      hrv_overnight_avg_ms: 69.5,
      hrv_status: "BALANCED",
      resting_hr_bpm: null,
    });

    expect(enriched.resting_hr_bpm).toBe(47);
    expect(enriched.stress_avg).toBe(26);
    expect(enriched.body_battery_wake).toBe(88);
    expect(enriched.hrv_overnight_avg_ms).toBe(69.5);
    expect(enriched.hrv_status).toBe("BALANCED");
  });

  it("classifies daytime naps (<3h between 10:00 and 18:00 local) and folds them into nap_total_sec", () => {
    expect(isDaytimeNapEpisode("2026-11-29T13:00:00.000Z", 2700, "Europe/Rome")).toBe(true);
    expect(isDaytimeNapEpisode("2026-11-28T23:00:00.000Z", 27_000, "Europe/Rome")).toBe(false);
    expect(isDaytimeNapEpisode("2026-11-29T14:00:00.000Z", 2700, "Invalid/Zone")).toBe(true);

    const overnight = {
      calendar_date: "2026-11-29",
      sleep_start_at: "2026-11-28T22:30:00.000Z",
      sleep_end_at: "2026-11-29T06:30:00.000Z",
      timezone_iana: "Europe/Rome",
      total_sleep_sec: 27_000,
      deep_sleep_sec: 6000,
      light_sleep_sec: 15_000,
      rem_sleep_sec: 6000,
      awake_sec: 1800,
      nap_total_sec: 0,
      sleep_score: 85,
      sleep_quality_qualifier: "GOOD" as const,
      avg_overnight_hr_bpm: 48,
      lowest_overnight_hr_bpm: 44,
      avg_overnight_hrv_ms: 71,
      avg_respiration_brpm: 14.2,
      avg_spo2_pct: 96.5,
      restless_moments_count: 3,
      hypnogram_stages: [],
      source_payload_hash: "1".repeat(64),
    };

    const afternoonNap = {
      ...overnight,
      sleep_start_at: "2026-11-29T13:15:00.000Z",
      sleep_end_at: "2026-11-29T14:00:00.000Z",
      total_sleep_sec: 2700,
      sleep_score: null,
      sleep_quality_qualifier: null,
      source_payload_hash: "2".repeat(64),
    };

    const secondOvernightEnriched = {
      ...overnight,
      total_sleep_sec: 27_600,
      sleep_score: null,
      sleep_quality_qualifier: null,
      avg_overnight_hrv_ms: null,
      hypnogram_stages: [{ start_offset_sec: 0, stage: "light" as const }],
      source_payload_hash: "3".repeat(64),
    };

    const mergedA = mergeSleepRecordDtos(overnight, afternoonNap);
    const mergedB = mergeSleepRecordDtos(afternoonNap, overnight);
    const mergedC = mergeSleepRecordDtos(overnight, secondOvernightEnriched);

    expect(mergedA.total_sleep_sec).toBe(27_000);
    expect(mergedA.nap_total_sec).toBe(2700);
    expect(mergedA.sleep_score).toBe(85);
    expect(mergedB.nap_total_sec).toBe(2700);
    expect(mergedC.total_sleep_sec).toBe(27_600);
    expect(mergedC.sleep_score).toBe(85);
    expect(mergedC.avg_overnight_hrv_ms).toBe(71);
    expect(mergeSleepRecordDtos(overnight, overnight)).toEqual(overnight);
  });

  it("normalizes sleep qualifiers and HRV statuses across all bands", () => {
    expect(normalizeHrvStatus("balanced")).toBe("BALANCED");
    expect(normalizeHrvStatus("unbalanced")).toBe("UNBALANCED");
    expect(normalizeHrvStatus("low")).toBe("LOW");
    expect(normalizeHrvStatus("poor")).toBe("POOR");
    expect(normalizeHrvStatus("none")).toBe("NONE");
    expect(normalizeHrvStatus("unknown")).toBeNull();
    expect(normalizeHrvStatus(123)).toBeNull();

    expect(normalizeSleepQualifier("excellent")).toBe("EXCELLENT");
    expect(normalizeSleepQualifier(null, 92)).toBe("EXCELLENT");
    expect(normalizeSleepQualifier(null, 83)).toBe("GOOD");
    expect(normalizeSleepQualifier(null, 68)).toBe("FAIR");
    expect(normalizeSleepQualifier(null, 45)).toBe("POOR");
    expect(normalizeSleepQualifier(null, null)).toBeNull();
  });
});

describe("Garmin .FIT Wellness / Monitoring / Sleep Decoder", () => {
  it("decodes sleep stages across DST transitions, ignores deleted naps, and extracts RHR/HRV/Stress/Weight/VO2Max", async () => {
    const fitBytes = buildDstSleepAndMonitoringFitBytes();
    const res = await parseFitBiometricsBytes(fitBytes, {
      defaultTimezone: "Europe/Rome",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.sleepRecords).toHaveLength(1);
    const sleep = res.sleepRecords[0];
    expect(sleep?.calendar_date).toBe("2026-03-29");
    expect(sleep?.deep_sleep_sec).toBe(90 * 60);
    expect(sleep?.rem_sleep_sec).toBe(90 * 60);
    expect(sleep?.awake_sec).toBe(15 * 60);
    expect(sleep?.nap_total_sec).toBe(1800);
    expect(sleep?.sleep_score).toBe(91);
    expect(sleep?.sleep_quality_qualifier).toBe("EXCELLENT");
    expect(sleep?.avg_overnight_hrv_ms).toBe(74);

    const daily = res.dailyBiometrics.find((d) => d.calendar_date === "2026-03-29");
    expect(daily?.resting_hr_bpm).toBe(46);
    expect(daily?.seven_day_avg_rhr_bpm).toBe(47);
    expect(daily?.steps_count).toBe(11_420);
    expect(daily?.hrv_overnight_avg_ms).toBe(74);
    expect(daily?.hrv_7d_baseline_ms).toBe(70);
    expect(daily?.hrv_status).toBe("BALANCED");
    expect(daily?.stress_avg).toBe(30);
    expect(daily?.stress_max).toBe(38);
    expect(daily?.body_mass_kg).toBe(74.6);
    expect(daily?.body_fat_pct).toBe(12.4);
    expect(daily?.vo2max_running).toBe(56.5);
  });

  it("handles truncated wellness FIT files and rejects empty, oversized, bad-header, and CRC-tampered files", async () => {
    const valid = buildDstSleepAndMonitoringFitBytes();

    const truncated = valid.slice(0, valid.byteLength - 6);
    const truncRes = await parseFitBiometricsBytes(truncated);
    expect(truncRes.ok).toBe(true);
    if (truncRes.ok) {
      expect(truncRes.warnings).toContain("TRUNCATED_FIT_RECOVERED");
    }

    const tampered = new Uint8Array(valid);
    const lastIdx = tampered.length - 1;
    tampered[lastIdx] = (tampered[lastIdx] ?? 0) ^ 0xff;
    expect((await parseFitBiometricsBytes(tampered)).ok).toBe(false);

    expect((await parseFitBiometricsBytes(new Uint8Array(0))).ok).toBe(false);
    expect((await parseFitBiometricsBytes(valid, { maxPayloadBytes: 20 })).ok).toBe(false);
    expect((await parseFitBiometricsBytes(new Uint8Array([9, 9, 9]))).ok).toBe(false);

    const emptyEnc = new Encoder();
    const emptyFileId: FileIdMesg = { type: "settings", manufacturer: "garmin" };
    emptyEnc.onMesg(Number(Profile.MesgNum["FILE_ID"]), emptyFileId);
    expect((await parseFitBiometricsBytes(emptyEnc.close())).ok).toBe(false);
  });
});

describe("Garmin Connect JSON, CSV & Multi-File ZIP Wellness Pipeline", () => {
  const sleepJson = JSON.stringify([
    {
      dailySleepDTO: {
        sleepStartTimestampGMT: "2026-11-29T04:15:00.0",
        sleepEndTimestampGMT: "2026-11-29T12:00:00.0",
        deepSleepSeconds: 5400,
        lightSleepSeconds: 16_200,
        remSleepSeconds: 6300,
        awakeSleepSeconds: 900,
        averageRespirationValue: 13.8,
        averageSpO2Value: 97.0,
        avgSleepHeartRate: 49.2,
        lowestHeartRate: 44,
        restlessMomentsCount: 4,
        sleepScores: {
          overall: { value: 84, qualifierKey: "GOOD" },
        },
      },
      avgOvernightHrv: 68.4,
      sleepLevels: [
        { startGMT: "2026-11-29T04:15:00.0", activityLevel: "light" },
        { startGMT: "2026-11-29T05:00:00.0", activityLevel: "deep" },
        { startGMT: "2026-11-29T06:30:00.0", activityLevel: "rem" },
        { startGMT: "2026-11-29T08:00:00.0", activityLevel: "awake" },
      ],
    },
  ]);

  const udsJson = JSON.stringify([
    {
      calendarDate: "2026-11-29",
      restingHeartRate: 46,
      sevenDayAvgRestingHeartRate: 47.5,
      minHeartRate: 43,
      maxHeartRate: 168,
      averageStressLevel: 25,
      maxStressLevel: 74,
      restStressDuration: 36_000,
      lowStressDuration: 18_000,
      mediumStressDuration: 7200,
      highStressDuration: 1800,
      bodyBatteryChargedValue: 64,
      bodyBatteryDrainedValue: 58,
      bodyBatteryHighestValue: 92,
      bodyBatteryLowestValue: 28,
      bodyBatteryAtWakeTime: 90,
      totalSteps: 12_540,
      floorsAscended: 14.5,
      activeKilocalories: 710,
      totalKilocalories: 2610,
      moderateIntensityMinutes: 40,
      vigorousIntensityMinutes: 30,
      weightGrams: 74_500,
      bodyFatPercentage: 12.2,
      vo2MaxValue: 57.0,
    },
  ]);

  const hrvJson = JSON.stringify({
    hrvSummaries: [
      {
        calendarDate: "2026-11-29",
        weeklyAvg: 66,
        lastNightAvg: 68.4,
        lastNight5MinHigh: 89,
        baseline: { balancedLow: 60, balancedUpper: 75 },
        status: "BALANCED",
      },
    ],
  });

  const wellnessCsv = [
    "Calendar Date,Resting Heart Rate,HRV,HRV Status,Stress,Body Battery,Steps,Weight,Sleep Score,Sleep Quality,Sleep Hours",
    '2026-11-28,48,65.2,"BALANCED",27,84,9850,74.8,81,"GOOD ""A""",7.5',
    "2026-11-27,--,--,--,--,--,--,--,--,--,--",
  ].join("\n");

  it("attributes America/New_York UTC-crossing sleep to wake-up date and merges ZIP wellness bundles idempotently", async () => {
    const archive = zipSync({
      "DI_CONNECT/DI-Connect-Wellness/2026_sleepData.json": strToU8(sleepJson),
      "DI_CONNECT/DI-Connect-Wellness/2026_sleepData_dup.json": strToU8(sleepJson),
      "DI_CONNECT/DI-Connect-Wellness/UDSFile_2026.json": strToU8(udsJson),
      "DI_CONNECT/DI-Connect-Wellness/2026_hrvStatus.json": strToU8(hrvJson),
      "DI_CONNECT/DI-Connect-Wellness/2026_monitor.fit": buildDstSleepAndMonitoringFitBytes(),
      "DI_CONNECT/DI-Connect-Wellness/summary.csv": strToU8(wellnessCsv),
      "DI_CONNECT/DI-Connect-User/user_profile.json": strToU8('{"displayName":"Athlete"}'),
      "DI_CONNECT/readme.txt": strToU8("ignored"),
    });

    const firstRun = await ingestBiometricsUpload(
      { filename: "garmin-gdpr-export.zip", bytes: archive },
      { defaultTimezone: "America/New_York", maxArchiveBytes: 10_000_000 },
    );
    const secondRun = await ingestBiometricsUpload(
      { filename: "garmin-gdpr-export.zip", bytes: archive },
      { defaultTimezone: "America/New_York", maxArchiveBytes: 10_000_000 },
    );

    expect(firstRun.ok).toBe(true);
    expect(secondRun).toEqual(firstRun);
    if (!firstRun.ok) return;

    expect(firstRun.warnings).toContain("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED");
    expect(firstRun.warnings).toContain("SKIPPED_UNSUPPORTED_ARCHIVE_ENTRY");
    expect(firstRun.sleepRecords).toHaveLength(3); // 2026-03-29 (FIT), 2026-11-28 (CSV), 2026-11-29 (JSON)

    const nov29Sleep = firstRun.sleepRecords.find((s) => s.calendar_date === "2026-11-29");
    expect(nov29Sleep?.sleep_score).toBe(84);
    expect(nov29Sleep?.hypnogram_stages).toHaveLength(4);

    const nov29Bio = firstRun.dailyBiometrics.find((d) => d.calendar_date === "2026-11-29");
    expect(nov29Bio?.resting_hr_bpm).toBe(46);
    expect(nov29Bio?.body_battery_wake).toBe(90);
    expect(nov29Bio?.hrv_overnight_avg_ms).toBe(68.4);
    expect(nov29Bio?.hrv_7d_baseline_ms).toBe(66);
    expect(nov29Bio?.hrv_baseline_low_ms).toBe(60);
    expect(nov29Bio?.hrv_baseline_high_ms).toBe(75);
    expect(nov29Bio?.body_mass_kg).toBe(74.5);
  });

  it("handles single-file dispatch, numeric epoch timestamps, and rejects malformed/unsupported uploads", async () => {
    const epochObjJson = JSON.stringify([
      {
        dailySummary: {
          summaryDate: "2026-11-28",
          currentDayRestingHeartRate: 49,
        },
      },
      {
        calendarDate: "2026-11-28",
        sleepStartTimestampGMT: 1_764_280_800,
        sleepEndTimestampGMT: 1_764_309_600_000,
        sleepTimeSeconds: 26_000,
        avgOvernightHrv: 70,
        sleepLevels: [
          { startTimeGMT: 1_764_280_800, stage: 0 },
          { startTimeGMT: 1_764_284_400, stage: 1 },
          { startTimeGMT: 1_764_288_000, stage: 2 },
          { startTimeGMT: 1_764_291_600, stage: 3 },
        ],
      },
      {
        calendarDate: "2026-11-28",
        sleepStartAt: "2026-11-28T14:00:00Z",
        sleepEndAt: "2026-11-28T14:30:00Z",
        sleepTimeSeconds: 1800,
      },
    ]);
    expect(
      (await ingestBiometricsUpload({ filename: "epoch.json", bytes: strToU8(epochObjJson) })).ok,
    ).toBe(true);
    expect(
      (await ingestBiometricsUpload({ filename: "health.csv", bytes: strToU8(wellnessCsv) })).ok,
    ).toBe(true);
    expect(
      (
        await ingestBiometricsUpload({
          filename: "monitor.fit",
          bytes: buildDstSleepAndMonitoringFitBytes(),
        })
      ).ok,
    ).toBe(true);

    expect((await parseGarminWellnessJsonBytes(new Uint8Array(0))).ok).toBe(false);
    expect(
      (await parseGarminWellnessJsonBytes(strToU8(sleepJson), { maxPayloadBytes: 10 })).ok,
    ).toBe(false);
    expect((await parseGarminWellnessJsonBytes(strToU8("{not-json"))).ok).toBe(false);
    expect((await parseGarminWellnessJsonBytes(strToU8('{"unrelated":true}'))).ok).toBe(false);

    expect((await parseGarminWellnessCsvBytes(new Uint8Array(0))).ok).toBe(false);
    expect(
      (await parseGarminWellnessCsvBytes(strToU8(wellnessCsv), { maxPayloadBytes: 10 })).ok,
    ).toBe(false);
    expect((await parseGarminWellnessCsvBytes(strToU8("Date,RHR"))).ok).toBe(false);
    expect(
      (await parseGarminWellnessCsvBytes(strToU8("Date,RHR\ninvalid-date,--"))).ok,
    ).toBe(false);

    const badExt = await parseSingleBiometricFile({
      filename: "script.sh",
      bytes: strToU8("echo nope"),
    });
    expect(badExt.ok).toBe(false);

    const emptyWellnessZip = zipSync({
      "profile.json": strToU8('{"name":"no-biometrics"}'),
    });
    expect(
      (await ingestBiometricsUpload({ filename: "empty.zip", bytes: emptyWellnessZip })).ok,
    ).toBe(false);

    const slipWellnessZip = zipSync({
      "../evil.json": strToU8(sleepJson),
    });
    expect(
      (await ingestBiometricsUpload({ filename: "slip.zip", bytes: slipWellnessZip })).ok,
    ).toBe(false);
  });

  it("decodes lactate threshold, Garmin race predictions, and Health Snapshot fields from enriched UDS JSON", async () => {
    const enrichedJson = JSON.stringify([
      {
        calendarDate: "2026-12-03",
        restingHeartRate: 46,
        lactateThresholdHeartRate: 171,
        lactateThresholdPaceSecPerKm: 255,
        garmin5kPredSec: 1185,
        garmin10kPredSec: 2490,
        garminHalfPredSec: 5520,
        garminMarathonPredSec: 11_700,
        snapshotHrBpm: 50,
        snapshotHrvMs: 68.5,
        snapshotRespirationBrpm: 13.8,
        snapshotSpo2Pct: 98.0,
        snapshotStress: 18,
      },
    ]);

    const res = await parseGarminWellnessJsonBytes(strToU8(enrichedJson));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const bio = res.dailyBiometrics[0];
    expect(bio?.lactate_threshold_hr_bpm).toBe(171);
    expect(bio?.lactate_threshold_pace_sec_per_km).toBe(255);
    expect(bio?.garmin_5k_pred_sec).toBe(1185);
    expect(bio?.garmin_10k_pred_sec).toBe(2490);
    expect(bio?.garmin_half_pred_sec).toBe(5520);
    expect(bio?.garmin_marathon_pred_sec).toBe(11_700);
    expect(bio?.snapshot_hr_bpm).toBe(50);
    expect(bio?.snapshot_hrv_ms).toBe(68.5);
    expect(bio?.snapshot_respiration_brpm).toBe(13.8);
    expect(bio?.snapshot_spo2_pct).toBe(98.0);
    expect(bio?.snapshot_stress).toBe(18);
  });

  it("decodes Garmin dateWeightList, dailyWeightSummaries, and CSV body_fat_pct", async () => {
    const bodyCompJson = JSON.stringify({
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      dateWeightList: [
        {
          calendarDate: "2026-12-01",
          weight: 74_850,
          bodyFat: 12.6,
          timestampGMT: 1_764_576_000_000,
        },
        {
          calendarDate: "2026-12-02",
          weight: 74.6,
          bodyFat: 12.5,
        },
      ],
    });

    const bodyCompRes = await parseGarminWellnessJsonBytes(strToU8(bodyCompJson));
    expect(bodyCompRes.ok).toBe(true);
    if (!bodyCompRes.ok) return;
    expect(bodyCompRes.dailyBiometrics).toHaveLength(2);
    expect(bodyCompRes.dailyBiometrics[0]?.body_mass_kg).toBe(74.85);
    expect(bodyCompRes.dailyBiometrics[0]?.body_fat_pct).toBe(12.6);
    expect(bodyCompRes.dailyBiometrics[1]?.body_mass_kg).toBe(74.6);
    expect(bodyCompRes.dailyBiometrics[1]?.body_fat_pct).toBe(12.5);

    const weighInsJson = JSON.stringify({
      dailyWeightSummaries: [
        "ignored-non-object",
        {
          summaryDate: "2026-12-03",
          allWeightMetrics: [
            { weight: 74_900, timestampGMT: 1_764_748_800_000 },
            { weight: 5_000 }, // implausible (< 20 kg), filtered out
          ],
          latestWeight: {
            weight: 74_400,
            bodyFat: 12.3,
            timestampGMT: 1_764_752_400_000,
          },
        },
        {
          summaryDate: "2026-12-04",
          allWeightMetrics: [
            {
              calendarDate: "2026-12-04",
              weightKg: 74.2,
              bodyFatPercentage: 12.1,
            },
          ],
        },
      ],
    });

    const weighInsRes = await parseGarminWellnessJsonBytes(strToU8(weighInsJson));
    expect(weighInsRes.ok).toBe(true);
    if (!weighInsRes.ok) return;
    const dec03 = weighInsRes.dailyBiometrics.find((d) => d.calendar_date === "2026-12-03");
    const dec04 = weighInsRes.dailyBiometrics.find((d) => d.calendar_date === "2026-12-04");
    expect(dec03?.body_mass_kg).toBe(74.4);
    expect(dec03?.body_fat_pct).toBe(12.3);
    expect(dec04?.body_mass_kg).toBe(74.2);
    expect(dec04?.body_fat_pct).toBe(12.1);

    const csvWithFat = [
      "Calendar Date,Weight,Body Fat Pct",
      "2026-12-05,74.1,12.0",
    ].join("\n");
    const csvRes = await parseGarminWellnessCsvBytes(strToU8(csvWithFat));
    expect(csvRes.ok).toBe(true);
    if (!csvRes.ok) return;
    expect(csvRes.dailyBiometrics[0]?.body_mass_kg).toBe(74.1);
    expect(csvRes.dailyBiometrics[0]?.body_fat_pct).toBe(12.0);
  });
});
