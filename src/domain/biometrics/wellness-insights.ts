/**
 * Pure Wellness & Sleep Analytics Engine (Layer 2: Core Biometrics Domain).
 * Derives sleep efficiency, restorative ratios, 7-day sleep debt, circular
 * circadian consistency, baseline bands, stress breakdowns, and load-vs-recovery
 * series deterministically from canonical DTOs.
 */

import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";

export interface StressBreakdown {
  readonly rest_sec: number;
  readonly low_sec: number;
  readonly medium_sec: number;
  readonly high_sec: number;
  readonly total_sec: number;
  readonly rest_pct: number;
  readonly low_pct: number;
  readonly medium_pct: number;
  readonly high_pct: number;
}

export interface DailyWellnessEntry {
  readonly calendar_date: string;
  readonly sleep: ParsedSleepRecordDto | null;
  readonly biometric: ParsedDailyBiometricDto | null;
  readonly sleep_efficiency_pct: number | null;
  readonly restorative_sleep_pct: number | null;
  readonly body_battery_net: number | null;
  readonly overnight_rhr_delta_bpm: number | null;
  readonly stress_breakdown: StressBreakdown | null;
}

export type CircadianStatus = "consistent" | "moderate" | "irregular" | "insufficient";

export interface CircadianConsistency {
  readonly bedtime_sd_min: number | null;
  readonly waketime_sd_min: number | null;
  readonly combined_sd_min: number | null;
  readonly sample_count: number;
  readonly status: CircadianStatus;
}

export interface WellnessKpiSummary {
  readonly windowDays: 7 | 30;
  readonly hrv_avg_ms: number | null;
  readonly hrv_delta_vs_30d_pct: number | null;
  readonly rhr_avg_bpm: number | null;
  readonly rhr_delta_vs_30d_bpm: number | null;
  readonly sleep_avg_sec: number | null;
  readonly sleep_efficiency_avg_pct: number | null;
  readonly restorative_sleep_avg_pct: number | null;
  readonly sleep_debt_7d_sec: number | null;
  readonly sleep_debt_days_count: number;
  readonly circadian: CircadianConsistency;
  readonly respiration_avg_brpm: number | null;
  readonly respiration_delta_brpm: number | null;
  readonly respiration_alert: boolean;
}

export interface MetricBaselineBand {
  readonly low: number;
  readonly high: number;
  readonly mean: number;
  readonly source: "garmin" | "rolling_30d";
}

export interface LoadRecoveryPoint {
  readonly calendar_date: string;
  readonly next_calendar_date: string;
  readonly trimp_load: number;
  readonly next_day_hrv_ms: number | null;
  readonly next_day_rhr_bpm: number | null;
  readonly next_day_bb_wake: number | null;
}

export interface WorkoutLoadInput {
  readonly local_date: string;
  readonly trimp_banister: number | null;
}

const DEFAULT_SLEEP_TARGET_SEC = 27_000; // 7.5 hours

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function meanOfValid(values: readonly (number | null | undefined)[], decimals = 1): number | null {
  const nums = values.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  if (nums.length === 0) return null;
  const avg = nums.reduce((acc, n) => acc + n, 0) / nums.length;
  return roundTo(avg, decimals);
}

function stdDev(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((acc, n) => acc + n, 0) / values.length;
  const variance =
    values.reduce((acc, n) => acc + (n - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function computeSleepEfficiencyPct(sleep: ParsedSleepRecordDto): number | null {
  const inBed = sleep.total_sleep_sec + sleep.awake_sec;
  if (inBed <= 0) return null;
  return roundTo((sleep.total_sleep_sec / inBed) * 100, 1);
}

export function computeRestorativeSleepPct(sleep: ParsedSleepRecordDto): number | null {
  if (sleep.total_sleep_sec <= 0) return null;
  const restorative = sleep.deep_sleep_sec + sleep.rem_sleep_sec;
  return roundTo((restorative / sleep.total_sleep_sec) * 100, 1);
}

export function computeStressBreakdown(bio: ParsedDailyBiometricDto): StressBreakdown | null {
  const rest = bio.stress_rest_sec ?? 0;
  const low = bio.stress_low_sec ?? 0;
  const medium = bio.stress_medium_sec ?? 0;
  const high = bio.stress_high_sec ?? 0;
  const total = rest + low + medium + high;
  if (total <= 0) return null;

  return {
    rest_sec: rest,
    low_sec: low,
    medium_sec: medium,
    high_sec: high,
    total_sec: total,
    rest_pct: roundTo((rest / total) * 100, 1),
    low_pct: roundTo((low / total) * 100, 1),
    medium_pct: roundTo((medium / total) * 100, 1),
    high_pct: roundTo((high / total) * 100, 1),
  };
}

/**
 * Merges `sleepRecords` and `dailyBiometrics` by `calendar_date` (descending: newest first)
 * and computes per-day derived wellness metrics.
 */
export function buildDailyWellnessEntries(
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): DailyWellnessEntry[] {
  const sleepMap = new Map(sleepRecords.map((s) => [s.calendar_date, s]));
  const bioMap = new Map(dailyBiometrics.map((b) => [b.calendar_date, b]));
  const allDates = Array.from(new Set([...sleepMap.keys(), ...bioMap.keys()])).sort((a, b) =>
    b.localeCompare(a),
  );

  return allDates.map((date) => {
    const sleep = sleepMap.get(date) ?? null;
    const biometric = bioMap.get(date) ?? null;

    const sleep_efficiency_pct = sleep ? computeSleepEfficiencyPct(sleep) : null;
    const restorative_sleep_pct = sleep ? computeRestorativeSleepPct(sleep) : null;
    const body_battery_net =
      biometric &&
      biometric.body_battery_charged !== null &&
      biometric.body_battery_drained !== null
        ? biometric.body_battery_charged - biometric.body_battery_drained
        : null;
    const overnight_rhr_delta_bpm =
      sleep?.lowest_overnight_hr_bpm !== null &&
      sleep?.lowest_overnight_hr_bpm !== undefined &&
      biometric?.resting_hr_bpm !== null &&
      biometric?.resting_hr_bpm !== undefined
        ? sleep.lowest_overnight_hr_bpm - biometric.resting_hr_bpm
        : null;
    const stress_breakdown = biometric ? computeStressBreakdown(biometric) : null;

    return {
      calendar_date: date,
      sleep,
      biometric,
      sleep_efficiency_pct,
      restorative_sleep_pct,
      body_battery_net,
      overnight_rhr_delta_bpm,
      stress_breakdown,
    };
  });
}

function extractLocalMinutesOfDay(isoUtc: string, timezoneIana: string): number | null {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return null;

  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezoneIana.trim() || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(dt);
    const hourPart = parts.find((p) => p.type === "hour")?.value;
    const minutePart = parts.find((p) => p.type === "minute")?.value;
    const h = Number(hourPart);
    const m = Number(minutePart);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      return (h % 24) * 60 + m;
    }
  } catch {
    // Fallback to UTC if timezone string is invalid
  }

  return dt.getUTCHours() * 60 + dt.getUTCMinutes();
}

function circularStdDevMinutes(minutesList: readonly number[]): number | null {
  if (minutesList.length < 3) return null;
  const twoPi = 2 * Math.PI;
  let sumCos = 0;
  let sumSin = 0;

  for (const min of minutesList) {
    const angle = (twoPi * min) / 1440;
    sumCos += Math.cos(angle);
    sumSin += Math.sin(angle);
  }

  const meanCos = sumCos / minutesList.length;
  const meanSin = sumSin / minutesList.length;
  const r = Math.min(1, Math.hypot(meanCos, meanSin));
  if (r >= 0.9999999) return 0;

  const sdRad = Math.sqrt(-2 * Math.log(Math.max(r, 1e-9)));
  return roundTo((sdRad * 1440) / twoPi, 0);
}

/**
 * Computes circular standard deviation (wrapping cleanly across midnight)
 * for bedtime and wake-time over the most recent `limitDays` sleep records.
 */
export function computeCircadianConsistency(
  sleepRecords: readonly ParsedSleepRecordDto[],
  limitDays = 14,
): CircadianConsistency {
  const recent = [...sleepRecords]
    .filter((s) => s.total_sleep_sec > 0)
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date))
    .slice(0, limitDays);

  const bedMinutes: number[] = [];
  const wakeMinutes: number[] = [];

  for (const s of recent) {
    const bed = extractLocalMinutesOfDay(s.sleep_start_at, s.timezone_iana);
    const wake = extractLocalMinutesOfDay(s.sleep_end_at, s.timezone_iana);
    if (bed !== null) bedMinutes.push(bed);
    if (wake !== null) wakeMinutes.push(wake);
  }

  const bedtime_sd_min = circularStdDevMinutes(bedMinutes);
  const waketime_sd_min = circularStdDevMinutes(wakeMinutes);

  const validSds = [bedtime_sd_min, waketime_sd_min].filter(
    (v): v is number => v !== null,
  );
  const combined_sd_min =
    validSds.length > 0
      ? roundTo(validSds.reduce((a, b) => a + b, 0) / validSds.length, 0)
      : null;

  let status: CircadianStatus = "insufficient";
  if (combined_sd_min !== null) {
    if (combined_sd_min < 30) status = "consistent";
    else if (combined_sd_min <= 60) status = "moderate";
    else status = "irregular";
  }

  return {
    bedtime_sd_min,
    waketime_sd_min,
    combined_sd_min,
    sample_count: recent.length,
    status,
  };
}

/**
 * Computes KPI summary for `windowDays` (`7 | 30`) compared against the 30-day baseline,
 * plus 7-day cumulative sleep debt, circadian consistency, and respiration alerts.
 */
export function summarizeWellnessKpis(
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  windowDays: 7 | 30,
  targetSleepSec = DEFAULT_SLEEP_TARGET_SEC,
): WellnessKpiSummary {
  const entries = buildDailyWellnessEntries(sleepRecords, dailyBiometrics);
  const windowEntries = entries.slice(0, windowDays);
  const baselineEntries = entries.slice(0, 30);

  const extractHrv = (list: readonly DailyWellnessEntry[]) =>
    list.map((e) => e.biometric?.hrv_overnight_avg_ms ?? e.sleep?.avg_overnight_hrv_ms ?? null);
  const extractRhr = (list: readonly DailyWellnessEntry[]) =>
    list.map((e) => e.biometric?.resting_hr_bpm ?? null);

  const hrv_avg_ms = meanOfValid(extractHrv(windowEntries), 1);
  const hrv_30d_ms = meanOfValid(extractHrv(baselineEntries), 1);
  const hrv_delta_vs_30d_pct =
    hrv_avg_ms !== null && hrv_30d_ms !== null && hrv_30d_ms > 0
      ? roundTo(((hrv_avg_ms - hrv_30d_ms) / hrv_30d_ms) * 100, 1)
      : null;

  const rhr_avg_bpm = meanOfValid(extractRhr(windowEntries), 1);
  const rhr_30d_bpm = meanOfValid(extractRhr(baselineEntries), 1);
  const rhr_delta_vs_30d_bpm =
    rhr_avg_bpm !== null && rhr_30d_bpm !== null
      ? roundTo(rhr_avg_bpm - rhr_30d_bpm, 1)
      : null;

  const sleepWindow = windowEntries.filter((e) => e.sleep !== null);
  const sleepWithStages = sleepWindow.filter(
    (e) =>
      e.sleep !== null &&
      (e.sleep.deep_sleep_sec > 0 ||
        e.sleep.rem_sleep_sec > 0 ||
        e.sleep.awake_sec > 0),
  );
  const sleep_avg_sec = meanOfValid(
    sleepWindow.map((e) => e.sleep?.total_sleep_sec),
    0,
  );
  const sleep_efficiency_avg_pct = meanOfValid(
    sleepWithStages.map((e) => e.sleep_efficiency_pct),
    1,
  );
  const restorative_sleep_avg_pct = meanOfValid(
    sleepWithStages.map((e) => e.restorative_sleep_pct),
    1,
  );

  const recent7Sleep = [...sleepRecords]
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date))
    .slice(0, 7);
  const sleep_debt_7d_sec =
    recent7Sleep.length > 0
      ? recent7Sleep.reduce((acc, s) => acc + (targetSleepSec - s.total_sleep_sec), 0)
      : null;

  const circadian = computeCircadianConsistency(sleepRecords, 14);

  const recent3Resp = meanOfValid(
    entries.slice(0, 3).map((e) => e.sleep?.avg_respiration_brpm),
    1,
  );
  const baseline30Resp = meanOfValid(
    baselineEntries.map((e) => e.sleep?.avg_respiration_brpm),
    1,
  );
  const respiration_avg_brpm = meanOfValid(
    windowEntries.map((e) => e.sleep?.avg_respiration_brpm),
    1,
  );
  const respiration_delta_brpm =
    recent3Resp !== null && baseline30Resp !== null
      ? roundTo(recent3Resp - baseline30Resp, 1)
      : null;
  const respiration_alert =
    respiration_delta_brpm !== null && respiration_delta_brpm >= 1.5;

  return {
    windowDays,
    hrv_avg_ms,
    hrv_delta_vs_30d_pct,
    rhr_avg_bpm,
    rhr_delta_vs_30d_bpm,
    sleep_avg_sec,
    sleep_efficiency_avg_pct,
    restorative_sleep_avg_pct,
    sleep_debt_7d_sec,
    sleep_debt_days_count: recent7Sleep.length,
    circadian,
    respiration_avg_brpm,
    respiration_delta_brpm,
    respiration_alert,
  };
}

/**
 * Computes the personal HRV baseline band (prefers Garmin's `hrv_baseline_low/high_ms`
 * on the most recent biometric record; falls back to 30-day rolling mean ± 1 SD).
 */
export function computeHrvBaselineBand(
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): MetricBaselineBand | null {
  const sortedBio = [...dailyBiometrics].sort((a, b) =>
    b.calendar_date.localeCompare(a.calendar_date),
  );
  const latestWithBand = sortedBio.find(
    (b) =>
      b.hrv_baseline_low_ms !== null &&
      b.hrv_baseline_high_ms !== null &&
      b.hrv_baseline_high_ms > b.hrv_baseline_low_ms,
  );

  if (
    latestWithBand &&
    latestWithBand.hrv_baseline_low_ms !== null &&
    latestWithBand.hrv_baseline_high_ms !== null
  ) {
    const low = roundTo(latestWithBand.hrv_baseline_low_ms, 1);
    const high = roundTo(latestWithBand.hrv_baseline_high_ms, 1);
    return {
      low,
      high,
      mean: roundTo((low + high) / 2, 1),
      source: "garmin",
    };
  }

  const entries = buildDailyWellnessEntries(sleepRecords, dailyBiometrics).slice(0, 30);
  const vals = entries
    .map((e) => e.biometric?.hrv_overnight_avg_ms ?? e.sleep?.avg_overnight_hrv_ms ?? null)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  if (vals.length < 5) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = stdDev(vals);
  if (sd === null) return null;

  return {
    low: roundTo(Math.max(1, mean - sd), 1),
    high: roundTo(mean + sd, 1),
    mean: roundTo(mean, 1),
    source: "rolling_30d",
  };
}

/**
 * Computes the 30-day rolling mean ± 1 SD baseline band for Resting Heart Rate.
 */
export function computeRhrBaselineBand(
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
): MetricBaselineBand | null {
  const vals = [...dailyBiometrics]
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date))
    .slice(0, 30)
    .map((b) => b.resting_hr_bpm)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  if (vals.length < 5) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = stdDev(vals);
  if (sd === null) return null;

  return {
    low: roundTo(Math.max(20, mean - sd), 1),
    high: roundTo(mean + sd, 1),
    mean: roundTo(mean, 1),
    source: "rolling_30d",
  };
}

function addDaysToIsoDate(calendarDate: string, days: number): string {
  const parts = calendarDate.split("-").map(Number);
  const year = parts[0] ?? 1970;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  const dt = new Date(Date.UTC(year, month, day + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Pairs each day `d` total workout TRIMP load with day `d + 1` morning recovery markers
 * (HRV, RHR, Body Battery Wake) over the most recent `limitDays` (`7 | 30`).
 */
export function buildLoadRecoverySeries(
  workouts: readonly WorkoutLoadInput[],
  sleepRecords: readonly ParsedSleepRecordDto[],
  dailyBiometrics: readonly ParsedDailyBiometricDto[],
  limitDays: 7 | 30,
): LoadRecoveryPoint[] {
  const trimpByDate = new Map<string, number>();
  for (const w of workouts) {
    if (w.trimp_banister !== null && Number.isFinite(w.trimp_banister)) {
      trimpByDate.set(
        w.local_date,
        (trimpByDate.get(w.local_date) ?? 0) + w.trimp_banister,
      );
    }
  }

  const sleepMap = new Map(sleepRecords.map((s) => [s.calendar_date, s]));
  const bioMap = new Map(dailyBiometrics.map((b) => [b.calendar_date, b]));

  const allDates = Array.from(
    new Set([...trimpByDate.keys(), ...sleepMap.keys(), ...bioMap.keys()]),
  )
    .sort((a, b) => b.localeCompare(a))
    .slice(0, limitDays)
    .reverse();

  return allDates.map((date) => {
    const nextDate = addDaysToIsoDate(date, 1);
    const nextBio = bioMap.get(nextDate);
    const nextSleep = sleepMap.get(nextDate);
    return {
      calendar_date: date,
      next_calendar_date: nextDate,
      trimp_load: roundTo(trimpByDate.get(date) ?? 0, 1),
      next_day_hrv_ms:
        nextBio?.hrv_overnight_avg_ms ?? nextSleep?.avg_overnight_hrv_ms ?? null,
      next_day_rhr_bpm: nextBio?.resting_hr_bpm ?? null,
      next_day_bb_wake: nextBio?.body_battery_wake ?? null,
    };
  });
}
