/**
 * Hardened `.tcx` (Garmin Training Center XML) and `.gpx` (GPS Exchange Format) decoders.
 * Disables XML entity processing completely and rejects DOCTYPE/ENTITY declarations (OWASP XXE defense).
 */

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { mapGarminSportToCategory } from "@/domain/ingestion/exercise-normalizer";
import {
  computeHrZoneSecondsFromStream,
  downsampleEvenly,
  encodeGooglePolyline,
  haversineDistanceMeters,
  type LatLngTuple,
  toDenseStreamChannel,
} from "@/domain/ingestion/polyline";
import {
  computeBytesSha256Hex,
  type IngestionWarningCode,
  PARSER_ENGINE_VERSION,
  type ParsedLapDto,
  ParsedWorkoutDtoSchema,
  resolveLocalCalendarDate,
  type SingleWorkoutParseResult,
  sanitizeHeartRateBpm,
  type WorkoutParserOptions,
} from "@/domain/ingestion/workout-dto";

const DEFAULT_MAX_WORKOUT_BYTES = 26_214_400;
const DOCTYPE_OR_ENTITY_PATTERN = /<!\s*(DOCTYPE|ENTITY)\b/i;

const SAFE_XML_PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  processEntities: false,
  parseTagValue: true,
  parseAttributeValue: true,
  trimValues: true,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim().length > 0) {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toIsoTimestamp(val: unknown): string | null {
  if (typeof val !== "string" || val.trim().length === 0) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function validateAndParseSafeXml(
  bytes: Uint8Array,
  maxBytes: number,
):
  | { ok: true; doc: Record<string, unknown> }
  | { ok: false; errorCode: "EMPTY_PAYLOAD" | "PAYLOAD_TOO_LARGE" | "XXE_OR_DOCTYPE_PROHIBITED" | "MALFORMED_XML"; message: string } {
  if (bytes.byteLength === 0) {
    return { ok: false, errorCode: "EMPTY_PAYLOAD", message: "Uploaded XML file is empty." };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `XML file exceeds maximum allowed size of ${maxBytes} bytes.`,
    };
  }

  const xmlText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (DOCTYPE_OR_ENTITY_PATTERN.test(xmlText)) {
    return {
      ok: false,
      errorCode: "XXE_OR_DOCTYPE_PROHIBITED",
      message: "XML DOCTYPE and ENTITY declarations are prohibited for security.",
    };
  }

  const validation = XMLValidator.validate(xmlText);
  if (validation !== true) {
    return {
      ok: false,
      errorCode: "MALFORMED_XML",
      message: `Malformed XML syntax at line ${validation.err.line}.`,
    };
  }

  const parsed: unknown = SAFE_XML_PARSER.parse(xmlText);
  const doc = asRecord(parsed);
  if (!doc) {
    return { ok: false, errorCode: "MALFORMED_XML", message: "Empty XML document root." };
  }

  return { ok: true, doc };
}

/**
 * Decodes a Garmin Training Center `.tcx` XML workout file.
 */
export async function parseTcxWorkoutBytes(
  bytes: Uint8Array,
  options: WorkoutParserOptions = {},
): Promise<SingleWorkoutParseResult> {
  const xmlCheck = validateAndParseSafeXml(
    bytes,
    options.maxWorkoutBytes ?? DEFAULT_MAX_WORKOUT_BYTES,
  );
  if (!xmlCheck.ok) {
    return xmlCheck;
  }

  const root = asRecord(xmlCheck.doc["TrainingCenterDatabase"]);
  const activitiesNode = asRecord(root?.["Activities"]);
  const activity = asArray(activitiesNode?.["Activity"])[0];
  const activityObj = asRecord(activity);

  if (!activityObj) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "TCX document does not contain any <Activity> element.",
    };
  }

  const sportAttr = typeof activityObj["@_Sport"] === "string" ? activityObj["@_Sport"] : null;
  const rawLaps = asArray(activityObj["Lap"]);
  if (rawLaps.length === 0) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "TCX activity contains zero <Lap> elements.",
    };
  }

  const laps: ParsedLapDto[] = [];
  const gpsCoords: LatLngTuple[] = [];
  const sampleRows: {
    offsetSec: number;
    hr: number | null;
    speed: number | null;
    cadence: number | null;
    power: number | null;
    altitude: number | null;
  }[] = [];

  let workoutStartIso: string | null = null;
  let lastTrackIso: string | null = null;
  let totalLapDurationSec = 0;
  let totalLapDistanceM = 0;
  let totalCalories = 0;
  let hrSum = 0;
  let hrCount = 0;
  let maxHr = 0;
  let maxSpeed = 0;
  let hasSpeed = false;
  let elevGain = 0;
  let elevLoss = 0;
  let prevAltitude: number | null = null;
  let hasAltitude = false;

  for (const rawLap of rawLaps) {
    const lapObj = asRecord(rawLap);
    if (!lapObj) continue;

    const parsedLapStart = toIsoTimestamp(lapObj["@_StartTime"]);
    const lapStartIso: string =
      parsedLapStart ?? workoutStartIso ?? new Date(0).toISOString();
    if (workoutStartIso === null) {
      workoutStartIso = lapStartIso;
    }
    const originMs = new Date(workoutStartIso).getTime();

    const lapDurationSec = Math.max(0, asFiniteNumber(lapObj["TotalTimeSeconds"]) ?? 0);
    const lapDistanceM = Math.max(0, asFiniteNumber(lapObj["DistanceMeters"]) ?? 0);
    const lapCalories = Math.max(0, Math.round(asFiniteNumber(lapObj["Calories"]) ?? 0));
    totalLapDurationSec += lapDurationSec;
    totalLapDistanceM += lapDistanceM;
    totalCalories += lapCalories;

    const avgHrNode = asRecord(lapObj["AverageHeartRateBpm"]);
    const maxHrNode = asRecord(lapObj["MaximumHeartRateBpm"]);
    const lapAvgHr = sanitizeHeartRateBpm(asFiniteNumber(avgHrNode?.["Value"]), 245);
    const lapMaxHr = sanitizeHeartRateBpm(asFiniteNumber(maxHrNode?.["Value"]), 255);
    if (lapMaxHr !== null && lapMaxHr > maxHr) maxHr = lapMaxHr;

    const lapMaxSpeed = asFiniteNumber(lapObj["MaximumSpeed"]);
    if (lapMaxSpeed !== null && lapMaxSpeed >= 0) {
      hasSpeed = true;
      if (lapMaxSpeed > maxSpeed) maxSpeed = lapMaxSpeed;
    }

    laps.push({
      lap_index: laps.length,
      started_at: lapStartIso,
      duration_sec: Math.round(lapDurationSec * 100) / 100,
      distance_m: Math.round(lapDistanceM * 100) / 100,
      avg_speed_mps:
        lapDurationSec > 0 && lapDistanceM > 0
          ? Math.round((lapDistanceM / lapDurationSec) * 1000) / 1000
          : null,
      avg_hr_bpm: lapAvgHr,
      max_hr_bpm: lapMaxHr,
      avg_cadence_spm:
        asFiniteNumber(lapObj["Cadence"]) !== null
          ? Math.round(Number(asFiniteNumber(lapObj["Cadence"])))
          : null,
      avg_power_watts: null,
      elevation_gain_m: null,
      intensity_type:
        String(lapObj["Intensity"] ?? "Active").toLowerCase() === "resting"
          ? "rest"
          : "active",
    });

    for (const track of asArray(lapObj["Track"])) {
      const trackObj = asRecord(track);
      for (const tp of asArray(trackObj?.["Trackpoint"])) {
        const tpObj = asRecord(tp);
        if (!tpObj) continue;
        const tpIso = toIsoTimestamp(tpObj["Time"]);
        if (!tpIso) continue;
        lastTrackIso = tpIso;

        const pos = asRecord(tpObj["Position"]);
        const lat = asFiniteNumber(pos?.["LatitudeDegrees"]);
        const lng = asFiniteNumber(pos?.["LongitudeDegrees"]);
        if (lat !== null && lng !== null) {
          gpsCoords.push([lat, lng]);
        }

        const alt = asFiniteNumber(tpObj["AltitudeMeters"]);
        if (alt !== null) {
          hasAltitude = true;
          if (prevAltitude !== null) {
            const diff = alt - prevAltitude;
            if (diff > 0) elevGain += diff;
            else if (diff < 0) elevLoss += Math.abs(diff);
          }
          prevAltitude = alt;
        }

        const tpHrNode = asRecord(tpObj["HeartRateBpm"]);
        const hr = sanitizeHeartRateBpm(asFiniteNumber(tpHrNode?.["Value"]), 245);
        if (hr !== null) {
          hrSum += hr;
          hrCount += 1;
          if (hr > maxHr) maxHr = hr;
        }

        const extensions = asRecord(tpObj["Extensions"]);
        const tpx = asRecord(extensions?.["TPX"]);
        const speed = asFiniteNumber(tpx?.["Speed"]);
        if (speed !== null && speed >= 0) {
          hasSpeed = true;
          if (speed > maxSpeed) maxSpeed = speed;
        }
        const watts = asFiniteNumber(tpx?.["Watts"]);
        const cad = asFiniteNumber(tpObj["Cadence"]) ?? asFiniteNumber(tpx?.["RunCadence"]);

        const offsetSec = Math.max(0, Math.round((new Date(tpIso).getTime() - originMs) / 1000));
        sampleRows.push({
          offsetSec,
          hr,
          speed: speed !== null && speed >= 0 ? Math.round(speed * 1000) / 1000 : null,
          cadence: cad !== null && cad >= 0 ? Math.round(cad) : null,
          power: watts !== null && watts >= 0 ? Math.round(watts) : null,
          altitude: alt !== null ? Math.round(alt * 10) / 10 : null,
        });
      }
    }
  }

  if (!workoutStartIso) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "TCX activity lacks valid start timestamps.",
    };
  }

  const startMs = new Date(workoutStartIso).getTime();
  const movingDurationSec = Math.round(totalLapDurationSec);
  const endedAt =
    lastTrackIso && new Date(lastTrackIso).getTime() >= startMs
      ? lastTrackIso
      : new Date(startMs + movingDurationSec * 1000).toISOString();
  const elapsedDurationSec = Math.max(
    movingDurationSec,
    Math.round((new Date(endedAt).getTime() - startMs) / 1000),
  );

  const avgHrBpm =
    hrCount > 0
      ? sanitizeHeartRateBpm(hrSum / hrCount, 245)
      : laps.find((l) => l.avg_hr_bpm !== null)?.avg_hr_bpm ?? null;
  const maxHrBpm = maxHr > 0 ? sanitizeHeartRateBpm(maxHr, 255) : null;

  const warnings: IngestionWarningCode[] = [];
  if (avgHrBpm === null && maxHrBpm === null) {
    warnings.push("MISSING_HEART_RATE_CHANNEL");
  }

  const { localDate, resolvedTimezone } = resolveLocalCalendarDate(
    workoutStartIso,
    options.defaultTimezone ?? "UTC",
  );

  const sampled = downsampleEvenly(sampleRows, 600);
  const streams =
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

  const distanceM = Math.round(totalLapDistanceM * 100) / 100;
  const validated = ParsedWorkoutDtoSchema.parse({
    source_file_hash: await computeBytesSha256Hex(bytes),
    source_format: "tcx",
    parser_version: PARSER_ENGINE_VERSION,
    title: typeof activityObj["Notes"] === "string" ? activityObj["Notes"].slice(0, 160) : null,
    sport_category: mapGarminSportToCategory(sportAttr, null),
    garmin_sport_raw: sportAttr,
    garmin_sub_sport_raw: null,
    started_at: workoutStartIso,
    ended_at: endedAt,
    local_date: localDate,
    timezone_iana: resolvedTimezone,
    elapsed_duration_sec: elapsedDurationSec,
    moving_duration_sec: movingDurationSec,
    distance_m: distanceM,
    elevation_gain_m: hasAltitude ? Math.round(elevGain * 100) / 100 : null,
    elevation_loss_m: hasAltitude ? Math.round(elevLoss * 100) / 100 : null,
    avg_hr_bpm: avgHrBpm,
    max_hr_bpm: maxHrBpm,
    avg_speed_mps:
      movingDurationSec > 0 && distanceM > 0
        ? Math.round((distanceM / movingDurationSec) * 1000) / 1000
        : null,
    max_speed_mps: hasSpeed ? Math.round(maxSpeed * 1000) / 1000 : null,
    avg_cadence_spm: null,
    avg_stride_length_m: null,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: totalCalories > 0 ? totalCalories : null,
    training_effect_aerobic: null,
    training_effect_anaerobic: null,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: computeHrZoneSecondsFromStream(
      sampleRows.map((s) => s.offsetSec),
      sampleRows.map((s) => s.hr),
      options.athleteMaxHr_bpm ?? maxHrBpm ?? 190,
    ),
    route_polyline: encodeGooglePolyline(gpsCoords),
    laps,
    strength_sets: [],
    streams,
  });

  return { ok: true, workout: validated, warnings };
}

/**
 * Decodes a Garmin / standard `.gpx` GPS track file (including Garmin TrackPointExtension v1/v2 HR & cadence).
 */
export async function parseGpxWorkoutBytes(
  bytes: Uint8Array,
  options: WorkoutParserOptions = {},
): Promise<SingleWorkoutParseResult> {
  const xmlCheck = validateAndParseSafeXml(
    bytes,
    options.maxWorkoutBytes ?? DEFAULT_MAX_WORKOUT_BYTES,
  );
  if (!xmlCheck.ok) {
    return xmlCheck;
  }

  const gpxRoot = asRecord(xmlCheck.doc["gpx"]);
  const trk = asRecord(asArray(gpxRoot?.["trk"])[0]);
  if (!trk) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "GPX document does not contain any <trk> track.",
    };
  }

  const title = typeof trk["name"] === "string" ? trk["name"].slice(0, 160) : null;
  const sportRaw = typeof trk["type"] === "string" ? trk["type"] : "running";

  const gpsCoords: LatLngTuple[] = [];
  const sampleRows: {
    offsetSec: number;
    hr: number | null;
    speed: number | null;
    cadence: number | null;
    altitude: number | null;
  }[] = [];

  let firstIso: string | null = null;
  let lastIso: string | null = null;
  let originMs: number | null = null;
  let prevCoord: LatLngTuple | null = null;
  let prevTsMs: number | null = null;
  let prevAlt: number | null = null;
  let cumulativeDistM = 0;
  let movingSec = 0;
  let elevGain = 0;
  let elevLoss = 0;
  let hasAltitude = false;
  let hrSum = 0;
  let hrCount = 0;
  let maxHr = 0;
  let maxSpeed = 0;

  for (const seg of asArray(trk["trkseg"])) {
    const segObj = asRecord(seg);
    for (const pt of asArray(segObj?.["trkpt"])) {
      const ptObj = asRecord(pt);
      if (!ptObj) continue;

      const lat = asFiniteNumber(ptObj["@_lat"]);
      const lng = asFiniteNumber(ptObj["@_lon"]);
      const iso = toIsoTimestamp(ptObj["time"]);
      if (lat === null || lng === null || !iso) continue;

      const tsMs = new Date(iso).getTime();
      if (firstIso === null) firstIso = iso;
      lastIso = iso;
      if (originMs === null) originMs = tsMs;

      const currentCoord: LatLngTuple = [lat, lng];
      gpsCoords.push(currentCoord);

      let instSpeed: number | null = null;
      if (prevCoord !== null && prevTsMs !== null) {
        const stepDist = haversineDistanceMeters(prevCoord, currentCoord);
        const dtSec = (tsMs - prevTsMs) / 1000;
        cumulativeDistM += stepDist;
        if (dtSec > 0 && dtSec <= 30) {
          movingSec += dtSec;
          instSpeed = Math.round((stepDist / dtSec) * 1000) / 1000;
          if (instSpeed > maxSpeed) maxSpeed = instSpeed;
        }
      }
      prevCoord = currentCoord;
      prevTsMs = tsMs;

      const alt = asFiniteNumber(ptObj["ele"]);
      if (alt !== null) {
        hasAltitude = true;
        if (prevAlt !== null) {
          const diff = alt - prevAlt;
          if (diff > 0) elevGain += diff;
          else if (diff < 0) elevLoss += Math.abs(diff);
        }
        prevAlt = alt;
      }

      const ext = asRecord(ptObj["extensions"]);
      const tpe = asRecord(ext?.["TrackPointExtension"]);
      const hr = sanitizeHeartRateBpm(asFiniteNumber(tpe?.["hr"]), 245);
      if (hr !== null) {
        hrSum += hr;
        hrCount += 1;
        if (hr > maxHr) maxHr = hr;
      }
      const cad = asFiniteNumber(tpe?.["cad"]);

      sampleRows.push({
        offsetSec: Math.max(0, Math.round((tsMs - originMs) / 1000)),
        hr,
        speed: instSpeed,
        cadence: cad !== null && cad >= 0 ? Math.round(cad) : null,
        altitude: alt !== null ? Math.round(alt * 10) / 10 : null,
      });
    }
  }

  if (!firstIso || !lastIso) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "GPX track contains zero timestamped <trkpt> points.",
    };
  }

  const elapsedSec = Math.max(
    0,
    Math.round((new Date(lastIso).getTime() - new Date(firstIso).getTime()) / 1000),
  );
  const finalMovingSec = movingSec > 0 ? Math.round(movingSec) : elapsedSec;
  const distanceM = Math.round(cumulativeDistM * 100) / 100;
  const avgHrBpm = hrCount > 0 ? sanitizeHeartRateBpm(hrSum / hrCount, 245) : null;
  const maxHrBpm = maxHr > 0 ? sanitizeHeartRateBpm(maxHr, 255) : null;

  const warnings: IngestionWarningCode[] = [];
  if (avgHrBpm === null && maxHrBpm === null) {
    warnings.push("MISSING_HEART_RATE_CHANNEL");
  }

  const { localDate, resolvedTimezone } = resolveLocalCalendarDate(
    firstIso,
    options.defaultTimezone ?? "UTC",
  );

  const sampled = downsampleEvenly(sampleRows, 600);
  const validated = ParsedWorkoutDtoSchema.parse({
    source_file_hash: await computeBytesSha256Hex(bytes),
    source_format: "gpx",
    parser_version: PARSER_ENGINE_VERSION,
    title,
    sport_category: mapGarminSportToCategory(sportRaw, null),
    garmin_sport_raw: sportRaw,
    garmin_sub_sport_raw: null,
    started_at: firstIso,
    ended_at: lastIso,
    local_date: localDate,
    timezone_iana: resolvedTimezone,
    elapsed_duration_sec: elapsedSec,
    moving_duration_sec: finalMovingSec,
    distance_m: distanceM,
    elevation_gain_m: hasAltitude ? Math.round(elevGain * 100) / 100 : null,
    elevation_loss_m: hasAltitude ? Math.round(elevLoss * 100) / 100 : null,
    avg_hr_bpm: avgHrBpm,
    max_hr_bpm: maxHrBpm,
    avg_speed_mps:
      finalMovingSec > 0 && distanceM > 0
        ? Math.round((distanceM / finalMovingSec) * 1000) / 1000
        : null,
    max_speed_mps: maxSpeed > 0 ? maxSpeed : null,
    avg_cadence_spm: null,
    avg_stride_length_m: null,
    avg_vertical_oscillation_mm: null,
    avg_ground_contact_time_ms: null,
    avg_power_watts: null,
    normalized_power_watts: null,
    kilocalories: null,
    training_effect_aerobic: null,
    training_effect_anaerobic: null,
    total_volume_load_kg: 0,
    total_sets: 0,
    total_reps: 0,
    hr_zone_seconds: computeHrZoneSecondsFromStream(
      sampleRows.map((s) => s.offsetSec),
      sampleRows.map((s) => s.hr),
      options.athleteMaxHr_bpm ?? maxHrBpm ?? 190,
    ),
    route_polyline: encodeGooglePolyline(gpsCoords),
    laps: [],
    strength_sets: [],
    streams:
      sampled.length > 0
        ? {
            sample_count: sampled.length,
            offset_sec: sampled.map((s) => s.offsetSec),
            hr_bpm: toDenseStreamChannel(sampled.map((s) => s.hr)),
            speed_mps: toDenseStreamChannel(sampled.map((s) => s.speed)),
            cadence_spm: toDenseStreamChannel(sampled.map((s) => s.cadence)),
            power_watts: null,
            altitude_m: toDenseStreamChannel(sampled.map((s) => s.altitude)),
          }
        : null,
  });

  return { ok: true, workout: validated, warnings };
}
