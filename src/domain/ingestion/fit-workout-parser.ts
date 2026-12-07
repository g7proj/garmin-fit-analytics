/**
 * Stateless Garmin `.fit` binary workout decoder (`@garmin/fitsdk`).
 * Enforces header/CRC-16 integrity, salvages truncated watch recordings, pairs weightlifting
 * active/rest `set` messages, downsamples streams, and emits canonical Zod-validated DTOs.
 */

import {
  Decoder,
  type LapMesg,
  type RecordMesg,
  type SessionMesg,
  type SetMesg,
  Stream,
  type WorkoutMesg,
  type WorkoutStepMesg,
} from "@garmin/fitsdk";
import {
  computeEstimated1RmKg,
  computeSessionVolumeLoadKg,
} from "@/domain/analytics/workload";
import {
  mapGarminSportToCategory,
  normalizeGarminExercise,
} from "@/domain/ingestion/exercise-normalizer";
import {
  inspectFitHeader,
  semicirclesToDegrees,
} from "@/domain/ingestion/fit-header";
import {
  computeHrZoneSecondsFromStream,
  downsampleEvenly,
  encodeGooglePolyline,
  type LatLngTuple,
  toDenseStreamChannel,
} from "@/domain/ingestion/polyline";
import {
  computeBytesSha256Hex,
  type IngestionWarningCode,
  type LapIntensity,
  PARSER_ENGINE_VERSION,
  type ParsedLapDto,
  type ParsedStrengthSetDto,
  ParsedWorkoutDtoSchema,
  type ParsedWorkoutStreamsDto,
  resolveLocalCalendarDate,
  type SingleWorkoutParseResult,
  type StructuredWorkoutDto,
  type StructuredWorkoutStepDto,
  sanitizeHeartRateBpm,
  type WorkoutParserOptions,
} from "@/domain/ingestion/workout-dto";

const DEFAULT_MAX_WORKOUT_BYTES = 26_214_400; // 25 MB
const MAX_STREAM_SAMPLES = 600;

function toUtcIsoFromFitDate(val: Date | number | string | undefined): string | null {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString();
  }
  return null;
}

const NUMERIC_LAP_INTENSITY: Record<string, LapIntensity> = {
  "0": "active",
  "1": "rest",
  "2": "warmup",
  "3": "cooldown",
  "4": "recovery",
  "5": "active",
};

function mapLapIntensity(raw: string | number | undefined): LapIntensity {
  const normalized = String(raw ?? "active").toLowerCase();
  const byNum = NUMERIC_LAP_INTENSITY[normalized];
  if (byNum) return byNum;
  if (normalized.includes("warm")) return "warmup";
  if (normalized.includes("cool")) return "cooldown";
  if (normalized.includes("recov")) return "recovery";
  if (normalized.includes("rest")) return "rest";
  if (normalized.includes("active") || normalized.includes("interval")) return "active";
  return "other";
}

function extractStrengthSets(setMesgs: readonly SetMesg[]): {
  sets: ParsedStrengthSetDto[];
  hasOlympicLift: boolean;
} {
  const parsedSets: ParsedStrengthSetDto[] = [];
  let hasOlympicLift = false;

  for (let i = 0; i < setMesgs.length; i++) {
    const current = setMesgs[i];
    if (!current) continue;

    const isRestMessage =
      current.setType === "rest" || current.setType === 0;
    if (isRestMessage) {
      continue;
    }

    // Look ahead for paired Garmin rest set message immediately following active set
    const next = setMesgs[i + 1];
    const nextIsRest =
      next !== undefined && (next.setType === "rest" || next.setType === 0);
    const pairedRestSec =
      nextIsRest && typeof next.duration === "number" && next.duration >= 0
        ? Math.round(next.duration * 100) / 100
        : null;

    const rawCategory = current.category?.[0];
    const rawSubtype = current.categorySubtype?.[0];
    const exercise = normalizeGarminExercise(rawCategory, rawSubtype);
    if (exercise.isOlympicLift) {
      hasOlympicLift = true;
    }

    const repetitions =
      typeof current.repetitions === "number" && current.repetitions >= 0
        ? Math.min(1000, Math.round(current.repetitions))
        : 0;
    const weightKg =
      typeof current.weight === "number" && current.weight >= 0
        ? Math.min(1500, Math.round(current.weight * 100) / 100)
        : 0;
    const activeDurationSec =
      typeof current.duration === "number" && current.duration >= 0
        ? Math.round(current.duration * 100) / 100
        : null;

    parsedSets.push({
      set_order: parsedSets.length + 1,
      set_type: "working",
      exercise_slug: exercise.exerciseSlug,
      garmin_category_id: exercise.categoryId,
      garmin_subcategory_id: exercise.subcategoryId,
      garmin_exercise_name_raw: exercise.rawName,
      repetitions,
      weight_kg: weightKg,
      is_bodyweight_plus_load: false,
      active_duration_sec: activeDurationSec,
      rest_duration_sec: pairedRestSec,
      estimated_1rm_kg: computeEstimated1RmKg(weightKg, repetitions),
    });
  }

  return { sets: parsedSets, hasOlympicLift };
}

interface ExtractedRecordsSummary {
  readonly streams: ParsedWorkoutStreamsDto | null;
  readonly gpsCoords: LatLngTuple[];
  readonly offsetsSec: number[];
  readonly hrSeries: (number | null)[];
  readonly firstRecordAt: string | null;
  readonly lastRecordAt: string | null;
  readonly maxDistance_m: number;
  readonly avgHr_bpm: number | null;
  readonly maxHr_bpm: number | null;
  readonly maxSpeed_mps: number | null;
  readonly movingDuration_sec: number;
  readonly elevationGain_m: number | null;
  readonly elevationLoss_m: number | null;
}

function summarizeRecordMessages(
  records: readonly RecordMesg[],
  fallbackStartIso: string | null,
): ExtractedRecordsSummary {
  if (records.length === 0) {
    return {
      streams: null,
      gpsCoords: [],
      offsetsSec: [],
      hrSeries: [],
      firstRecordAt: null,
      lastRecordAt: null,
      maxDistance_m: 0,
      avgHr_bpm: null,
      maxHr_bpm: null,
      maxSpeed_mps: null,
      movingDuration_sec: 0,
      elevationGain_m: null,
      elevationLoss_m: null,
    };
  }

  const gpsCoords: LatLngTuple[] = [];
  const rawSamples: {
    offsetSec: number;
    hr: number | null;
    speed: number | null;
    cadence: number | null;
    power: number | null;
    altitude: number | null;
  }[] = [];

  let firstIso: string | null = null;
  let lastIso: string | null = null;
  let originMs: number | null = fallbackStartIso ? new Date(fallbackStartIso).getTime() : null;

  let maxDistance = 0;
  let hrSum = 0;
  let hrCount = 0;
  let maxHr = 0;
  let maxSpeed = 0;
  let hasSpeed = false;
  let movingSec = 0;
  let prevTimestampMs: number | null = null;
  let prevAltitude: number | null = null;
  let elevGain = 0;
  let elevLoss = 0;
  let hasAltitude = false;

  for (const rec of records) {
    const iso = toUtcIsoFromFitDate(rec.timestamp);
    if (!iso) continue;
    const tsMs = new Date(iso).getTime();

    if (firstIso === null) firstIso = iso;
    lastIso = iso;
    if (originMs === null) originMs = tsMs;

    if (prevTimestampMs !== null) {
      const gapSec = (tsMs - prevTimestampMs) / 1000;
      if (gapSec > 0 && gapSec <= 30) {
        movingSec += gapSec;
      }
    }
    prevTimestampMs = tsMs;

    if (
      typeof rec.positionLat === "number" &&
      typeof rec.positionLong === "number"
    ) {
      gpsCoords.push([
        semicirclesToDegrees(rec.positionLat),
        semicirclesToDegrees(rec.positionLong),
      ]);
    }

    if (typeof rec.distance === "number" && rec.distance > maxDistance) {
      maxDistance = rec.distance;
    }

    const hr = sanitizeHeartRateBpm(rec.heartRate, 245);
    if (hr !== null) {
      hrSum += hr;
      hrCount += 1;
      if (hr > maxHr) maxHr = hr;
    }

    const rawSpeed = rec.enhancedSpeed ?? rec.speed;
    const speed =
      typeof rawSpeed === "number" && Number.isFinite(rawSpeed) && rawSpeed >= 0
        ? Math.round(rawSpeed * 1000) / 1000
        : null;
    if (speed !== null) {
      hasSpeed = true;
      if (speed > maxSpeed) maxSpeed = speed;
    }

    const cadence =
      typeof rec.cadence === "number" && rec.cadence >= 0
        ? Math.round(rec.cadence)
        : null;
    const power =
      typeof rec.power === "number" && rec.power >= 0
        ? Math.round(rec.power)
        : null;

    const rawAlt = rec.enhancedAltitude ?? rec.altitude;
    const altitude =
      typeof rawAlt === "number" && Number.isFinite(rawAlt)
        ? Math.round(rawAlt * 10) / 10
        : null;
    if (altitude !== null) {
      hasAltitude = true;
      if (prevAltitude !== null) {
        const diff = altitude - prevAltitude;
        if (diff > 0) elevGain += diff;
        else if (diff < 0) elevLoss += Math.abs(diff);
      }
      prevAltitude = altitude;
    }

    const offsetSec = Math.max(0, Math.round((tsMs - originMs) / 1000));
    rawSamples.push({ offsetSec, hr, speed, cadence, power, altitude });
  }

  const sampled = downsampleEvenly(rawSamples, MAX_STREAM_SAMPLES);
  const streams: ParsedWorkoutStreamsDto | null =
    sampled.length > 0
      ? {
          sample_count: sampled.length,
          offset_sec: sampled.map((s) => s.offsetSec),
          hr_bpm: toDenseStreamChannel(sampled.map((s) => s.hr)),
          speed_mps: toDenseStreamChannel(sampled.map((s) => s.speed)),
          cadence_spm: toDenseStreamChannel(sampled.map((s) => s.cadence)),
          power_watts: toDenseStreamChannel(sampled.map((s) => s.power)),
          altitude_m: toDenseStreamChannel(sampled.map((s) => s.altitude)),
        }
      : null;

  return {
    streams,
    gpsCoords,
    offsetsSec: rawSamples.map((s) => s.offsetSec),
    hrSeries: rawSamples.map((s) => s.hr),
    firstRecordAt: firstIso,
    lastRecordAt: lastIso,
    maxDistance_m: Math.round(maxDistance * 100) / 100,
    avgHr_bpm: hrCount > 0 ? sanitizeHeartRateBpm(hrSum / hrCount, 245) : null,
    maxHr_bpm: maxHr > 0 ? sanitizeHeartRateBpm(maxHr, 255) : null,
    maxSpeed_mps: hasSpeed ? maxSpeed : null,
    movingDuration_sec: Math.round(movingSec),
    elevationGain_m: hasAltitude ? Math.round(elevGain * 100) / 100 : null,
    elevationLoss_m: hasAltitude ? Math.round(elevLoss * 100) / 100 : null,
  };
}

function extractLaps(lapMesgs: readonly LapMesg[]): ParsedLapDto[] {
  const laps: ParsedLapDto[] = [];
  for (let i = 0; i < lapMesgs.length; i++) {
    const lap = lapMesgs[i];
    if (!lap) continue;

    const startedAt =
      toUtcIsoFromFitDate(lap.startTime) ?? toUtcIsoFromFitDate(lap.timestamp);
    if (!startedAt) continue;

    const rawDuration = lap.totalTimerTime ?? lap.totalElapsedTime ?? 0;
    const durationSec = Math.max(0, Math.round(rawDuration * 100) / 100);
    const distanceM =
      typeof lap.totalDistance === "number" && lap.totalDistance >= 0
        ? Math.round(lap.totalDistance * 100) / 100
        : 0;
    const rawSpeed = lap.enhancedAvgSpeed ?? lap.avgSpeed;

    const rawWktStepIdx = lap.wktStepIndex;
    const wktStepIndex =
      typeof rawWktStepIdx === "number" &&
      Number.isInteger(rawWktStepIdx) &&
      rawWktStepIdx >= 0
        ? rawWktStepIdx
        : null;

    laps.push({
      lap_index: laps.length,
      started_at: startedAt,
      duration_sec: durationSec,
      distance_m: distanceM,
      avg_speed_mps:
        typeof rawSpeed === "number" && rawSpeed >= 0
          ? Math.round(rawSpeed * 1000) / 1000
          : null,
      avg_hr_bpm: sanitizeHeartRateBpm(lap.avgHeartRate, 245),
      max_hr_bpm: sanitizeHeartRateBpm(lap.maxHeartRate, 255),
      avg_cadence_spm:
        typeof (lap.avgRunningCadence ?? lap.avgCadence) === "number"
          ? Math.round(Number(lap.avgRunningCadence ?? lap.avgCadence))
          : null,
      avg_power_watts:
        typeof lap.avgPower === "number" && lap.avgPower >= 0
          ? Math.round(lap.avgPower)
          : null,
      elevation_gain_m:
        typeof lap.totalAscent === "number" && lap.totalAscent >= 0
          ? lap.totalAscent
          : null,
      intensity_type: mapLapIntensity(lap.intensity),
      wkt_step_index: wktStepIndex,
    });
  }
  return laps;
}

function clampPaceSecPerKm(speedMps: unknown): number | null {
  if (typeof speedMps !== "number" || !Number.isFinite(speedMps) || speedMps <= 0.5) {
    return null;
  }
  const pace = Math.round(1000 / speedMps);
  return Math.max(90, Math.min(1800, pace));
}

function decodeFitWorkoutHrBpm(rawVal: string | number | undefined): number | null {
  if (typeof rawVal !== "number" || !Number.isFinite(rawVal) || rawVal <= 100) {
    return null;
  }
  const bpm = Math.round(rawVal - 100);
  return bpm >= 40 && bpm <= 240 ? bpm : null;
}

function extractStructuredWorkoutFromFit(
  laps: readonly ParsedLapDto[],
  workoutMesgs: readonly WorkoutMesg[],
  workoutStepMesgs: readonly WorkoutStepMesg[],
): { structuredWorkout: StructuredWorkoutDto | null; workoutName: string | null } {
  const rawName = workoutMesgs[0]?.wktName;
  const workoutName =
    typeof rawName === "string" && rawName.trim().length > 0
      ? rawName.trim().slice(0, 160)
      : null;

  const indexedLaps = laps.filter(
    (l) => l.wkt_step_index !== null && l.wkt_step_index !== undefined,
  ).length;

  if ((workoutStepMesgs.length === 0 && indexedLaps < 2) || laps.length < 2) {
    return { structuredWorkout: null, workoutName };
  }

  const stepDefByIndex = new Map<number, WorkoutStepMesg>();
  for (const stepMesg of workoutStepMesgs) {
    if (typeof stepMesg.messageIndex === "number" && stepMesg.messageIndex >= 0) {
      stepDefByIndex.set(stepMesg.messageIndex, stepMesg);
    }
  }

  interface GroupedStepAcc {
    wktStepIndex: number | null;
    intensityType: LapIntensity;
    durationSec: number;
    distanceM: number;
    hrWeightedSum: number;
    hrWeightSec: number;
    maxHrBpm: number | null;
  }

  const grouped: GroupedStepAcc[] = [];
  for (const lap of laps) {
    const stepIdx = lap.wkt_step_index ?? null;
    const prev = grouped[grouped.length - 1];
    const lapDur = lap.duration_sec;
    const lapWeight = lapDur > 0 ? lapDur : 1;

    if (prev && stepIdx !== null && prev.wktStepIndex === stepIdx) {
      prev.durationSec += lapDur;
      prev.distanceM += lap.distance_m;
      if (lap.avg_hr_bpm !== null) {
        prev.hrWeightedSum += lap.avg_hr_bpm * lapWeight;
        prev.hrWeightSec += lapWeight;
      }
      if (lap.max_hr_bpm !== null) {
        prev.maxHrBpm =
          prev.maxHrBpm === null ? lap.max_hr_bpm : Math.max(prev.maxHrBpm, lap.max_hr_bpm);
      }
    } else {
      grouped.push({
        wktStepIndex: stepIdx,
        intensityType: lap.intensity_type,
        durationSec: lapDur,
        distanceM: lap.distance_m,
        hrWeightedSum: lap.avg_hr_bpm !== null ? lap.avg_hr_bpm * lapWeight : 0,
        hrWeightSec: lap.avg_hr_bpm !== null ? lapWeight : 0,
        maxHrBpm: lap.max_hr_bpm,
      });
    }
  }

  const steps: StructuredWorkoutStepDto[] = grouped.slice(0, 250).map((g, idx) => {
    const def = g.wktStepIndex !== null ? stepDefByIndex.get(g.wktStepIndex) : undefined;
    const intensity =
      def?.intensity !== undefined ? mapLapIntensity(def.intensity) : g.intensityType;
    const stepName =
      typeof def?.wktStepName === "string" && def.wktStepName.trim().length > 0
        ? def.wktStepName.trim().slice(0, 120)
        : null;

    const durRounded = Math.round(g.durationSec * 100) / 100;
    const distRounded = Math.round(g.distanceM * 100) / 100;
    const avgSpeed =
      durRounded > 0 && distRounded > 0
        ? Math.round((distRounded / durRounded) * 1000) / 1000
        : null;
    const avgHr =
      g.hrWeightSec > 0 ? sanitizeHeartRateBpm(g.hrWeightedSum / g.hrWeightSec, 245) : null;

    let targetType: StructuredWorkoutStepDto["target_type"] = null;
    let paceLow: number | null = null;
    let paceHigh: number | null = null;
    let hrLow: number | null = null;
    let hrHigh: number | null = null;

    const targetKind = String(def?.targetType ?? "").toLowerCase();
    const rawValLow = def?.customTargetValueLow;
    const rawValHigh = def?.customTargetValueHigh;

    const pA =
      clampPaceSecPerKm(def?.customTargetSpeedLow) ??
      (targetKind.includes("speed") && typeof rawValLow === "number"
        ? clampPaceSecPerKm(rawValLow / 1000)
        : null);
    const pB =
      clampPaceSecPerKm(def?.customTargetSpeedHigh) ??
      (targetKind.includes("speed") && typeof rawValHigh === "number"
        ? clampPaceSecPerKm(rawValHigh / 1000)
        : null);

    if (pA !== null && pB !== null) {
      targetType = "pace";
      paceLow = Math.min(pA, pB);
      paceHigh = Math.max(pA, pB);
    } else {
      const hA =
        decodeFitWorkoutHrBpm(def?.customTargetHeartRateLow) ??
        (targetKind.includes("heart") ? decodeFitWorkoutHrBpm(rawValLow) : null);
      const hB =
        decodeFitWorkoutHrBpm(def?.customTargetHeartRateHigh) ??
        (targetKind.includes("heart") ? decodeFitWorkoutHrBpm(rawValHigh) : null);
      if (hA !== null && hB !== null) {
        targetType = "heart_rate";
        hrLow = Math.min(hA, hB);
        hrHigh = Math.max(hA, hB);
      }
    }

    const plannedDur =
      typeof def?.durationTime === "number" && def.durationTime > 0
        ? Math.round(def.durationTime)
        : null;
    const plannedDist =
      typeof def?.durationDistance === "number" && def.durationDistance > 0
        ? Math.round(def.durationDistance)
        : null;

    return {
      step_index: idx,
      wkt_step_index: g.wktStepIndex,
      step_name: stepName,
      intensity_type: intensity,
      duration_sec: durRounded,
      distance_m: distRounded,
      avg_speed_mps: avgSpeed,
      avg_hr_bpm: avgHr,
      max_hr_bpm: g.maxHrBpm,
      target_type: targetType,
      target_pace_low_sec_per_km: paceLow,
      target_pace_high_sec_per_km: paceHigh,
      target_hr_low_bpm: hrLow,
      target_hr_high_bpm: hrHigh,
      planned_duration_sec: plannedDur,
      planned_distance_m: plannedDist,
    };
  });

  if (steps.length < 2 || !steps.some((s) => s.intensity_type === "active")) {
    return { structuredWorkout: null, workoutName };
  }

  return {
    structuredWorkout: {
      workout_name: workoutName,
      source: "fit_workout_steps",
      steps,
    },
    workoutName,
  };
}

/**
 * Decodes an untrusted Garmin `.fit` workout binary stream into a canonical `ParsedWorkoutDto`.
 */
export async function parseFitWorkoutBytes(
  bytes: Uint8Array,
  options: WorkoutParserOptions = {},
): Promise<SingleWorkoutParseResult> {
  const maxBytes = options.maxWorkoutBytes ?? DEFAULT_MAX_WORKOUT_BYTES;
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
      message: "Uploaded FIT file is empty (0 bytes).",
    };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `FIT file exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  const headerCheck = inspectFitHeader(bytes);
  if (!headerCheck.isValid || headerCheck.headerSize === null || headerCheck.dataSizeBytes === null) {
    return {
      ok: false,
      errorCode: "INVALID_FIT_HEADER",
      message: `Invalid FIT binary header (${headerCheck.errorCode ?? "UNKNOWN"}).`,
    };
  }

  const stream = Stream.fromByteArray(bytes);
  const decoder = new Decoder(stream);
  const integrityOk = decoder.checkIntegrity();

  // Distinguish truncated mid-activity watch files from full-length CRC-corrupted files:
  const expectedCompleteSize = headerCheck.headerSize + headerCheck.dataSizeBytes + 2;
  const isTruncatedStream =
    headerCheck.dataSizeBytes === 0 || bytes.byteLength < expectedCompleteSize;

  if (!integrityOk && !isTruncatedStream) {
    return {
      ok: false,
      errorCode: "CORRUPT_FIT_PAYLOAD",
      message: "FIT file failed CRC-16 integrity verification.",
    };
  }

  const warnings: IngestionWarningCode[] = [];
  if (!integrityOk && isTruncatedStream) {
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

  const session: SessionMesg | undefined = messages.sessionMesgs?.[0];
  const records: readonly RecordMesg[] = messages.recordMesgs ?? [];
  const lapMesgs: readonly LapMesg[] = messages.lapMesgs ?? [];
  const setMesgs: readonly SetMesg[] = messages.setMesgs ?? [];
  const workoutMesgs: readonly WorkoutMesg[] = messages.workoutMesgs ?? [];
  const workoutStepMesgs: readonly WorkoutStepMesg[] =
    messages.workoutStepMesgs ?? [];

  if (!session && records.length === 0 && lapMesgs.length === 0 && setMesgs.length === 0) {
    return {
      ok: false,
      errorCode: isTruncatedStream ? "CORRUPT_FIT_PAYLOAD" : "NO_WORKOUT_DATA_FOUND",
      message: "FIT file contains no decodable workout session, records, laps, or strength sets.",
    };
  }

  if (!session) {
    warnings.push("SYNTHESIZED_SESSION_FROM_RECORDS");
  }

  const sessionStartIso = toUtcIsoFromFitDate(session?.startTime);
  const recordSummary = summarizeRecordMessages(records, sessionStartIso);
  const laps = extractLaps(lapMesgs);
  const { structuredWorkout, workoutName } = extractStructuredWorkoutFromFit(
    laps,
    workoutMesgs,
    workoutStepMesgs,
  );
  const { sets: strengthSets, hasOlympicLift } = extractStrengthSets(setMesgs);

  const firstSetStartIso =
    toUtcIsoFromFitDate(setMesgs[0]?.startTime) ??
    toUtcIsoFromFitDate(setMesgs[0]?.timestamp);
  const lastSetEndIso = toUtcIsoFromFitDate(setMesgs[setMesgs.length - 1]?.timestamp);

  const startedAt =
    sessionStartIso ??
    recordSummary.firstRecordAt ??
    laps[0]?.started_at ??
    firstSetStartIso ??
    toUtcIsoFromFitDate(messages.fileIdMesgs?.[0]?.timeCreated);

  if (!startedAt) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "Unable to resolve canonical UTC start timestamp from FIT messages.",
    };
  }

  const startMs = new Date(startedAt).getTime();
  const rawElapsedSec =
    session?.totalElapsedTime ??
    (recordSummary.lastRecordAt
      ? Math.max(0, (new Date(recordSummary.lastRecordAt).getTime() - startMs) / 1000)
      : laps.reduce((acc, l) => acc + l.duration_sec, 0) ||
        setMesgs.reduce((acc, s) => acc + (s.duration ?? 0), 0));

  const elapsedDurationSec = Math.max(0, Math.round(rawElapsedSec));
  const rawMovingSec =
    session?.totalTimerTime ??
    (recordSummary.movingDuration_sec > 0
      ? recordSummary.movingDuration_sec
      : elapsedDurationSec);
  const movingDurationSec = Math.max(0, Math.round(rawMovingSec));

  const endedAt =
    toUtcIsoFromFitDate(session?.timestamp) ??
    recordSummary.lastRecordAt ??
    lastSetEndIso ??
    new Date(startMs + elapsedDurationSec * 1000).toISOString();

  const ensuredEndedAt =
    new Date(endedAt).getTime() >= startMs
      ? endedAt
      : new Date(startMs + elapsedDurationSec * 1000).toISOString();

  const sportRaw = session?.sport !== undefined ? String(session.sport) : null;
  const subSportRaw = session?.subSport !== undefined ? String(session.subSport) : null;
  const sportCategory = mapGarminSportToCategory(
    sportRaw,
    subSportRaw,
    hasOlympicLift,
    strengthSets.length > 0,
  );

  const { localDate, resolvedTimezone } = resolveLocalCalendarDate(
    startedAt,
    options.defaultTimezone ?? "UTC",
  );

  const distanceM =
    typeof session?.totalDistance === "number" && session.totalDistance >= 0
      ? Math.round(session.totalDistance * 100) / 100
      : recordSummary.maxDistance_m;

  const avgHrBpm =
    sanitizeHeartRateBpm(session?.avgHeartRate, 245) ?? recordSummary.avgHr_bpm;
  const maxHrBpm =
    sanitizeHeartRateBpm(session?.maxHeartRate, 255) ?? recordSummary.maxHr_bpm;

  if (avgHrBpm === null && maxHrBpm === null) {
    warnings.push("MISSING_HEART_RATE_CHANNEL");
  }

  const rawSessionAvgSpeed = session?.enhancedAvgSpeed ?? session?.avgSpeed;
  const avgSpeedMps =
    typeof rawSessionAvgSpeed === "number" && rawSessionAvgSpeed >= 0
      ? Math.round(rawSessionAvgSpeed * 1000) / 1000
      : movingDurationSec > 0 && distanceM > 0
        ? Math.round((distanceM / movingDurationSec) * 1000) / 1000
        : null;

  const rawSessionMaxSpeed = session?.enhancedMaxSpeed ?? session?.maxSpeed;
  const maxSpeedMps =
    typeof rawSessionMaxSpeed === "number" && rawSessionMaxSpeed >= 0
      ? Math.round(rawSessionMaxSpeed * 1000) / 1000
      : recordSummary.maxSpeed_mps;

  const rawCadence = session?.avgRunningCadence ?? session?.avgCadence;
  const avgCadenceSpm =
    typeof rawCadence === "number" && rawCadence >= 0 ? Math.round(rawCadence) : null;

  // Garmin FIT stepLength is in millimeters; convert to meters (`_m`)
  const avgStrideLengthM =
    typeof session?.avgStepLength === "number" && session.avgStepLength > 0
      ? Math.round((session.avgStepLength / 1000) * 100) / 100
      : null;

  const avgVertOscMm =
    typeof session?.avgVerticalOscillation === "number" &&
    session.avgVerticalOscillation >= 0
      ? Math.round(session.avgVerticalOscillation * 100) / 100
      : null;

  const avgGctMs =
    typeof session?.avgStanceTime === "number" && session.avgStanceTime >= 0
      ? Math.round(session.avgStanceTime)
      : null;

  const hrZoneSeconds = computeHrZoneSecondsFromStream(
    recordSummary.offsetsSec,
    recordSummary.hrSeries,
    options.athleteMaxHr_bpm ?? maxHrBpm ?? 190,
  );

  const totalVolumeLoadKg = computeSessionVolumeLoadKg(
    strengthSets.map((s) => ({
      setType: s.set_type,
      repetitions: s.repetitions,
      weight_kg: s.weight_kg,
    })),
  );
  const totalReps = strengthSets.reduce((sum, s) => sum + s.repetitions, 0);
  const sourceFileHash = await computeBytesSha256Hex(bytes);

  const candidateDto = {
    source_file_hash: sourceFileHash,
    source_format: "fit" as const,
    parser_version: PARSER_ENGINE_VERSION,
    title:
      typeof session?.sportProfileName === "string" &&
      session.sportProfileName.trim().length > 0
        ? session.sportProfileName.trim().slice(0, 160)
        : workoutName,
    sport_category: sportCategory,
    garmin_sport_raw: sportRaw,
    garmin_sub_sport_raw: subSportRaw,
    started_at: startedAt,
    ended_at: ensuredEndedAt,
    local_date: localDate,
    timezone_iana: resolvedTimezone,
    elapsed_duration_sec: elapsedDurationSec,
    moving_duration_sec: movingDurationSec,
    distance_m: distanceM,
    elevation_gain_m:
      typeof session?.totalAscent === "number" && session.totalAscent >= 0
        ? session.totalAscent
        : recordSummary.elevationGain_m,
    elevation_loss_m:
      typeof session?.totalDescent === "number" && session.totalDescent >= 0
        ? session.totalDescent
        : recordSummary.elevationLoss_m,
    avg_hr_bpm: avgHrBpm,
    max_hr_bpm: maxHrBpm,
    avg_speed_mps: avgSpeedMps,
    max_speed_mps: maxSpeedMps,
    avg_cadence_spm: avgCadenceSpm,
    avg_stride_length_m: avgStrideLengthM,
    avg_vertical_oscillation_mm: avgVertOscMm,
    avg_ground_contact_time_ms: avgGctMs,
    avg_power_watts:
      typeof session?.avgPower === "number" && session.avgPower >= 0
        ? Math.round(session.avgPower)
        : null,
    normalized_power_watts:
      typeof session?.normalizedPower === "number" && session.normalizedPower >= 0
        ? Math.round(session.normalizedPower)
        : null,
    kilocalories:
      typeof session?.totalCalories === "number" && session.totalCalories >= 0
        ? Math.round(session.totalCalories)
        : null,
    training_effect_aerobic:
      typeof session?.totalTrainingEffect === "number" &&
      session.totalTrainingEffect >= 0 &&
      session.totalTrainingEffect <= 5
        ? Math.round(session.totalTrainingEffect * 10) / 10
        : null,
    training_effect_anaerobic:
      typeof session?.totalAnaerobicTrainingEffect === "number" &&
      session.totalAnaerobicTrainingEffect >= 0 &&
      session.totalAnaerobicTrainingEffect <= 5
        ? Math.round(session.totalAnaerobicTrainingEffect * 10) / 10
        : null,
    total_volume_load_kg: totalVolumeLoadKg,
    total_sets: strengthSets.length,
    total_reps: totalReps,
    hr_zone_seconds: hrZoneSeconds,
    route_polyline: encodeGooglePolyline(recordSummary.gpsCoords),
    laps,
    strength_sets: strengthSets,
    streams: recordSummary.streams,
    structured_workout: structuredWorkout,
  };

  const validated = ParsedWorkoutDtoSchema.safeParse(candidateDto);
  if (!validated.success) {
    return {
      ok: false,
      errorCode: "SCHEMA_VALIDATION_FAILED",
      message: validated.error.issues[0]?.message ?? "Decoded FIT workout failed DTO validation.",
    };
  }

  return {
    ok: true,
    workout: validated.data,
    warnings,
  };
}
