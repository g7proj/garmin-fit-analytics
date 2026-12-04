/**
 * Scientific Multi-Signal Respiratory Event Screening Engine (Layer 2: Core Biometrics Domain).
 *
 * Implements an exploratory, deterministic screening model inspired by AASM oxygen desaturation
 * criteria (ODI3 / ODI4), Cyclic Variation of Heart Rate (CVHR; Guilleminault 1984 / Hayano 2011),
 * and autonomic/motor arousal corroboration, with artifact rejection for wrist movement.
 *
 * NOT a medical diagnosis. Wrist pulse oximetry cannot measure airflow or respiratory effort.
 */

import type {
  HypnogramStageDto,
  SleepStreamsDto,
} from "@/domain/biometrics/biometric-dto";

export const RESPIRATORY_ALGORITHM_VERSION = "1.0.0";
export const MIN_SCREENING_COVERAGE_SEC = 4 * 3600;

export type RespiratoryEventConfidence = "high" | "medium" | "low" | "artifact";
export type RespiratorySeverityBand =
  | "insufficient_data"
  | "normal"
  | "mild"
  | "moderate"
  | "severe";

export interface DetectedRespiratoryEvent {
  readonly start_offset_sec: number;
  readonly nadir_offset_sec: number;
  readonly end_offset_sec: number;
  readonly duration_sec: number;
  readonly baseline_spo2_pct: number;
  readonly nadir_spo2_pct: number;
  readonly drop_pct: number;
  readonly hr_surge_bpm: number | null;
  readonly has_arousal_corroboration: boolean;
  readonly has_garmin_disruption_overlap: boolean;
  readonly confidence: RespiratoryEventConfidence;
}

export interface RespiratoryScreeningSummary {
  readonly algorithm_version: string;
  readonly valid_spo2_sec: number;
  readonly spo2_min_pct: number | null;
  readonly spo2_t90_sec: number;
  readonly est_odi3_per_hour: number | null;
  readonly est_odi4_per_hour: number | null;
  readonly cvhr_index_per_hour: number | null;
  readonly severity_band: RespiratorySeverityBand;
  readonly events: readonly DetectedRespiratoryEvent[];
}

interface TimeValuePoint {
  readonly t: number;
  readonly v: number;
}

function zipTimeSeries(
  offsets: readonly number[],
  values: readonly number[],
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (const [idx, t] of offsets.entries()) {
    const v = values[idx];
    if (v !== undefined) {
      out.push({ t, v });
    }
  }
  return out;
}

function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx] as number;
}

function isAwakeLongBlock(
  offsetSec: number,
  hypnogram: readonly HypnogramStageDto[],
): boolean {
  for (const [idx, curr] of hypnogram.entries()) {
    const nextStart = hypnogram[idx + 1]?.start_offset_sec ?? Number.MAX_SAFE_INTEGER;
    if (offsetSec >= curr.start_offset_sec && offsetSec < nextStart) {
      return curr.stage === "awake" && nextStart - curr.start_offset_sec > 300;
    }
  }
  return false;
}

function hasStageTransitionNear(
  startSec: number,
  endSec: number,
  hypnogram: readonly HypnogramStageDto[],
): boolean {
  return hypnogram.some(
    (st) =>
      (st.stage === "awake" || st.stage === "light") &&
      st.start_offset_sec >= startSec &&
      st.start_offset_sec <= endSec,
  );
}

function computeHrSurgeBpm(
  startSec: number,
  nadirSec: number,
  endSec: number,
  hrPoints: readonly TimeValuePoint[],
): number | null {
  let minPre = Number.POSITIVE_INFINITY;
  let maxPost = Number.NEGATIVE_INFINITY;

  for (const pt of hrPoints) {
    if (pt.t >= startSec - 60 && pt.t <= nadirSec + 30 && pt.v < minPre) {
      minPre = pt.v;
    }
    if (pt.t >= nadirSec && pt.t <= endSec + 90 && pt.v > maxPost) {
      maxPost = pt.v;
    }
  }

  if (!Number.isFinite(minPre) || !Number.isFinite(maxPost)) return null;
  return Math.max(0, Math.round(maxPost - minPre));
}

function hasHighMovementInWindow(
  winStart: number,
  winEnd: number,
  movePoints: readonly TimeValuePoint[],
  threshold: number,
): boolean {
  if (threshold <= 0) return false;
  return movePoints.some((pt) => pt.t >= winStart && pt.t <= winEnd && pt.v > threshold);
}

function computeCvhrIndexPerHour(hrPoints: readonly TimeValuePoint[]): number | null {
  if (hrPoints.length < 10) return null;
  const firstPt = hrPoints[0];
  const lastPt = hrPoints[hrPoints.length - 1];
  if (!firstPt || !lastPt) return null;
  const spanHours = (lastPt.t - firstPt.t) / 3600;
  if (spanHours < 1) return null;

  let cycles = 0;
  let lastCycleSec = -999;

  for (const [i, pt] of hrPoints.entries()) {
    if (i === 0 || pt.t - lastCycleSec < 60) continue;

    let minRecent = pt.v;
    for (const prev of hrPoints.slice(Math.max(0, i - 2), i + 1)) {
      if (prev.v < minRecent) minRecent = prev.v;
    }
    for (const nextPt of hrPoints.slice(i + 1)) {
      if (nextPt.t - pt.t > 150) break;
      if (nextPt.v - minRecent >= 6) {
        cycles += 1;
        lastCycleSec = nextPt.t;
        break;
      }
    }
  }

  return Math.round((cycles / spanHours) * 10) / 10;
}

export function analyzeSleepRespiratoryEvents(input: {
  readonly streams: SleepStreamsDto | null | undefined;
  readonly hypnogramStages: readonly HypnogramStageDto[];
}): RespiratoryScreeningSummary {
  const streams = input.streams;
  const hrPoints = streams ? zipTimeSeries(streams.hr_offset_sec, streams.hr_bpm) : [];

  if (!streams || streams.spo2_offset_sec.length < 5) {
    return {
      algorithm_version: RESPIRATORY_ALGORITHM_VERSION,
      valid_spo2_sec: 0,
      spo2_min_pct: null,
      spo2_t90_sec: 0,
      est_odi3_per_hour: null,
      est_odi4_per_hour: null,
      cvhr_index_per_hour: computeCvhrIndexPerHour(hrPoints),
      severity_band: "insufficient_data",
      events: [],
    };
  }

  const movePoints = zipTimeSeries(streams.movement_offset_sec, streams.movement_level);
  const moveThreshold =
    movePoints.length > 0 ? Math.max(1.5, percentile(streams.movement_level, 0.75)) : 0;

  const samples: { t: number; spo2: number; conf: number }[] = [];
  for (const [idx, t] of streams.spo2_offset_sec.entries()) {
    const spo2 = streams.spo2_pct[idx];
    if (spo2 === undefined || isAwakeLongBlock(t, input.hypnogramStages)) continue;
    const conf = streams.spo2_confidence[idx] ?? 3;
    samples.push({ t, spo2, conf });
  }

  let validSpo2Sec = 0;
  let spo2T90Sec = 0;
  let spo2MinPct: number | null = null;

  for (const [idx, cur] of samples.entries()) {
    if (spo2MinPct === null || cur.spo2 < spo2MinPct) {
      spo2MinPct = cur.spo2;
    }
    const prev = samples[idx - 1];
    const stepSec = prev ? Math.min(120, Math.max(15, cur.t - prev.t)) : 60;
    validSpo2Sec += stepSec;
    if (cur.spo2 < 90) {
      spo2T90Sec += stepSec;
    }
  }

  const hasHigherConf = streams.spo2_confidence.some((c) => c > 1);
  const events: DetectedRespiratoryEvent[] = [];
  let i = 0;

  while (i < samples.length) {
    const cur = samples[i];
    if (!cur) break;

    const baselineWindow: number[] = [];
    for (let j = i - 1; j >= 0; j--) {
      const prev = samples[j];
      const next = samples[j + 1];
      if (!prev || !next) break;
      if (next.t - prev.t > 180 || cur.t - prev.t > 150) break;
      baselineWindow.push(prev.spo2);
    }

    if (baselineWindow.length < 2) {
      i++;
      continue;
    }

    const baseline = percentile(baselineWindow, 0.9);
    if (baseline - cur.spo2 < 3) {
      i++;
      continue;
    }

    const startT = cur.t;
    let nadirT = cur.t;
    let nadirSpo2 = cur.spo2;
    let minConf = cur.conf;
    let endIdx = i;
    let prevTrackedT = cur.t;

    for (const [relIdx, nxt] of samples.slice(i + 1).entries()) {
      if (nxt.t - startT > 150 || nxt.t - prevTrackedT > 180) {
        break;
      }
      prevTrackedT = nxt.t;
      if (nxt.spo2 < nadirSpo2) {
        nadirSpo2 = nxt.spo2;
        nadirT = nxt.t;
      }
      if (nxt.conf < minConf) {
        minConf = nxt.conf;
      }
      endIdx = i + 1 + relIdx;
      if (nxt.spo2 >= baseline - 1) {
        break;
      }
    }

    const endT = samples[endIdx]?.t ?? nadirT;
    const durationSec = Math.max(60, endT - startT);
    const maxDrop = Math.round((baseline - nadirSpo2) * 10) / 10;

    const movementBefore = hasHighMovementInWindow(
      startT - 75,
      startT + 15,
      movePoints,
      moveThreshold,
    );
    const lowConfidence = minConf <= 1 && hasHigherConf;

    const hrSurge = computeHrSurgeBpm(startT, nadirT, endT, hrPoints);
    const hasHrSurge = hrSurge !== null && hrSurge >= 6;

    const movementRecovery = hasHighMovementInWindow(
      nadirT,
      endT + 60,
      movePoints,
      moveThreshold,
    );
    const stageArousal = hasStageTransitionNear(
      nadirT - 30,
      endT + 60,
      input.hypnogramStages,
    );
    const hasArousal = movementRecovery || stageArousal;

    const hasGarminOverlap = streams.breathing_disruption_events.some(
      (ev) => ev.start_offset_sec <= endT + 60 && ev.end_offset_sec >= startT - 60,
    );

    let confidence: RespiratoryEventConfidence;
    if (movementBefore || lowConfidence) {
      confidence = "artifact";
    } else if (
      (maxDrop >= 4 && hasHrSurge && (hasArousal || hasGarminOverlap)) ||
      (hasHrSurge && hasArousal && hasGarminOverlap)
    ) {
      confidence = "high";
    } else if (hasHrSurge || hasArousal || hasGarminOverlap) {
      confidence = "medium";
    } else {
      confidence = "low";
    }

    events.push({
      start_offset_sec: startT,
      nadir_offset_sec: nadirT,
      end_offset_sec: endT,
      duration_sec: durationSec,
      baseline_spo2_pct: Math.round(baseline * 10) / 10,
      nadir_spo2_pct: nadirSpo2,
      drop_pct: maxDrop,
      hr_surge_bpm: hrSurge,
      has_arousal_corroboration: hasArousal,
      has_garmin_disruption_overlap: hasGarminOverlap,
      confidence,
    });

    i = endIdx + 1;
  }

  const validHours = validSpo2Sec / 3600;
  const nonArtifactOdi3 = events.filter(
    (e) => e.confidence === "high" || e.confidence === "medium",
  ).length;
  const nonArtifactOdi4 = events.filter(
    (e) => e.confidence !== "artifact" && e.drop_pct >= 4,
  ).length;

  const estOdi3PerHour =
    validSpo2Sec >= 1800 ? Math.round((nonArtifactOdi3 / validHours) * 10) / 10 : null;
  const estOdi4PerHour =
    validSpo2Sec >= 1800 ? Math.round((nonArtifactOdi4 / validHours) * 10) / 10 : null;
  const cvhrIndexPerHour = computeCvhrIndexPerHour(hrPoints);

  let severityBand: RespiratorySeverityBand = "insufficient_data";
  if (validSpo2Sec >= MIN_SCREENING_COVERAGE_SEC && estOdi3PerHour !== null) {
    if (estOdi3PerHour < 5) severityBand = "normal";
    else if (estOdi3PerHour < 15) severityBand = "mild";
    else if (estOdi3PerHour < 30) severityBand = "moderate";
    else severityBand = "severe";
  }

  return {
    algorithm_version: RESPIRATORY_ALGORITHM_VERSION,
    valid_spo2_sec: validSpo2Sec,
    spo2_min_pct: spo2MinPct,
    spo2_t90_sec: spo2T90Sec,
    est_odi3_per_hour: estOdi3PerHour,
    est_odi4_per_hour: estOdi4PerHour,
    cvhr_index_per_hour: cvhrIndexPerHour,
    severity_band: severityBand,
    events,
  };
}
