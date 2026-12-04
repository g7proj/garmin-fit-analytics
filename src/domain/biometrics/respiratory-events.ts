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

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx] ?? 0;
}

function isAwakeLongBlock(
  offsetSec: number,
  hypnogram: readonly HypnogramStageDto[],
): boolean {
  if (hypnogram.length === 0) return false;
  for (let i = 0; i < hypnogram.length; i++) {
    const curr = hypnogram[i];
    if (!curr) continue;
    const nextStart = hypnogram[i + 1]?.start_offset_sec ?? Number.MAX_SAFE_INTEGER;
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
  for (const st of hypnogram) {
    if (
      (st.stage === "awake" || st.stage === "light") &&
      st.start_offset_sec >= startSec &&
      st.start_offset_sec <= endSec
    ) {
      return true;
    }
  }
  return false;
}

function computeHrSurgeBpm(
  startSec: number,
  nadirSec: number,
  endSec: number,
  hrOffsets: readonly number[],
  hrValues: readonly number[],
): number | null {
  let minPre = Number.POSITIVE_INFINITY;
  let maxPost = Number.NEGATIVE_INFINITY;
  let foundPre = false;
  let foundPost = false;

  for (let i = 0; i < hrOffsets.length; i++) {
    const t = hrOffsets[i];
    const hr = hrValues[i];
    if (t === undefined || hr === undefined) continue;
    if (t >= startSec - 60 && t <= nadirSec + 30) {
      if (hr < minPre) minPre = hr;
      foundPre = true;
    }
    if (t >= nadirSec && t <= endSec + 90) {
      if (hr > maxPost) maxPost = hr;
      foundPost = true;
    }
  }

  if (!foundPre || !foundPost) return null;
  const delta = Math.round(maxPost - minPre);
  return delta > 0 ? delta : 0;
}

function hasHighMovementInWindow(
  winStart: number,
  winEnd: number,
  moveOffsets: readonly number[],
  moveLevels: readonly number[],
  threshold: number,
): boolean {
  if (threshold <= 0) return false;
  for (let i = 0; i < moveOffsets.length; i++) {
    const t = moveOffsets[i];
    const lvl = moveLevels[i];
    if (t === undefined || lvl === undefined) continue;
    if (t >= winStart && t <= winEnd && lvl > threshold) {
      return true;
    }
  }
  return false;
}

function computeCvhrIndexPerHour(
  hrOffsets: readonly number[],
  hrValues: readonly number[],
): number | null {
  if (hrOffsets.length < 10 || hrValues.length < 10) return null;
  const firstT = hrOffsets[0] ?? 0;
  const lastT = hrOffsets[hrOffsets.length - 1] ?? 0;
  const spanHours = (lastT - firstT) / 3600;
  if (spanHours < 1) return null;

  let cycles = 0;
  let lastCycleSec = -999;

  for (let i = 1; i < hrOffsets.length - 1; i++) {
    const t = hrOffsets[i] ?? 0;
    const hr = hrValues[i] ?? 0;
    if (t - lastCycleSec < 60) continue;

    // Look for local trough followed by >= 6 bpm rise within 150s
    let minRecent = hr;
    for (let j = Math.max(0, i - 2); j <= i; j++) {
      const prevHr = hrValues[j] ?? hr;
      if (prevHr < minRecent) minRecent = prevHr;
    }
    for (let k = i + 1; k < hrOffsets.length; k++) {
      const tk = hrOffsets[k] ?? 0;
      if (tk - t > 150) break;
      const hrk = hrValues[k] ?? 0;
      if (hrk - minRecent >= 6) {
        cycles += 1;
        lastCycleSec = tk;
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
  if (!streams || streams.spo2_offset_sec.length < 5) {
    const cvhrOnly = streams
      ? computeCvhrIndexPerHour(streams.hr_offset_sec, streams.hr_bpm)
      : null;
    return {
      algorithm_version: RESPIRATORY_ALGORITHM_VERSION,
      valid_spo2_sec: 0,
      spo2_min_pct: null,
      spo2_t90_sec: 0,
      est_odi3_per_hour: null,
      est_odi4_per_hour: null,
      cvhr_index_per_hour: cvhrOnly,
      severity_band: "insufficient_data",
      events: [],
    };
  }

  const moveThreshold =
    streams.movement_level.length > 0
      ? Math.max(1.5, percentile(streams.movement_level, 0.75))
      : 0;

  // Build valid sleep SpO2 samples
  const samples: { t: number; spo2: number; conf: number }[] = [];
  for (let i = 0; i < streams.spo2_offset_sec.length; i++) {
    const t = streams.spo2_offset_sec[i];
    const spo2 = streams.spo2_pct[i];
    const conf = streams.spo2_confidence[i] ?? 3;
    if (t === undefined || spo2 === undefined) continue;
    if (isAwakeLongBlock(t, input.hypnogramStages)) continue;
    samples.push({ t, spo2, conf });
  }

  let validSpo2Sec = 0;
  let spo2T90Sec = 0;
  let spo2MinPct: number | null = null;

  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    if (!cur) continue;
    if (spo2MinPct === null || cur.spo2 < spo2MinPct) {
      spo2MinPct = cur.spo2;
    }
    const prev = samples[i - 1];
    const stepSec = prev ? Math.min(120, Math.max(15, cur.t - prev.t)) : 60;
    validSpo2Sec += stepSec;
    if (cur.spo2 < 90) {
      spo2T90Sec += stepSec;
    }
  }

  const events: DetectedRespiratoryEvent[] = [];
  let i = 0;

  while (i < samples.length) {
    const cur = samples[i];
    if (!cur) {
      i++;
      continue;
    }

    // Rolling 150s baseline (90th percentile), reset across gaps > 180s
    const baselineWindow: number[] = [];
    for (let j = i - 1; j >= 0; j--) {
      const prev = samples[j];
      if (!prev) break;
      const gap = (samples[j + 1]?.t ?? cur.t) - prev.t;
      if (gap > 180 || cur.t - prev.t > 150) break;
      baselineWindow.push(prev.spo2);
    }

    if (baselineWindow.length < 2) {
      i++;
      continue;
    }

    const baseline = percentile(baselineWindow, 0.9);
    const drop = baseline - cur.spo2;

    if (drop < 3) {
      i++;
      continue;
    }

    // Track desaturation nadir & recovery up to 150s
    const startT = cur.t;
    let nadirT = cur.t;
    let nadirSpo2 = cur.spo2;
    let minConf = cur.conf;
    let endIdx = i;

    for (let k = i + 1; k < samples.length; k++) {
      const nxt = samples[k];
      if (!nxt) break;
      if (nxt.t - startT > 150 || nxt.t - (samples[k - 1]?.t ?? startT) > 180) {
        break;
      }
      if (nxt.spo2 < nadirSpo2) {
        nadirSpo2 = nxt.spo2;
        nadirT = nxt.t;
      }
      if (nxt.conf < minConf) {
        minConf = nxt.conf;
      }
      endIdx = k;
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
      streams.movement_offset_sec,
      streams.movement_level,
      moveThreshold,
    );
    const lowConfidence = minConf <= 1 && streams.spo2_confidence.some((c) => c > 1);

    const hrSurge = computeHrSurgeBpm(
      startT,
      nadirT,
      endT,
      streams.hr_offset_sec,
      streams.hr_bpm,
    );
    const hasHrSurge = hrSurge !== null && hrSurge >= 6;

    const movementRecovery = hasHighMovementInWindow(
      nadirT,
      endT + 60,
      streams.movement_offset_sec,
      streams.movement_level,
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
  const cvhrIndexPerHour = computeCvhrIndexPerHour(
    streams.hr_offset_sec,
    streams.hr_bpm,
  );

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
