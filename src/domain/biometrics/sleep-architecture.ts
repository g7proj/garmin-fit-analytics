/**
 * Polysomnography-Style (PSG) Sleep Architecture & Chronobiology Engine
 * (Layer 2: Core Biometrics Domain).
 *
 * Derives hypnogram segments, ~90m sleep cycles, REM latency, WASO,
 * fragmentation index, Deep bout continuity, 1st/2nd half architecture,
 * and circular weekday-vs-weekend Social Jetlag from `ParsedSleepRecordDto`.
 */

import type { ParsedSleepRecordDto } from "@/domain/biometrics/biometric-dto";
import { computeSleepEfficiencyPct } from "@/domain/biometrics/wellness-insights";

export type SleepStage = "deep" | "light" | "rem" | "awake";

export interface HypnogramSegment {
  readonly stage: SleepStage;
  readonly start_offset_sec: number;
  readonly end_offset_sec: number;
  readonly duration_sec: number;
}

export interface SleepNightArchitecture {
  readonly calendar_date: string;
  readonly sleep_start_at: string;
  readonly sleep_end_at: string;
  readonly timezone_iana: string;
  readonly total_sleep_sec: number;
  readonly sleep_score: number | null;
  readonly sleep_efficiency_pct: number | null;
  readonly segments: readonly HypnogramSegment[];
  readonly total_window_sec: number;
  readonly completed_cycles_count: number | null;
  readonly avg_cycle_min: number | null;
  readonly rem_latency_min: number | null;
  readonly waso_min: number | null;
  readonly awakenings_count: number | null;
  readonly awakening_index_per_h: number | null;
  readonly transitions_per_h: number | null;
  readonly avg_deep_bout_min: number | null;
  readonly longest_deep_bout_min: number | null;
  readonly first_half_deep_pct: number | null;
  readonly second_half_rem_pct: number | null;
}

export type SocialJetlagStatus = "aligned" | "moderate" | "high" | "insufficient";

export interface SleepChronobiologySummary {
  readonly avg_midpoint_hhmm: string | null;
  readonly weekday_midpoint_hhmm: string | null;
  readonly weekend_midpoint_hhmm: string | null;
  readonly social_jetlag_min: number | null;
  readonly social_jetlag_status: SocialJetlagStatus;
  readonly avg_deep_min: number | null;
  readonly avg_rem_min: number | null;
  readonly avg_light_min: number | null;
  readonly avg_waso_min: number | null;
  readonly sleep_debt_7d_sec: number | null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function meanOf(values: readonly number[], decimals = 1): number | null {
  if (values.length === 0) return null;
  return roundTo(values.reduce((a, b) => a + b, 0) / values.length, decimals);
}

/**
 * Analyzes a single night's `hypnogram_stages` and sleep totals into
 * polysomnography-style architecture metrics.
 */
export function analyzeSleepArchitecture(
  sleep: ParsedSleepRecordDto,
): SleepNightArchitecture {
  const startMs = new Date(sleep.sleep_start_at).getTime();
  const endMs = new Date(sleep.sleep_end_at).getTime();
  const spanFromTimestamps =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.round((endMs - startMs) / 1000)
      : 0;
  const baseWindowSec = Math.max(
    sleep.total_sleep_sec + sleep.awake_sec,
    spanFromTimestamps,
  );

  const sortedStages = [...sleep.hypnogram_stages].sort(
    (a, b) => a.start_offset_sec - b.start_offset_sec,
  );

  const lastStageStart = sortedStages[sortedStages.length - 1]?.start_offset_sec ?? 0;
  const totalWindowSec = Math.max(
    baseWindowSec,
    lastStageStart > 0 ? lastStageStart + 300 : 0,
  );

  const segments: HypnogramSegment[] = [];
  for (let i = 0; i < sortedStages.length; i++) {
    const cur = sortedStages[i];
    if (!cur) continue;
    const nextStart =
      i < sortedStages.length - 1
        ? (sortedStages[i + 1]?.start_offset_sec ?? totalWindowSec)
        : totalWindowSec;
    const dur = Math.max(0, nextStart - cur.start_offset_sec);
    if (dur <= 0) continue;
    segments.push({
      stage: cur.stage,
      start_offset_sec: cur.start_offset_sec,
      end_offset_sec: nextStart,
      duration_sec: dur,
    });
  }

  const sleepEfficiencyPct = computeSleepEfficiencyPct(sleep);

  if (segments.length === 0) {
    return {
      calendar_date: sleep.calendar_date,
      sleep_start_at: sleep.sleep_start_at,
      sleep_end_at: sleep.sleep_end_at,
      timezone_iana: sleep.timezone_iana,
      total_sleep_sec: sleep.total_sleep_sec,
      sleep_score: sleep.sleep_score,
      sleep_efficiency_pct: sleepEfficiencyPct,
      segments: [],
      total_window_sec: totalWindowSec,
      completed_cycles_count: null,
      avg_cycle_min: null,
      rem_latency_min: null,
      waso_min: sleep.awake_sec > 0 ? Math.round(sleep.awake_sec / 60) : null,
      awakenings_count: null,
      awakening_index_per_h: null,
      transitions_per_h: null,
      avg_deep_bout_min: null,
      longest_deep_bout_min: null,
      first_half_deep_pct: null,
      second_half_rem_pct: null,
    };
  }

  const onsetIdx = segments.findIndex((s) => s.stage !== "awake");
  let lastSleepIdx = -1;
  for (let i = segments.length - 1; i >= 0; i--) {
    if (segments[i]?.stage !== "awake") {
      lastSleepIdx = i;
      break;
    }
  }

  if (onsetIdx === -1 || lastSleepIdx === -1) {
    return {
      calendar_date: sleep.calendar_date,
      sleep_start_at: sleep.sleep_start_at,
      sleep_end_at: sleep.sleep_end_at,
      timezone_iana: sleep.timezone_iana,
      total_sleep_sec: sleep.total_sleep_sec,
      sleep_score: sleep.sleep_score,
      sleep_efficiency_pct: sleepEfficiencyPct,
      segments,
      total_window_sec: totalWindowSec,
      completed_cycles_count: 0,
      avg_cycle_min: null,
      rem_latency_min: null,
      waso_min: Math.round(sleep.awake_sec / 60),
      awakenings_count: 0,
      awakening_index_per_h: 0,
      transitions_per_h: 0,
      avg_deep_bout_min: null,
      longest_deep_bout_min: null,
      first_half_deep_pct: null,
      second_half_rem_pct: null,
    };
  }

  const onsetSec = segments[onsetIdx]?.start_offset_sec ?? 0;
  const finalSleepEndSec = segments[lastSleepIdx]?.end_offset_sec ?? totalWindowSec;

  // REM latency
  const firstRem = segments.find((s, idx) => idx >= onsetIdx && s.stage === "rem");
  const rem_latency_min = firstRem
    ? Math.round((firstRem.start_offset_sec - onsetSec) / 60)
    : null;

  // Sleep cycles (~90 min NREM -> REM episodes separated by >= 45 min)
  let completedCycles = 0;
  let seenNremSinceLastCycle = false;
  let lastCycleEndSec = onsetSec;

  for (let i = onsetIdx; i <= lastSleepIdx; i++) {
    const seg = segments[i];
    if (!seg) continue;
    if (seg.stage === "deep" || seg.stage === "light") {
      seenNremSinceLastCycle = true;
    } else if (seg.stage === "rem" && seenNremSinceLastCycle) {
      if (completedCycles === 0 || seg.start_offset_sec - lastCycleEndSec >= 2700) {
        completedCycles += 1;
        lastCycleEndSec = seg.end_offset_sec;
        seenNremSinceLastCycle = false;
      } else {
        lastCycleEndSec = seg.end_offset_sec;
      }
    }
  }

  const avg_cycle_min =
    completedCycles > 0
      ? Math.round((lastCycleEndSec - onsetSec) / 60 / completedCycles)
      : null;

  // WASO & awakenings inside [onsetIdx .. lastSleepIdx]
  let wasoSec = 0;
  let awakeningsCount = 0;
  for (let i = onsetIdx; i <= lastSleepIdx; i++) {
    const seg = segments[i];
    if (seg?.stage === "awake") {
      wasoSec += seg.duration_sec;
      awakeningsCount += 1;
    }
  }
  const sleepHours = Math.max(0.25, sleep.total_sleep_sec / 3600);
  const awakening_index_per_h = roundTo(awakeningsCount / sleepHours, 1);

  // Stage transitions per hour
  let transitions = 0;
  for (let i = 1; i < segments.length; i++) {
    if (segments[i]?.stage !== segments[i - 1]?.stage) {
      transitions += 1;
    }
  }
  const transitions_per_h = roundTo(transitions / sleepHours, 1);

  // Deep sleep bout continuity (merge adjacent deep segments if any)
  const deepBoutsMin: number[] = [];
  let currentDeepSec = 0;
  for (const seg of segments) {
    if (seg.stage === "deep") {
      currentDeepSec += seg.duration_sec;
    } else if (currentDeepSec > 0) {
      deepBoutsMin.push(currentDeepSec / 60);
      currentDeepSec = 0;
    }
  }
  if (currentDeepSec > 0) {
    deepBoutsMin.push(currentDeepSec / 60);
  }
  const avg_deep_bout_min = meanOf(deepBoutsMin, 1);
  const longest_deep_bout_min =
    deepBoutsMin.length > 0 ? roundTo(Math.max(...deepBoutsMin), 1) : null;

  // 1st half vs 2nd half Deep & REM split
  const midSec = (onsetSec + finalSleepEndSec) / 2;
  let totalDeepSegSec = 0;
  let firstHalfDeepSec = 0;
  let totalRemSegSec = 0;
  let secondHalfRemSec = 0;

  for (let i = onsetIdx; i <= lastSleepIdx; i++) {
    const seg = segments[i];
    if (!seg) continue;
    const firstPart = Math.max(0, Math.min(seg.end_offset_sec, midSec) - seg.start_offset_sec);
    const secondPart = Math.max(0, seg.end_offset_sec - Math.max(seg.start_offset_sec, midSec));
    if (seg.stage === "deep") {
      totalDeepSegSec += seg.duration_sec;
      firstHalfDeepSec += firstPart;
    } else if (seg.stage === "rem") {
      totalRemSegSec += seg.duration_sec;
      secondHalfRemSec += secondPart;
    }
  }

  const first_half_deep_pct =
    totalDeepSegSec > 0 ? roundTo((firstHalfDeepSec / totalDeepSegSec) * 100, 0) : null;
  const second_half_rem_pct =
    totalRemSegSec > 0 ? roundTo((secondHalfRemSec / totalRemSegSec) * 100, 0) : null;

  return {
    calendar_date: sleep.calendar_date,
    sleep_start_at: sleep.sleep_start_at,
    sleep_end_at: sleep.sleep_end_at,
    timezone_iana: sleep.timezone_iana,
    total_sleep_sec: sleep.total_sleep_sec,
    sleep_score: sleep.sleep_score,
    sleep_efficiency_pct: sleepEfficiencyPct,
    segments,
    total_window_sec: totalWindowSec,
    completed_cycles_count: completedCycles,
    avg_cycle_min,
    rem_latency_min,
    waso_min: Math.round(wasoSec / 60),
    awakenings_count: awakeningsCount,
    awakening_index_per_h,
    transitions_per_h,
    avg_deep_bout_min,
    longest_deep_bout_min,
    first_half_deep_pct,
    second_half_rem_pct,
  };
}

function extractLocalMinutesFromDate(dt: Date, timezoneIana: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezoneIana.trim() || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(dt);
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      return (h % 24) * 60 + m;
    }
  } catch {
    // Fallback to UTC
  }
  return dt.getUTCHours() * 60 + dt.getUTCMinutes();
}

function circularMeanMinutes(minutesList: readonly number[]): number | null {
  if (minutesList.length === 0) return null;
  const twoPi = 2 * Math.PI;
  let sumCos = 0;
  let sumSin = 0;
  for (const m of minutesList) {
    const angle = (twoPi * m) / 1440;
    sumCos += Math.cos(angle);
    sumSin += Math.sin(angle);
  }
  let meanAngle = Math.atan2(sumSin / minutesList.length, sumCos / minutesList.length);
  if (meanAngle < 0) meanAngle += twoPi;
  return Math.round((meanAngle * 1440) / twoPi) % 1440;
}

function formatMinutesAsHhmm(minutes: number | null): string | null {
  if (minutes === null) return null;
  const norm = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Computes circular Midpoint of Sleep (MSF), weekday-vs-weekend Social Jetlag,
 * phase averages, and 7-day sleep debt across recent sleep records.
 */
export function summarizeSleepChronobiology(
  sleepRecords: readonly ParsedSleepRecordDto[],
  windowDays: 7 | 30 = 30,
  targetSleepSec = 27_000,
): SleepChronobiologySummary {
  const sorted = [...sleepRecords]
    .filter((s) => s.total_sleep_sec > 0)
    .sort((a, b) => b.calendar_date.localeCompare(a.calendar_date));

  const windowList = sorted.slice(0, windowDays);
  const chronoList = sorted.slice(0, 30);

  const allMidpoints: number[] = [];
  const weekdayMidpoints: number[] = [];
  const weekendMidpoints: number[] = [];

  for (const s of chronoList) {
    const startMs = new Date(s.sleep_start_at).getTime();
    const endMs = new Date(s.sleep_end_at).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }
    const midpointDate = new Date((startMs + endMs) / 2);
    const midMin = extractLocalMinutesFromDate(midpointDate, s.timezone_iana);
    allMidpoints.push(midMin);

    const dayOfWeek = new Date(`${s.calendar_date}T00:00:00Z`).getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      weekendMidpoints.push(midMin);
    } else {
      weekdayMidpoints.push(midMin);
    }
  }

  const avgMid = circularMeanMinutes(allMidpoints);
  const wkdayMid = circularMeanMinutes(weekdayMidpoints);
  const wkndMid = circularMeanMinutes(weekendMidpoints);

  let social_jetlag_min: number | null = null;
  let social_jetlag_status: SocialJetlagStatus = "insufficient";

  if (
    wkdayMid !== null &&
    wkndMid !== null &&
    weekdayMidpoints.length >= 2 &&
    weekendMidpoints.length >= 1
  ) {
    const rawDiff = Math.abs(wkndMid - wkdayMid);
    social_jetlag_min = Math.round(Math.min(rawDiff, 1440 - rawDiff));
    if (social_jetlag_min < 30) social_jetlag_status = "aligned";
    else if (social_jetlag_min <= 60) social_jetlag_status = "moderate";
    else social_jetlag_status = "high";
  }

  const recent7 = sorted.slice(0, 7);
  const sleep_debt_7d_sec =
    recent7.length > 0
      ? recent7.reduce((acc, s) => acc + (targetSleepSec - s.total_sleep_sec), 0)
      : null;

  return {
    avg_midpoint_hhmm: formatMinutesAsHhmm(avgMid),
    weekday_midpoint_hhmm: formatMinutesAsHhmm(wkdayMid),
    weekend_midpoint_hhmm: formatMinutesAsHhmm(wkndMid),
    social_jetlag_min,
    social_jetlag_status,
    avg_deep_min: meanOf(
      windowList.map((s) => s.deep_sleep_sec / 60),
      0,
    ),
    avg_rem_min: meanOf(
      windowList.map((s) => s.rem_sleep_sec / 60),
      0,
    ),
    avg_light_min: meanOf(
      windowList.map((s) => s.light_sleep_sec / 60),
      0,
    ),
    avg_waso_min: meanOf(
      windowList.map((s) => s.awake_sec / 60),
      0,
    ),
    sleep_debt_7d_sec,
  };
}
