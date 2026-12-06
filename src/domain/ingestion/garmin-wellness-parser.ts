/**
 * Stateless Garmin Connect / GDPR DI-Connect Wellness JSON and CSV decoders.
 */

import {
  type BreathingDisruptionEventDto,
  CalendarDateSchema,
  createEmptyDailyBiometricDto,
  type HypnogramStageDto,
  mergeDailyBiometricDtos,
  mergeSleepRecordDtos,
  normalizeHrvStatus,
  normalizeSleepQualifier,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
  ParsedSleepRecordDtoSchema,
  type SleepStreamsDto,
  SleepStreamsDtoSchema,
} from "@/domain/biometrics/biometric-dto";
import { analyzeSleepRespiratoryEvents } from "@/domain/biometrics/respiratory-events";
import type {
  BiometricParseResult,
  BiometricParserOptions,
} from "@/domain/ingestion/fit-biometrics-parser";
import {
  computeBytesSha256Hex,
  resolveLocalCalendarDate,
} from "@/domain/ingestion/workout-dto";

const DEFAULT_MAX_WELLNESS_BYTES = 26_214_400;

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed.length === 0 || trimmed === "--" || trimmed.toLowerCase() === "null") {
      return null;
    }
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function boundedInt(val: unknown, min: number, max: number): number | null {
  const n = asNumber(val);
  if (n === null) return null;
  const r = Math.round(n);
  return r >= min && r <= max ? r : null;
}

function boundedFloat(
  val: unknown,
  min: number,
  max: number,
  decimals = 2,
): number | null {
  const n = asNumber(val);
  if (n === null || n < min || n > max) return null;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

function pickField(
  obj: Record<string, unknown>,
  keys: readonly string[],
): unknown {
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined && val !== null && val !== "") {
      return val;
    }
  }
  return undefined;
}

function parseGarminTimestampToIso(val: unknown): string | null {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    const ms = val < 100_000_000_000 ? val * 1000 : val;
    return new Date(ms).toISOString();
  }
  if (typeof val === "string" && val.trim().length > 0) {
    const trimmed = val.trim();
    const isoCandidate =
      /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
        ? `${trimmed.replace(" ", "T")}Z`
        : trimmed;
    const d = new Date(isoCandidate);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return null;
}

function parseHypnogramLevels(
  rawLevels: unknown,
  sleepStartMs: number,
): HypnogramStageDto[] {
  if (!Array.isArray(rawLevels)) return [];
  const stages: HypnogramStageDto[] = [];

  for (const item of rawLevels) {
    const obj = asRecord(item);
    if (!obj) continue;
    const startIso = parseGarminTimestampToIso(obj["startGMT"] ?? obj["startTimeGMT"]);
    const rawStage = String(obj["activityLevel"] ?? obj["stage"] ?? "").toLowerCase();

    let stage: "deep" | "light" | "rem" | "awake" | null = null;
    if (rawStage === "deep" || rawStage === "0") stage = "deep";
    else if (rawStage === "light" || rawStage === "1") stage = "light";
    else if (rawStage === "rem" || rawStage === "2") stage = "rem";
    else if (rawStage === "awake" || rawStage === "3") stage = "awake";

    if (startIso && stage) {
      const offsetSec = Math.max(
        0,
        Math.round((new Date(startIso).getTime() - sleepStartMs) / 1000),
      );
      stages.push({ start_offset_sec: offsetSec, stage });
    }
  }
  return stages;
}

const MAX_SLEEP_STREAM_SAMPLES = 5000;

function extractOffsetSeries(
  rawArray: unknown,
  sleepStartMs: number,
  timeKeys: readonly string[],
  valueKey: string,
  minVal: number,
  maxVal: number,
  roundInt: boolean,
): { offsets: number[]; values: number[] } {
  if (!Array.isArray(rawArray)) return { offsets: [], values: [] };
  const pairs: { offset: number; val: number }[] = [];

  for (const item of rawArray) {
    const obj = asRecord(item);
    if (!obj) continue;
    const rawTime = pickField(obj, timeKeys);
    const iso = parseGarminTimestampToIso(rawTime);
    const rawVal = asNumber(obj[valueKey]);
    if (!iso || rawVal === null || rawVal < minVal || rawVal > maxVal) continue;
    const offset = Math.round((new Date(iso).getTime() - sleepStartMs) / 1000);
    if (offset < 0 || offset > 86_400) continue;
    const val = roundInt ? Math.round(rawVal) : Math.round(rawVal * 100) / 100;
    pairs.push({ offset, val });
  }

  pairs.sort((a, b) => a.offset - b.offset);
  const offsets: number[] = [];
  const values: number[] = [];
  let prevOffset = -1;
  for (const p of pairs) {
    if (p.offset === prevOffset) continue;
    prevOffset = p.offset;
    offsets.push(p.offset);
    values.push(p.val);
    if (offsets.length >= MAX_SLEEP_STREAM_SAMPLES) break;
  }
  return { offsets, values };
}

function extractSpo2Series(
  rawArray: unknown,
  sleepStartMs: number,
): { offsets: number[]; values: number[]; confidence: number[] } {
  if (!Array.isArray(rawArray)) return { offsets: [], values: [], confidence: [] };
  const rows: { offset: number; val: number; conf: number }[] = [];

  for (const item of rawArray) {
    const obj = asRecord(item);
    if (!obj) continue;
    const rawTime = pickField(obj, ["epochTimestamp", "startGMT", "startTimeGMT"]);
    const iso = parseGarminTimestampToIso(rawTime);
    const rawVal = asNumber(obj["spo2Reading"] ?? obj["value"]);
    if (!iso || rawVal === null || rawVal < 50 || rawVal > 100) continue;
    const offset = Math.round((new Date(iso).getTime() - sleepStartMs) / 1000);
    if (offset < 0 || offset > 86_400) continue;
    const rawConf = asNumber(obj["readingConfidence"]);
    const conf =
      rawConf !== null && rawConf >= 0 && rawConf <= 100 ? Math.round(rawConf) : 3;
    rows.push({ offset, val: Math.round(rawVal), conf });
  }

  rows.sort((a, b) => a.offset - b.offset);
  const offsets: number[] = [];
  const values: number[] = [];
  const confidence: number[] = [];
  let prevOffset = -1;
  for (const r of rows) {
    if (r.offset === prevOffset) continue;
    prevOffset = r.offset;
    offsets.push(r.offset);
    values.push(r.val);
    confidence.push(r.conf);
    if (offsets.length >= MAX_SLEEP_STREAM_SAMPLES) break;
  }
  return { offsets, values, confidence };
}

function extractBreathingDisruptions(
  rawArray: unknown,
  sleepStartMs: number,
): BreathingDisruptionEventDto[] {
  if (!Array.isArray(rawArray)) return [];
  const events: BreathingDisruptionEventDto[] = [];
  for (const item of rawArray) {
    const obj = asRecord(item);
    if (!obj) continue;
    const startIso = parseGarminTimestampToIso(pickField(obj, ["startGMT", "startTimeGMT"]));
    if (!startIso) continue;
    const endIso = parseGarminTimestampToIso(pickField(obj, ["endGMT", "endTimeGMT"]));
    const startSec = Math.max(0, Math.round((new Date(startIso).getTime() - sleepStartMs) / 1000));
    const endSec = endIso
      ? Math.max(startSec, Math.round((new Date(endIso).getTime() - sleepStartMs) / 1000))
      : startSec + 30;
    const val = asNumber(obj["value"]);
    events.push({
      start_offset_sec: startSec,
      end_offset_sec: endSec,
      value: val,
    });
  }
  return events.sort((a, b) => a.start_offset_sec - b.start_offset_sec);
}

function parseSleepStreams(
  rawObj: Record<string, unknown>,
  sleepStartMs: number,
): SleepStreamsDto | null {
  const hr = extractOffsetSeries(
    rawObj["sleepHeartRate"],
    sleepStartMs,
    ["startGMT", "startTimeGMT"],
    "value",
    20,
    220,
    true,
  );
  const spo2 = extractSpo2Series(
    rawObj["wellnessEpochSPO2DataDTOList"],
    sleepStartMs,
  );
  const resp = extractOffsetSeries(
    rawObj["wellnessEpochRespirationDataDTOList"],
    sleepStartMs,
    ["startTimeGMT", "startGMT"],
    "respirationValue",
    4,
    50,
    false,
  );
  const move = extractOffsetSeries(
    rawObj["sleepMovement"],
    sleepStartMs,
    ["startGMT", "startTimeGMT"],
    "activityLevel",
    0,
    1000,
    false,
  );
  const hrv = extractOffsetSeries(
    rawObj["hrvData"],
    sleepStartMs,
    ["startGMT", "startTimeGMT"],
    "value",
    1,
    400,
    false,
  );
  const stress = extractOffsetSeries(
    rawObj["sleepStress"],
    sleepStartMs,
    ["startGMT", "startTimeGMT"],
    "value",
    0,
    100,
    true,
  );
  const disruptions = extractBreathingDisruptions(
    rawObj["breathingDisruptionData"],
    sleepStartMs,
  );

  const hasAnyStream =
    hr.offsets.length > 0 ||
    spo2.offsets.length > 0 ||
    resp.offsets.length > 0 ||
    move.offsets.length > 0 ||
    hrv.offsets.length > 0 ||
    stress.offsets.length > 0 ||
    disruptions.length > 0;

  if (!hasAnyStream) return null;

  return SleepStreamsDtoSchema.parse({
    hr_offset_sec: hr.offsets,
    hr_bpm: hr.values,
    spo2_offset_sec: spo2.offsets,
    spo2_pct: spo2.values,
    spo2_confidence: spo2.confidence,
    resp_offset_sec: resp.offsets,
    resp_brpm: resp.values,
    movement_offset_sec: move.offsets,
    movement_level: move.values,
    hrv_offset_sec: hrv.offsets,
    hrv_ms: hrv.values,
    stress_offset_sec: stress.offsets,
    stress_level: stress.values,
    breathing_disruption_events: disruptions,
    parser_version: "1.0.0",
  });
}

async function extractSleepDtoFromRecord(
  rawObj: Record<string, unknown>,
  timezoneIana: string,
  payloadHash: string,
): Promise<ParsedSleepRecordDto | null> {
  const dto = asRecord(rawObj["dailySleepDTO"]) ?? rawObj;

  const deepSec = Math.max(0, boundedInt(dto["deepSleepSeconds"], 0, 86_400) ?? 0);
  const lightSec = Math.max(0, boundedInt(dto["lightSleepSeconds"], 0, 86_400) ?? 0);
  const remSec = Math.max(0, boundedInt(dto["remSleepSeconds"], 0, 86_400) ?? 0);
  const awakeSec = Math.max(0, boundedInt(dto["awakeSleepSeconds"], 0, 86_400) ?? 0);
  const explicitSleepSec = boundedInt(dto["sleepTimeSeconds"], 0, 86_400);
  const totalSleepSec = explicitSleepSec ?? deepSec + lightSec + remSec;

  if (totalSleepSec <= 0 || totalSleepSec > 86_400) {
    return null;
  }

  const rawCalendarDate =
    typeof dto["calendarDate"] === "string" ? dto["calendarDate"].trim() : "";
  const validExplicitDate = CalendarDateSchema.safeParse(rawCalendarDate).success
    ? rawCalendarDate
    : null;

  const parsedStartIso = parseGarminTimestampToIso(
    pickField(dto, ["sleepStartTimestampGMT", "sleepStartTimestampLocal", "sleepStartAt"]),
  );
  const parsedEndIso = parseGarminTimestampToIso(
    pickField(dto, ["sleepEndTimestampGMT", "sleepEndTimestampLocal", "sleepEndAt"]),
  );

  const fallbackWakeMs = validExplicitDate
    ? new Date(`${validExplicitDate}T07:00:00.000Z`).getTime()
    : null;
  const endIso =
    parsedEndIso ?? (fallbackWakeMs !== null ? new Date(fallbackWakeMs).toISOString() : null);
  const startIso =
    parsedStartIso ??
    (endIso !== null
      ? new Date(new Date(endIso).getTime() - (totalSleepSec + awakeSec) * 1000).toISOString()
      : null);

  if (!startIso || !endIso || new Date(endIso).getTime() <= new Date(startIso).getTime()) {
    return null;
  }

  const { localDate: computedWakeDate, resolvedTimezone } = resolveLocalCalendarDate(
    endIso,
    timezoneIana,
  );
  const calendarDate = validExplicitDate ?? computedWakeDate;

  const sleepScoresObj = asRecord(dto["sleepScores"]);
  const overallScoreObj = asRecord(sleepScoresObj?.["overall"]);
  const score = boundedInt(
    overallScoreObj?.["value"] ?? dto["overallSleepScore"] ?? dto["sleepScore"],
    0,
    100,
  );
  const qualifier = normalizeSleepQualifier(
    overallScoreObj?.["qualifierKey"] ?? dto["sleepQualityQualifier"],
    score,
  );

  const avgHrv = boundedFloat(
    dto["avgOvernightHrv"] ?? rawObj["avgOvernightHrv"],
    1,
    350,
  );

  const rowSeedBytes = new TextEncoder().encode(
    `${payloadHash}:${calendarDate}:${startIso}`,
  );
  const rowHash = await computeBytesSha256Hex(rowSeedBytes);

  const startMs = new Date(startIso).getTime();
  const hypnogramStages = parseHypnogramLevels(
    rawObj["sleepLevels"] ?? dto["sleepLevels"],
    startMs,
  );
  const streams = parseSleepStreams(rawObj, startMs);
  const respiratory = analyzeSleepRespiratoryEvents({
    streams,
    hypnogramStages,
  });

  return ParsedSleepRecordDtoSchema.parse({
    calendar_date: calendarDate,
    sleep_start_at: startIso,
    sleep_end_at: endIso,
    timezone_iana: resolvedTimezone,
    total_sleep_sec: totalSleepSec,
    deep_sleep_sec: deepSec,
    light_sleep_sec: lightSec,
    rem_sleep_sec: remSec,
    awake_sec: awakeSec,
    nap_total_sec: Math.max(
      0,
      boundedInt(pickField(dto, ["napTimeSeconds"]) ?? rawObj["napTimeSeconds"], 0, 43_200) ?? 0,
    ),
    sleep_score: score,
    sleep_quality_qualifier: qualifier,
    avg_overnight_hr_bpm: boundedFloat(
      dto["avgSleepHeartRate"] ?? dto["avgHeartRate"],
      20,
      220,
    ),
    lowest_overnight_hr_bpm: boundedInt(
      dto["lowestHeartRate"] ?? dto["minHeartRate"],
      20,
      220,
    ),
    avg_overnight_hrv_ms: avgHrv,
    avg_respiration_brpm: boundedFloat(
      dto["averageRespirationValue"] ?? rawObj["averageRespirationValue"],
      4,
      50,
      1,
    ),
    avg_spo2_pct: boundedFloat(
      dto["averageSpO2Value"] ?? rawObj["averageSpO2Value"],
      50,
      100,
      1,
    ),
    restless_moments_count: boundedInt(
      dto["restlessMomentsCount"] ?? rawObj["restlessMomentsCount"],
      0,
      1000,
    ),
    hypnogram_stages: hypnogramStages,
    source_payload_hash: rowHash,
    est_odi3_per_hour: respiratory.est_odi3_per_hour,
    est_odi4_per_hour: respiratory.est_odi4_per_hour,
    spo2_min_pct: respiratory.spo2_min_pct,
    spo2_t90_sec: respiratory.spo2_t90_sec,
    cvhr_index_per_hour: respiratory.cvhr_index_per_hour,
    valid_spo2_sec: respiratory.valid_spo2_sec,
    respiratory_algorithm_version: streams ? respiratory.algorithm_version : null,
    streams,
  });
}

function extractDailyBiometricPatchFromRecord(
  rawObj: Record<string, unknown>,
): (Partial<ParsedDailyBiometricDto> & { calendar_date: string }) | null {
  const uds = asRecord(rawObj["dailySummary"]) ?? rawObj;
  const rawDateVal = pickField(uds, ["calendarDate", "summaryDate"]);
  const rawDate = typeof rawDateVal === "string" ? rawDateVal.trim() : "";

  if (!CalendarDateSchema.safeParse(rawDate).success) {
    return null;
  }

  const baselineObj = asRecord(uds["baseline"]);
  const weightGrams = asNumber(uds["weightGrams"]);
  const rawWeight = asNumber(uds["weight"]);
  const resolvedWeightKg =
    uds["weightKg"] ??
    (weightGrams !== null
      ? weightGrams / 1000
      : rawWeight !== null
        ? rawWeight > 1000
          ? rawWeight / 1000
          : rawWeight
        : null);
  const bodyMassKg = boundedFloat(resolvedWeightKg, 20, 300);
  const rawMuscleGrams = asNumber(uds["muscleMass"]);
  const resolvedLeanMassKg =
    uds["leanBodyMassKg"] ?? (rawMuscleGrams !== null ? rawMuscleGrams / 1000 : null);
  const rawBoneGrams = asNumber(uds["boneMass"]);
  const resolvedBoneMassKg =
    uds["boneMassKg"] ?? (rawBoneGrams !== null ? rawBoneGrams / 1000 : null);
  const rawWaterPct = asNumber(uds["bodyWater"]);
  const resolvedWaterMassKg =
    uds["bodyWaterMassKg"] ??
    (rawWaterPct !== null && bodyMassKg !== null ? (bodyMassKg * rawWaterPct) / 100 : null);
  const patch: Partial<ParsedDailyBiometricDto> & { calendar_date: string } = {
    calendar_date: rawDate,
    resting_hr_bpm: boundedInt(
      pickField(uds, ["restingHeartRate", "currentDayRestingHeartRate"]),
      20,
      220,
    ),
    seven_day_avg_rhr_bpm: boundedFloat(
      pickField(uds, ["sevenDayAvgRestingHeartRate", "lastSevenDaysAvgRestingHeartRate"]),
      20,
      220,
    ),
    min_hr_bpm: boundedInt(uds["minHeartRate"], 20, 220),
    max_hr_bpm: boundedInt(uds["maxHeartRate"], 25, 255),
    hrv_overnight_avg_ms: boundedFloat(
      pickField(uds, ["lastNightAvg", "avgOvernightHrv"]),
      1,
      350,
    ),
    hrv_5min_high_ms: boundedFloat(uds["lastNight5MinHigh"], 1, 400),
    hrv_7d_baseline_ms: boundedFloat(uds["weeklyAvg"], 1, 350),
    hrv_baseline_low_ms: boundedFloat(
      baselineObj?.["balancedLow"] ?? uds["baselineBalancedLow"],
      0,
      400,
    ),
    hrv_baseline_high_ms: boundedFloat(
      baselineObj?.["balancedUpper"] ?? uds["baselineBalancedUpper"],
      0,
      400,
    ),
    hrv_status: normalizeHrvStatus(pickField(uds, ["hrvStatus", "status"])),
    stress_avg: boundedInt(
      pickField(uds, ["averageStressLevel", "allDayStressAverage"]),
      0,
      100,
    ),
    stress_max: boundedInt(uds["maxStressLevel"], 0, 100),
    stress_rest_sec: boundedInt(uds["restStressDuration"], 0, 86_400),
    stress_low_sec: boundedInt(uds["lowStressDuration"], 0, 86_400),
    stress_medium_sec: boundedInt(uds["mediumStressDuration"], 0, 86_400),
    stress_high_sec: boundedInt(uds["highStressDuration"], 0, 86_400),
    body_battery_charged: boundedInt(uds["bodyBatteryChargedValue"], 0, 100),
    body_battery_drained: boundedInt(uds["bodyBatteryDrainedValue"], 0, 100),
    body_battery_high: boundedInt(uds["bodyBatteryHighestValue"], 0, 100),
    body_battery_low: boundedInt(uds["bodyBatteryLowestValue"], 0, 100),
    body_battery_wake: boundedInt(uds["bodyBatteryAtWakeTime"], 0, 100),
    steps_count: boundedInt(pickField(uds, ["totalSteps", "steps"]), 0, 200_000),
    floors_climbed: boundedFloat(uds["floorsAscended"], 0, 5000, 1),
    active_kilocalories: boundedInt(uds["activeKilocalories"], 0, 30_000),
    total_kilocalories: boundedInt(uds["totalKilocalories"], 0, 40_000),
    moderate_intensity_min: boundedInt(uds["moderateIntensityMinutes"], 0, 1440),
    vigorous_intensity_min: boundedInt(uds["vigorousIntensityMinutes"], 0, 1440),
    body_mass_kg: bodyMassKg,
    body_fat_pct: boundedFloat(pickField(uds, ["bodyFatPercentage", "bodyFat"]), 1, 75, 1),
    lean_body_mass_kg: boundedFloat(resolvedLeanMassKg, 10, 250),
    bone_mass_kg: boundedFloat(resolvedBoneMassKg, 0.5, 20),
    body_water_mass_kg: boundedFloat(resolvedWaterMassKg, 5, 200),
    bmr_kcal: boundedInt(pickField(uds, ["bmrKcal", "basalMet"]), 500, 6000),
    vo2max_running: boundedFloat(pickField(uds, ["vo2MaxValue", "vo2Max"]), 10, 99, 1),
    lactate_threshold_hr_bpm: boundedInt(
      pickField(uds, ["lactateThresholdHeartRate", "lactateThresholdHrBpm"]),
      80,
      220,
    ),
    lactate_threshold_pace_sec_per_km: boundedInt(
      uds["lactateThresholdPaceSecPerKm"],
      120,
      900,
    ),
    garmin_5k_pred_sec: boundedInt(pickField(uds, ["time5K", "garmin5kPredSec"]), 600, 7200),
    garmin_10k_pred_sec: boundedInt(pickField(uds, ["time10K", "garmin10kPredSec"]), 1200, 14400),
    garmin_half_pred_sec: boundedInt(
      pickField(uds, ["timeHalfMarathon", "garminHalfPredSec"]),
      2700,
      28800,
    ),
    garmin_marathon_pred_sec: boundedInt(
      pickField(uds, ["timeMarathon", "garminMarathonPredSec"]),
      6000,
      57600,
    ),
    snapshot_hr_bpm: boundedInt(uds["snapshotHrBpm"], 25, 220),
    snapshot_hrv_ms: boundedFloat(uds["snapshotHrvMs"], 1, 350, 1),
    snapshot_respiration_brpm: boundedFloat(uds["snapshotRespirationBrpm"], 4, 50, 1),
    snapshot_spo2_pct: boundedFloat(uds["snapshotSpo2Pct"], 50, 100, 1),
    snapshot_stress: boundedInt(uds["snapshotStress"], 0, 100),
  };

  const hasAnyMetric = Object.entries(patch).some(
    ([key, val]) => key !== "calendar_date" && val !== null && val !== undefined,
  );
  return hasAnyMetric ? patch : null;
}

function collectCandidateRecords(root: unknown): Record<string, unknown>[] {
  if (Array.isArray(root)) {
    return root.map(asRecord).filter((r): r is Record<string, unknown> => r !== null);
  }
  const obj = asRecord(root);
  if (!obj) return [];

  const nestedLists = [
    obj["hrvSummaries"],
    obj["sleepData"],
    obj["dailySummaries"],
    obj["allMetrics"],
    obj["dateWeightList"],
  ];
  const collected: Record<string, unknown>[] = [];
  for (const list of nestedLists) {
    if (Array.isArray(list)) {
      for (const item of list) {
        const rec = asRecord(item);
        if (rec) collected.push(rec);
      }
    }
  }

  const weightSummaries = obj["dailyWeightSummaries"];
  if (Array.isArray(weightSummaries)) {
    for (const summaryItem of weightSummaries) {
      const summary = asRecord(summaryItem);
      if (!summary) continue;
      const summaryDate = summary["summaryDate"] ?? summary["calendarDate"];
      const appendWithDate = (rec: Record<string, unknown>) => {
        if (rec["calendarDate"] === undefined && summaryDate !== undefined) {
          collected.push({ ...rec, calendarDate: summaryDate });
        } else {
          collected.push(rec);
        }
      };
      if (Array.isArray(summary["allWeightMetrics"])) {
        for (const metric of summary["allWeightMetrics"]) {
          const rec = asRecord(metric);
          if (rec) appendWithDate(rec);
        }
      }
      const latestWeight = asRecord(summary["latestWeight"]);
      if (latestWeight) {
        appendWithDate(latestWeight);
      }
    }
  }

  return collected.length > 0 ? collected : [obj];
}

/**
 * Decodes Garmin Connect / DI-Connect wellness JSON exports.
 */
export async function parseGarminWellnessJsonBytes(
  bytes: Uint8Array,
  options: BiometricParserOptions = {},
): Promise<BiometricParseResult> {
  const maxBytes = options.maxPayloadBytes ?? DEFAULT_MAX_WELLNESS_BYTES;
  if (bytes.byteLength === 0) {
    return { ok: false, errorCode: "EMPTY_PAYLOAD", message: "Uploaded JSON file is empty." };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `JSON file exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(new TextDecoder("utf-8").decode(bytes));
  } catch {
    return {
      ok: false,
      errorCode: "SCHEMA_VALIDATION_FAILED",
      message: "Invalid JSON syntax in Garmin wellness export.",
    };
  }

  const timezoneIana = options.defaultTimezone ?? "UTC";
  const payloadHash = await computeBytesSha256Hex(bytes);
  const candidates = collectCandidateRecords(parsedJson);

  const sleepByDate = new Map<string, ParsedSleepRecordDto>();
  const dailyByDate = new Map<string, ParsedDailyBiometricDto>();

  for (const record of candidates) {
    const sleep = await extractSleepDtoFromRecord(record, timezoneIana, payloadHash);
    if (sleep) {
      const existingSleep = sleepByDate.get(sleep.calendar_date);
      sleepByDate.set(
        sleep.calendar_date,
        existingSleep ? mergeSleepRecordDtos(existingSleep, sleep) : sleep,
      );

      const sleepHrvStatus = normalizeHrvStatus(
        record["hrvStatus"] ?? asRecord(record["dailySleepDTO"])?.["hrvStatus"],
      );
      if (sleep.avg_overnight_hrv_ms !== null || sleepHrvStatus !== null) {
        const prevDaily =
          dailyByDate.get(sleep.calendar_date) ??
          createEmptyDailyBiometricDto(sleep.calendar_date);
        dailyByDate.set(
          sleep.calendar_date,
          mergeDailyBiometricDtos(prevDaily, {
            calendar_date: sleep.calendar_date,
            hrv_overnight_avg_ms: sleep.avg_overnight_hrv_ms,
            hrv_status: sleepHrvStatus,
          }),
        );
      }
    }

    const dailyPatch = extractDailyBiometricPatchFromRecord(record);
    if (dailyPatch) {
      const prevDaily =
        dailyByDate.get(dailyPatch.calendar_date) ??
        createEmptyDailyBiometricDto(dailyPatch.calendar_date);
      dailyByDate.set(
        dailyPatch.calendar_date,
        mergeDailyBiometricDtos(prevDaily, dailyPatch),
      );
    }
  }

  if (sleepByDate.size === 0 && dailyByDate.size === 0) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "JSON export contains no recognizable Garmin sleep, HRV, or daily health metrics.",
    };
  }

  return {
    ok: true,
    sleepRecords: [...sleepByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    dailyBiometrics: [...dailyByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    warnings: [],
  };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch ?? "";
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeCsvHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Decodes Garmin Connect wellness CSV summaries.
 */
export async function parseGarminWellnessCsvBytes(
  bytes: Uint8Array,
  options: BiometricParserOptions = {},
): Promise<BiometricParseResult> {
  const maxBytes = options.maxPayloadBytes ?? DEFAULT_MAX_WELLNESS_BYTES;
  if (bytes.byteLength === 0) {
    return { ok: false, errorCode: "EMPTY_PAYLOAD", message: "Uploaded CSV file is empty." };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `CSV file exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  const lines = new TextDecoder("utf-8")
    .decode(bytes)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const headerLine = lines[0];
  if (!headerLine || lines.length < 2) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "CSV file must contain a header row and at least one data row.",
    };
  }

  const headers = splitCsvLine(headerLine).map(normalizeCsvHeader);
  const timezoneIana = options.defaultTimezone ?? "UTC";
  const payloadHash = await computeBytesSha256Hex(bytes);

  const sleepByDate = new Map<string, ParsedSleepRecordDto>();
  const dailyByDate = new Map<string, ParsedDailyBiometricDto>();

  for (let rowIdx = 1; rowIdx < lines.length; rowIdx++) {
    const line = lines[rowIdx];
    if (!line) continue;
    const cols = splitCsvLine(line);
    const rowMap: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      if (h) {
        rowMap[h] = cols[c] ?? "";
      }
    }

    const rawDateVal = pickField(rowMap, ["calendar_date", "date"]);
    const rawDate = typeof rawDateVal === "string" ? rawDateVal.trim() : "";
    if (!CalendarDateSchema.safeParse(rawDate).success) {
      continue;
    }

    const dailyPatch: Partial<ParsedDailyBiometricDto> & { calendar_date: string } = {
      calendar_date: rawDate,
      resting_hr_bpm: boundedInt(
        pickField(rowMap, ["resting_heart_rate", "resting_hr_bpm", "rhr"]),
        20,
        220,
      ),
      hrv_overnight_avg_ms: boundedFloat(
        pickField(rowMap, ["hrv", "overnight_hrv", "hrv_ms"]),
        1,
        350,
      ),
      hrv_7d_baseline_ms: boundedFloat(
        pickField(rowMap, ["hrv_7d_baseline", "weekly_hrv"]),
        1,
        350,
      ),
      hrv_status: normalizeHrvStatus(rowMap["hrv_status"]),
      stress_avg: boundedInt(
        pickField(rowMap, ["stress", "average_stress", "stress_avg"]),
        0,
        100,
      ),
      body_battery_wake: boundedInt(
        pickField(rowMap, ["body_battery", "body_battery_wake"]),
        0,
        100,
      ),
      body_battery_high: boundedInt(rowMap["body_battery_high"], 0, 100),
      body_battery_low: boundedInt(rowMap["body_battery_low"], 0, 100),
      steps_count: boundedInt(pickField(rowMap, ["steps", "total_steps"]), 0, 200_000),
      active_kilocalories: boundedInt(rowMap["active_calories"], 0, 30_000),
      body_mass_kg: boundedFloat(pickField(rowMap, ["weight_kg", "weight"]), 20, 300),
      body_fat_pct: boundedFloat(
        pickField(rowMap, ["body_fat_pct", "body_fat_percentage", "body_fat"]),
        1,
        75,
        1,
      ),
      vo2max_running: boundedFloat(pickField(rowMap, ["vo2_max", "vo2max"]), 10, 99, 1),
    };

    const hasDailyMetric = Object.entries(dailyPatch).some(
      ([k, v]) => k !== "calendar_date" && v !== null && v !== undefined,
    );
    if (hasDailyMetric) {
      const prev = dailyByDate.get(rawDate) ?? createEmptyDailyBiometricDto(rawDate);
      dailyByDate.set(rawDate, mergeDailyBiometricDtos(prev, dailyPatch));
    }

    const deepSec = boundedInt(rowMap["deep_sleep_sec"], 0, 86_400) ?? 0;
    const lightSec = boundedInt(rowMap["light_sleep_sec"], 0, 86_400) ?? 0;
    const remSec = boundedInt(rowMap["rem_sleep_sec"], 0, 86_400) ?? 0;
    const awakeSec = boundedInt(rowMap["awake_sec"], 0, 86_400) ?? 0;
    const sleepHours = asNumber(rowMap["sleep_hours"]);
    const explicitTotalSec = boundedInt(
      rowMap["total_sleep_sec"] ?? (sleepHours !== null ? sleepHours * 3600 : null),
      1,
      86_400,
    );
    const totalSleepSec = explicitTotalSec ?? deepSec + lightSec + remSec;

    if (totalSleepSec > 0) {
      const explicitStartIso = parseGarminTimestampToIso(rowMap["sleep_start_at"]);
      const wakeAnchorMs = new Date(`${rawDate}T07:00:00.000Z`).getTime();
      const computedStartIso =
        explicitStartIso ?? new Date(wakeAnchorMs - totalSleepSec * 1000).toISOString();
      const endIso =
        parseGarminTimestampToIso(rowMap["sleep_end_at"]) ??
        new Date(
          new Date(computedStartIso).getTime() + (totalSleepSec + awakeSec) * 1000,
        ).toISOString();

      const score = boundedInt(rowMap["sleep_score"], 0, 100);
      const rowHash = `${payloadHash.slice(0, 52)}${String(rowIdx).padStart(12, "0")}`;

      const sleepRecord = ParsedSleepRecordDtoSchema.parse({
        calendar_date: rawDate,
        sleep_start_at: computedStartIso,
        sleep_end_at: endIso,
        timezone_iana: timezoneIana,
        total_sleep_sec: totalSleepSec,
        deep_sleep_sec: deepSec,
        light_sleep_sec: lightSec,
        rem_sleep_sec: remSec,
        awake_sec: awakeSec,
        nap_total_sec: 0,
        sleep_score: score,
        sleep_quality_qualifier: normalizeSleepQualifier(rowMap["sleep_quality"], score),
        avg_overnight_hr_bpm: null,
        lowest_overnight_hr_bpm: null,
        avg_overnight_hrv_ms: dailyPatch.hrv_overnight_avg_ms ?? null,
        avg_respiration_brpm: null,
        avg_spo2_pct: null,
        restless_moments_count: null,
        hypnogram_stages: [],
        source_payload_hash: rowHash,
      });

      const prevSleep = sleepByDate.get(rawDate);
      sleepByDate.set(
        rawDate,
        prevSleep ? mergeSleepRecordDtos(prevSleep, sleepRecord) : sleepRecord,
      );
    }
  }

  if (sleepByDate.size === 0 && dailyByDate.size === 0) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "CSV file contained no valid biometric or sleep rows.",
    };
  }

  return {
    ok: true,
    sleepRecords: [...sleepByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    dailyBiometrics: [...dailyByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    warnings: [],
  };
}
