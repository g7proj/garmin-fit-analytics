import { z } from "zod";
import {
  HrZoneSecondsSchema,
  SetTypeSchema,
  SourceFormatSchema,
  SportCategorySchema,
} from "@/domain/types/common";

export const PARSER_ENGINE_VERSION = "1.0.0";

export const IngestionWarningSchema = z.enum([
  "TRUNCATED_FIT_RECOVERED",
  "SYNTHESIZED_SESSION_FROM_RECORDS",
  "MISSING_HEART_RATE_CHANNEL",
  "SKIPPED_UNSUPPORTED_ARCHIVE_ENTRY",
  "DUPLICATE_HASH_IN_ARCHIVE_SKIPPED",
]);
export type IngestionWarningCode = z.infer<typeof IngestionWarningSchema>;

export const IngestionErrorCodeSchema = z.enum([
  "PAYLOAD_TOO_LARGE",
  "EMPTY_PAYLOAD",
  "UNSUPPORTED_FORMAT",
  "INVALID_FIT_HEADER",
  "CORRUPT_FIT_PAYLOAD",
  "NO_WORKOUT_DATA_FOUND",
  "XXE_OR_DOCTYPE_PROHIBITED",
  "MALFORMED_XML",
  "ZIP_PATH_TRAVERSAL",
  "ZIP_TOO_MANY_ENTRIES",
  "ZIP_BOMB_RATIO_EXCEEDED",
  "ZIP_UNCOMPRESSED_LIMIT_EXCEEDED",
  "CORRUPT_ZIP_ARCHIVE",
  "SCHEMA_VALIDATION_FAILED",
]);
export type IngestionErrorCode = z.infer<typeof IngestionErrorCodeSchema>;

export const LapIntensitySchema = z.enum([
  "warmup",
  "active",
  "rest",
  "recovery",
  "cooldown",
  "other",
]);
export type LapIntensity = z.infer<typeof LapIntensitySchema>;

export const StructuredWorkoutSourceSchema = z.enum([
  "fit_workout_steps",
  "garmin_typed_splits",
  "garmin_step_details",
]);
export type StructuredWorkoutSource = z.infer<typeof StructuredWorkoutSourceSchema>;

export const StructuredWorkoutTargetTypeSchema = z.enum([
  "pace",
  "heart_rate",
  "power",
  "cadence",
  "open",
]);
export type StructuredWorkoutTargetType = z.infer<
  typeof StructuredWorkoutTargetTypeSchema
>;

export const StructuredWorkoutStepSchema = z
  .object({
    step_index: z.number().int().nonnegative(),
    wkt_step_index: z.number().int().nonnegative().nullable().optional(),
    step_name: z.string().trim().max(120).nullable().optional(),
    intensity_type: LapIntensitySchema,
    duration_sec: z.number().nonnegative(),
    distance_m: z.number().nonnegative(),
    avg_speed_mps: z.number().nonnegative().nullable().optional(),
    avg_hr_bpm: z.number().int().min(20).max(245).nullable().optional(),
    max_hr_bpm: z.number().int().min(20).max(255).nullable().optional(),
    target_type: StructuredWorkoutTargetTypeSchema.nullable().optional(),
    target_pace_low_sec_per_km: z
      .number()
      .int()
      .min(90)
      .max(1800)
      .nullable()
      .optional(),
    target_pace_high_sec_per_km: z
      .number()
      .int()
      .min(90)
      .max(1800)
      .nullable()
      .optional(),
    target_hr_low_bpm: z.number().int().min(40).max(240).nullable().optional(),
    target_hr_high_bpm: z.number().int().min(40).max(240).nullable().optional(),
    planned_duration_sec: z.number().nonnegative().nullable().optional(),
    planned_distance_m: z.number().nonnegative().nullable().optional(),
  })
  .strict();
export type StructuredWorkoutStepDto = z.infer<typeof StructuredWorkoutStepSchema>;

export const StructuredWorkoutDtoSchema = z
  .object({
    workout_name: z.string().trim().max(160).nullable().optional(),
    source: StructuredWorkoutSourceSchema,
    steps: z.array(StructuredWorkoutStepSchema).min(1).max(250),
  })
  .strict();
export type StructuredWorkoutDto = z.infer<typeof StructuredWorkoutDtoSchema>;

export const ParsedLapDtoSchema = z
  .object({
    lap_index: z.number().int().nonnegative(),
    started_at: z.string().datetime(),
    duration_sec: z.number().nonnegative(),
    distance_m: z.number().nonnegative(),
    avg_speed_mps: z.number().nonnegative().nullable(),
    avg_hr_bpm: z.number().int().min(20).max(245).nullable(),
    max_hr_bpm: z.number().int().min(20).max(255).nullable(),
    avg_cadence_spm: z.number().int().nonnegative().nullable(),
    avg_power_watts: z.number().int().nonnegative().nullable(),
    elevation_gain_m: z.number().nonnegative().nullable(),
    intensity_type: LapIntensitySchema,
    wkt_step_index: z.number().int().nonnegative().nullable().optional(),
  })
  .strict();
export type ParsedLapDto = z.infer<typeof ParsedLapDtoSchema>;

export const ParsedStrengthSetDtoSchema = z
  .object({
    set_order: z.number().int().min(1),
    set_type: SetTypeSchema,
    exercise_slug: z.string().min(1).max(120),
    garmin_category_id: z.number().int().nullable(),
    garmin_subcategory_id: z.number().int().nullable(),
    garmin_exercise_name_raw: z.string().nullable(),
    repetitions: z.number().int().min(0).max(1000),
    weight_kg: z.number().min(0).max(1500),
    is_bodyweight_plus_load: z.boolean(),
    active_duration_sec: z.number().nonnegative().nullable(),
    rest_duration_sec: z.number().nonnegative().nullable(),
    estimated_1rm_kg: z.number().nonnegative().nullable(),
  })
  .strict();
export type ParsedStrengthSetDto = z.infer<typeof ParsedStrengthSetDtoSchema>;

export const ParsedWorkoutStreamsDtoSchema = z
  .object({
    sample_count: z.number().int().nonnegative(),
    offset_sec: z.array(z.number().int().nonnegative()),
    hr_bpm: z.array(z.number().int()).nullable(),
    speed_mps: z.array(z.number()).nullable(),
    cadence_spm: z.array(z.number().int()).nullable(),
    power_watts: z.array(z.number().int()).nullable(),
    altitude_m: z.array(z.number()).nullable(),
  })
  .strict();
export type ParsedWorkoutStreamsDto = z.infer<typeof ParsedWorkoutStreamsDtoSchema>;

export const ParsedWorkoutDtoSchema = z
  .object({
    source_file_hash: z.string().length(64),
    source_format: SourceFormatSchema,
    parser_version: z.string().min(1),
    title: z.string().max(160).nullable(),
    sport_category: SportCategorySchema,
    garmin_sport_raw: z.string().nullable(),
    garmin_sub_sport_raw: z.string().nullable(),
    started_at: z.string().datetime(),
    ended_at: z.string().datetime(),
    local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    timezone_iana: z.string().min(1),
    elapsed_duration_sec: z.number().int().nonnegative(),
    moving_duration_sec: z.number().int().nonnegative(),
    distance_m: z.number().nonnegative(),
    elevation_gain_m: z.number().nonnegative().nullable(),
    elevation_loss_m: z.number().nonnegative().nullable(),
    avg_hr_bpm: z.number().int().min(20).max(245).nullable(),
    max_hr_bpm: z.number().int().min(20).max(255).nullable(),
    avg_speed_mps: z.number().nonnegative().nullable(),
    max_speed_mps: z.number().nonnegative().nullable(),
    avg_cadence_spm: z.number().int().nonnegative().nullable(),
    avg_stride_length_m: z.number().nonnegative().nullable(),
    avg_vertical_oscillation_mm: z.number().nonnegative().nullable(),
    avg_ground_contact_time_ms: z.number().int().nonnegative().nullable(),
    avg_power_watts: z.number().int().nonnegative().nullable(),
    normalized_power_watts: z.number().int().nonnegative().nullable(),
    kilocalories: z.number().int().nonnegative().nullable(),
    training_effect_aerobic: z.number().min(0).max(5).nullable(),
    training_effect_anaerobic: z.number().min(0).max(5).nullable(),
    total_volume_load_kg: z.number().nonnegative(),
    total_sets: z.number().int().nonnegative(),
    total_reps: z.number().int().nonnegative(),
    hr_zone_seconds: HrZoneSecondsSchema,
    route_polyline: z.string().nullable(),
    laps: z.array(ParsedLapDtoSchema),
    strength_sets: z.array(ParsedStrengthSetDtoSchema),
    streams: ParsedWorkoutStreamsDtoSchema.nullable(),
    structured_workout: StructuredWorkoutDtoSchema.nullable().optional(),
  })
  .strict();
export type ParsedWorkoutDto = z.infer<typeof ParsedWorkoutDtoSchema>;

export interface WorkoutParserOptions {
  readonly defaultTimezone?: string;
  readonly athleteMaxHr_bpm?: number;
  readonly maxWorkoutBytes?: number;
  readonly maxArchiveBytes?: number;
}

export type SingleWorkoutParseResult =
  | {
      readonly ok: true;
      readonly workout: ParsedWorkoutDto;
      readonly warnings: readonly IngestionWarningCode[];
    }
  | {
      readonly ok: false;
      readonly errorCode: IngestionErrorCode;
      readonly message: string;
    };

export interface BatchEntryOutcome {
  readonly entryName: string;
  readonly result: SingleWorkoutParseResult;
}

export type BatchWorkoutParseResult =
  | {
      readonly ok: true;
      readonly entries: readonly BatchEntryOutcome[];
      readonly warnings: readonly IngestionWarningCode[];
    }
  | {
      readonly ok: false;
      readonly errorCode: IngestionErrorCode;
      readonly message: string;
    };

/**
 * Computes a deterministic 64-character lowercase SHA-256 hex digest for raw file bytes.
 */
export async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Formats a UTC instant into a `YYYY-MM-DD` local calendar date in the target IANA timezone.
 * Falls back cleanly to `"UTC"` if an unrecognized timezone identifier is supplied.
 */
export function resolveLocalCalendarDate(
  utcIso: string,
  timezoneIana: string,
): { localDate: string; resolvedTimezone: string } {
  const date = new Date(utcIso);
  let targetTz = timezoneIana.trim() || "UTC";

  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: targetTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return {
      localDate: formatter.format(date),
      resolvedTimezone: targetTz,
    };
  } catch {
    targetTz = "UTC";
    return {
      localDate: date.toISOString().slice(0, 10),
      resolvedTimezone: targetTz,
    };
  }
}

/**
 * Clamps physiological heart rate readings to plausible human bounds (20..245 bpm for avg, 20..255 for max).
 */
export function sanitizeHeartRateBpm(
  value: number | null | undefined,
  upperBound: 245 | 255 = 245,
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  if (rounded < 20 || rounded > upperBound) {
    return null;
  }
  return rounded;
}
