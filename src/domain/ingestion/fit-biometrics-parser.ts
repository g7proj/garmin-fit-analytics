/**
 * Stateless Garmin `.fit` wellness, sleep, HRV, and daily monitoring decoder.
 * Attributes overnight sleep & HRV to the athlete's local wake-up `calendar_date`.
 */

import { Decoder, type SleepLevelMesg, Stream } from "@garmin/fitsdk";
import {
  createEmptyDailyBiometricDto,
  type HypnogramStageDto,
  mergeDailyBiometricDtos,
  normalizeHrvStatus,
  normalizeSleepQualifier,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
  ParsedSleepRecordDtoSchema,
} from "@/domain/biometrics/biometric-dto";
import { inspectFitHeader } from "@/domain/ingestion/fit-header";
import {
  computeBytesSha256Hex,
  type IngestionErrorCode,
  type IngestionWarningCode,
  resolveLocalCalendarDate,
} from "@/domain/ingestion/workout-dto";

export interface BiometricParserOptions {
  readonly defaultTimezone?: string;
  readonly maxPayloadBytes?: number;
  readonly maxArchiveBytes?: number;
}

export type BiometricParseResult =
  | {
      readonly ok: true;
      readonly sleepRecords: readonly ParsedSleepRecordDto[];
      readonly dailyBiometrics: readonly ParsedDailyBiometricDto[];
      readonly warnings: readonly IngestionWarningCode[];
    }
  | {
      readonly ok: false;
      readonly errorCode: IngestionErrorCode;
      readonly message: string;
    };

const DEFAULT_MAX_WELLNESS_BYTES = 26_214_400;

function toValidDate(val: unknown): Date | null {
  return val instanceof Date && !Number.isNaN(val.getTime()) ? val : null;
}

function fitInt(val: unknown, min: number, max: number): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  const r = Math.round(val);
  return r >= min && r <= max ? r : null;
}

function fitFloat(val: unknown, min: number, max: number, decimals = 2): number | null {
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
    return null;
  }
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function maxNullableInt(prev: number | null, candidate: number | null): number | null {
  if (candidate === null) return prev;
  return prev === null ? candidate : Math.max(prev, candidate);
}

function mapFitSleepStage(
  raw: string | number | undefined,
): "deep" | "light" | "rem" | "awake" | null {
  if (raw === "deep" || raw === 3) return "deep";
  if (raw === "light" || raw === 2) return "light";
  if (raw === "rem" || raw === 4) return "rem";
  if (raw === "awake" || raw === 1) return "awake";
  return null;
}

function extractSleepFromLevelMessages(
  sleepLevels: readonly SleepLevelMesg[],
  overallScore: number | null,
  awakeningsCount: number | null,
  napDurationSec: number,
  timezoneIana: string,
  sourceHash: string,
): ParsedSleepRecordDto | null {
  const datedEvents: { tsMs: number; stage: "deep" | "light" | "rem" | "awake" }[] = [];

  for (const msg of sleepLevels) {
    const dt = toValidDate(msg.timestamp);
    const stage = mapFitSleepStage(msg.sleepLevel);
    if (dt && stage) {
      datedEvents.push({ tsMs: dt.getTime(), stage });
    }
  }

  datedEvents.sort((a, b) => a.tsMs - b.tsMs);
  const firstEvent = datedEvents[0];
  const lastEvent = datedEvents[datedEvents.length - 1];
  if (!firstEvent || !lastEvent || lastEvent.tsMs <= firstEvent.tsMs) {
    return null;
  }

  const stageTotals = { deep: 0, light: 0, rem: 0, awake: 0 };
  const hypnogram: HypnogramStageDto[] = [];

  for (let i = 0; i < datedEvents.length; i++) {
    const current = datedEvents[i];
    if (!current) continue;

    hypnogram.push({
      start_offset_sec: Math.max(0, Math.round((current.tsMs - firstEvent.tsMs) / 1000)),
      stage: current.stage,
    });

    const next = datedEvents[i + 1];
    if (next) {
      const deltaSec = Math.max(
        0,
        Math.min(14_400, Math.round((next.tsMs - current.tsMs) / 1000)),
      );
      stageTotals[current.stage] += deltaSec;
    }
  }

  const totalSleepSec = stageTotals.deep + stageTotals.light + stageTotals.rem;
  if (totalSleepSec <= 0 || totalSleepSec > 86_400) {
    return null;
  }

  const sleepStartIso = new Date(firstEvent.tsMs).toISOString();
  const sleepEndIso = new Date(lastEvent.tsMs).toISOString();
  const { localDate: wakeCalendarDate, resolvedTimezone } = resolveLocalCalendarDate(
    sleepEndIso,
    timezoneIana,
  );

  return ParsedSleepRecordDtoSchema.parse({
    calendar_date: wakeCalendarDate,
    sleep_start_at: sleepStartIso,
    sleep_end_at: sleepEndIso,
    timezone_iana: resolvedTimezone,
    total_sleep_sec: totalSleepSec,
    deep_sleep_sec: stageTotals.deep,
    light_sleep_sec: stageTotals.light,
    rem_sleep_sec: stageTotals.rem,
    awake_sec: stageTotals.awake,
    nap_total_sec: Math.max(0, Math.round(napDurationSec)),
    sleep_score: overallScore,
    sleep_quality_qualifier: normalizeSleepQualifier(null, overallScore),
    avg_overnight_hr_bpm: null,
    lowest_overnight_hr_bpm: null,
    avg_overnight_hrv_ms: null,
    avg_respiration_brpm: null,
    avg_spo2_pct: null,
    restless_moments_count: awakeningsCount,
    hypnogram_stages: hypnogram,
    source_payload_hash: sourceHash,
  });
}

/**
 * Decodes Garmin `.fit` monitoring, sleep, HRV, and weight-scale binary files.
 */
export async function parseFitBiometricsBytes(
  bytes: Uint8Array,
  options: BiometricParserOptions = {},
): Promise<BiometricParseResult> {
  const maxBytes = options.maxPayloadBytes ?? DEFAULT_MAX_WELLNESS_BYTES;
  if (bytes.byteLength === 0) {
    return { ok: false, errorCode: "EMPTY_PAYLOAD", message: "Uploaded FIT file is empty." };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `FIT file exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  const headerCheck = inspectFitHeader(bytes);
  if (
    !headerCheck.isValid ||
    headerCheck.headerSize === null ||
    headerCheck.dataSizeBytes === null
  ) {
    return {
      ok: false,
      errorCode: "INVALID_FIT_HEADER",
      message: `Invalid FIT binary header (${headerCheck.errorCode ?? "UNKNOWN"}).`,
    };
  }

  const stream = Stream.fromByteArray(bytes);
  const decoder = new Decoder(stream);
  const integrityOk = decoder.checkIntegrity();
  const expectedSize = headerCheck.headerSize + headerCheck.dataSizeBytes + 2;
  const isTruncated = headerCheck.dataSizeBytes === 0 || bytes.byteLength < expectedSize;

  if (!integrityOk && !isTruncated) {
    return {
      ok: false,
      errorCode: "CORRUPT_FIT_PAYLOAD",
      message: "FIT wellness file failed CRC-16 integrity verification.",
    };
  }

  const warnings: IngestionWarningCode[] = [];
  if (!integrityOk && isTruncated) {
    warnings.push("TRUNCATED_FIT_RECOVERED");
  }

  stream.reset();
  const { messages } = decoder.read({
    applyScaleAndOffset: true,
    expandSubFields: true,
    expandComponents: true,
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
  });

  const timezoneIana = options.defaultTimezone ?? "UTC";
  const sourceHash = await computeBytesSha256Hex(bytes);

  const dailyByDate = new Map<string, ParsedDailyBiometricDto>();
  const ensureDaily = (date: string): ParsedDailyBiometricDto => {
    const existing = dailyByDate.get(date);
    if (existing) return existing;
    const fresh = createEmptyDailyBiometricDto(date);
    dailyByDate.set(date, fresh);
    return fresh;
  };

  for (const hrMsg of messages.monitoringHrDataMesgs ?? []) {
    const dt = toValidDate(hrMsg.timestamp);
    if (!dt) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    dailyByDate.set(
      localDate,
      mergeDailyBiometricDtos(ensureDaily(localDate), {
        calendar_date: localDate,
        resting_hr_bpm: fitInt(hrMsg.currentDayRestingHeartRate, 20, 220),
        seven_day_avg_rhr_bpm: fitFloat(hrMsg.restingHeartRate, 20, 220),
      }),
    );
  }

  for (const mon of messages.monitoringMesgs ?? []) {
    const dt = toValidDate(mon.timestamp);
    if (!dt) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    const prev = ensureDaily(localDate);
    dailyByDate.set(
      localDate,
      mergeDailyBiometricDtos(prev, {
        calendar_date: localDate,
        steps_count: maxNullableInt(prev.steps_count, fitInt(mon.steps, 0, 200_000)),
        active_kilocalories: maxNullableInt(
          prev.active_kilocalories,
          fitInt(mon.activeCalories, 0, 30_000),
        ),
        total_kilocalories: maxNullableInt(
          prev.total_kilocalories,
          fitInt(mon.calories, 0, 40_000),
        ),
        moderate_intensity_min: maxNullableInt(
          prev.moderate_intensity_min,
          fitInt(mon.moderateActivityMinutes, 0, 1440),
        ),
        vigorous_intensity_min: maxNullableInt(
          prev.vigorous_intensity_min,
          fitInt(mon.vigorousActivityMinutes, 0, 1440),
        ),
      }),
    );
  }

  for (const hrv of messages.hrvStatusSummaryMesgs ?? []) {
    const dt = toValidDate(hrv.timestamp);
    if (!dt) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    dailyByDate.set(
      localDate,
      mergeDailyBiometricDtos(ensureDaily(localDate), {
        calendar_date: localDate,
        hrv_overnight_avg_ms: fitFloat(hrv.lastNightAverage, 1, 350),
        hrv_5min_high_ms: fitFloat(hrv.lastNight5MinHigh, 1, 400),
        hrv_7d_baseline_ms: fitFloat(hrv.weeklyAverage, 1, 350),
        hrv_baseline_low_ms: fitFloat(hrv.baselineBalancedLower, 0, 400),
        hrv_baseline_high_ms: fitFloat(hrv.baselineBalancedUpper, 0, 400),
        hrv_status: normalizeHrvStatus(hrv.status),
      }),
    );
  }

  const stressByDate = new Map<string, number[]>();
  for (const st of messages.stressLevelMesgs ?? []) {
    const dt = toValidDate(st.stressLevelTime);
    const val = fitInt(st.stressLevelValue, 0, 100);
    if (!dt || val === null) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    const bucket = stressByDate.get(localDate) ?? [];
    bucket.push(val);
    stressByDate.set(localDate, bucket);
  }
  for (const [date, values] of stressByDate.entries()) {
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    const max = Math.round(Math.max(...values));
    dailyByDate.set(
      date,
      mergeDailyBiometricDtos(ensureDaily(date), {
        calendar_date: date,
        stress_avg: avg,
        stress_max: max,
      }),
    );
  }

  for (const ws of messages.weightScaleMesgs ?? []) {
    const dt = toValidDate(ws.timestamp);
    if (!dt) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    dailyByDate.set(
      localDate,
      mergeDailyBiometricDtos(ensureDaily(localDate), {
        calendar_date: localDate,
        body_mass_kg: fitFloat(ws.weight, 20, 300),
        body_fat_pct: fitFloat(ws.percentFat, 1, 75, 1),
      }),
    );
  }

  for (const mm of messages.maxMetDataMesgs ?? []) {
    const dt = toValidDate(mm.updateTime);
    const vo2 = fitFloat(mm.vo2Max, 10, 99, 1);
    if (!dt || vo2 === null) continue;
    const { localDate } = resolveLocalCalendarDate(dt.toISOString(), timezoneIana);
    dailyByDate.set(
      localDate,
      mergeDailyBiometricDtos(ensureDaily(localDate), {
        calendar_date: localDate,
        vo2max_running: vo2,
      }),
    );
  }

  let napTotalSec = 0;
  for (const nap of messages.napEventMesgs ?? []) {
    if (nap.isDeleted === 1) continue;
    const startDt = toValidDate(nap.startTime);
    const endDt = toValidDate(nap.endTime);
    if (startDt && endDt && endDt.getTime() > startDt.getTime()) {
      napTotalSec += Math.round((endDt.getTime() - startDt.getTime()) / 1000);
    }
  }

  const assessment = messages.sleepAssessmentMesgs?.[0];
  const overallSleepScore = fitInt(assessment?.overallSleepScore, 0, 100);
  const awakeningsCount = fitInt(assessment?.awakeningsCount, 0, 254);

  const sleepByDate = new Map<string, ParsedSleepRecordDto>();
  const parsedSleep = extractSleepFromLevelMessages(
    messages.sleepLevelMesgs ?? [],
    overallSleepScore,
    awakeningsCount,
    napTotalSec,
    timezoneIana,
    sourceHash,
  );

  if (parsedSleep) {
    const matchedDaily = dailyByDate.get(parsedSleep.calendar_date);
    const enrichedSleep: ParsedSleepRecordDto =
      matchedDaily?.hrv_overnight_avg_ms !== null &&
      matchedDaily?.hrv_overnight_avg_ms !== undefined
        ? { ...parsedSleep, avg_overnight_hrv_ms: matchedDaily.hrv_overnight_avg_ms }
        : parsedSleep;
    sleepByDate.set(enrichedSleep.calendar_date, enrichedSleep);
  }

  if (sleepByDate.size === 0 && dailyByDate.size === 0) {
    return {
      ok: false,
      errorCode: isTruncated ? "CORRUPT_FIT_PAYLOAD" : "NO_WORKOUT_DATA_FOUND",
      message: "FIT file contains no decodable sleep, HRV, or daily biometric records.",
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
    warnings,
  };
}
