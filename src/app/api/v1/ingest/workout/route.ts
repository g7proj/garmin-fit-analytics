import { NextResponse } from "next/server";
import { z } from "zod";
import { computeBanisterTrimp } from "@/domain/analytics/workload";
import { ingestWorkoutUpload } from "@/domain/ingestion/workout-dispatcher";
import {
  type StructuredWorkoutDto,
  StructuredWorkoutDtoSchema,
} from "@/domain/ingestion/workout-dto";
import { getRuntimeEnv } from "@/server/config/env";
import { createRlsServerClient } from "@/server/supabase/server";

const OptionalWeatherSchema = z
  .object({
    weather_temp_c: z.number().min(-60).max(65).nullable().optional(),
    weather_humidity_pct: z.number().int().min(0).max(100).nullable().optional(),
    weather_wind_mps: z.number().min(0).max(100).nullable().optional(),
    weather_condition: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

const GENERIC_TITLES = new Set([
  "",
  "running",
  "corsa",
  "treadmill running",
  "treadmill_running",
  "trail running",
  "trail_running",
  "strength",
  "forza",
  "workout",
  "allenamento",
  "other",
]);

function isGenericWorkoutTitle(title: string | null | undefined): boolean {
  if (!title) return true;
  return GENERIC_TITLES.has(title.trim().toLowerCase());
}

function countTargets(sw: StructuredWorkoutDto | null | undefined): number {
  if (!sw) return 0;
  return sw.steps.filter(
    (s) =>
      (s.target_pace_low_sec_per_km !== null &&
        s.target_pace_low_sec_per_km !== undefined) ||
      (s.target_hr_low_bpm !== null && s.target_hr_low_bpm !== undefined),
  ).length;
}

function mergeStructuredWorkouts(
  fitSw: StructuredWorkoutDto | null | undefined,
  connectSw: StructuredWorkoutDto | null,
  fallbackName: string | null,
): StructuredWorkoutDto | null {
  const chosen = !fitSw
    ? connectSw
    : !connectSw
      ? fitSw
      : countTargets(fitSw) > countTargets(connectSw)
        ? fitSw
        : connectSw;
  if (!chosen) return null;
  const resolvedName =
    chosen.workout_name ?? connectSw?.workout_name ?? fitSw?.workout_name ?? fallbackName;
  return {
    ...chosen,
    workout_name: resolvedName,
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: { code: "AUTH_BACKEND_UNCONFIGURED", message: "Database client is not configured." } },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
      { status: 401 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_MULTIPART", message: "Expected multipart/form-data upload." } },
      { status: 400 },
    );
  }

  const fileField = formData.get("file");
  if (!(fileField instanceof File)) {
    return NextResponse.json(
      { error: { code: "MISSING_FILE", message: "Multipart field 'file' is required." } },
      { status: 400 },
    );
  }

  const env = getRuntimeEnv();
  const isArchive = fileField.name.toLowerCase().endsWith(".zip");
  const sizeCap = isArchive
    ? env.MAX_ARCHIVE_UPLOAD_BYTES
    : env.MAX_WORKOUT_UPLOAD_BYTES;

  if (fileField.size > sizeCap) {
    return NextResponse.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Uploaded file exceeds maximum allowed size of ${sizeCap} bytes.`,
        },
      },
      { status: 413 },
    );
  }

  const { data: profile } = await supabase
    .from("tenant_profiles")
    .select("default_timezone, max_hr_bpm, resting_hr_fallback_bpm, sex_biological")
    .eq("user_id", user.id)
    .maybeSingle();

  const rawBytes = new Uint8Array(await fileField.arrayBuffer());
  const weatherField = formData.get("weather");
  let weatherPatch: z.infer<typeof OptionalWeatherSchema> | null = null;
  if (typeof weatherField === "string" && weatherField.trim().length > 0) {
    try {
      const parsedWeather = OptionalWeatherSchema.safeParse(JSON.parse(weatherField));
      if (parsedWeather.success) {
        weatherPatch = parsedWeather.data;
      }
    } catch {
      // Ignore malformed optional weather metadata; never block workout ingestion.
    }
  }

  const structuredField = formData.get("structured_workout");
  let structuredPatch: StructuredWorkoutDto | null = null;
  if (typeof structuredField === "string" && structuredField.trim().length > 0) {
    try {
      const parsedStructured = StructuredWorkoutDtoSchema.safeParse(
        JSON.parse(structuredField),
      );
      if (parsedStructured.success) {
        structuredPatch = parsedStructured.data;
      }
    } catch {
      // Ignore malformed optional structured workout metadata; never block ingestion.
    }
  }

  const activityNameField = formData.get("activity_name");
  const activityNamePatch =
    typeof activityNameField === "string" && activityNameField.trim().length > 0
      ? activityNameField.trim().slice(0, 160)
      : null;

  const batchResult = await ingestWorkoutUpload(
    { filename: fileField.name, bytes: rawBytes },
    {
      defaultTimezone: profile?.default_timezone ?? "UTC",
      athleteMaxHr_bpm: profile?.max_hr_bpm ?? 190,
      maxWorkoutBytes: env.MAX_WORKOUT_UPLOAD_BYTES,
      maxArchiveBytes: env.MAX_ARCHIVE_UPLOAD_BYTES,
    },
  );

  if (!batchResult.ok) {
    return NextResponse.json(
      {
        error: {
          code: batchResult.errorCode,
          message: batchResult.message,
        },
      },
      { status: 422 },
    );
  }

  let insertedCount = 0;
  let skippedDuplicateCount = 0;
  let weatherUpdatedCount = 0;
  let structuredUpdatedCount = 0;
  const weatherErrors: string[] = [];
  const structuredErrors: string[] = [];
  const entryReports: {
    entryName: string;
    status: "inserted" | "duplicate_skipped" | "failed";
    workoutId?: string;
    errorCode?: string;
    warnings?: readonly string[];
  }[] = [];

  for (const item of batchResult.entries) {
    if (!item.result.ok) {
      entryReports.push({
        entryName: item.entryName,
        status: "failed",
        errorCode: item.result.errorCode,
      });
      continue;
    }

    const w = item.result.workout;
    const resolvedStructured = mergeStructuredWorkouts(
      w.structured_workout,
      structuredPatch,
      activityNamePatch ?? w.title,
    );
    const candidateName = resolvedStructured?.workout_name ?? activityNamePatch;
    const bestTitle =
      candidateName && !isGenericWorkoutTitle(candidateName)
        ? candidateName
        : !isGenericWorkoutTitle(w.title)
          ? w.title
          : candidateName ?? w.title;

    const { data: existing } = await supabase
      .from("workouts")
      .select("id, title")
      .eq("source_file_hash", w.source_file_hash)
      .maybeSingle();

    if (existing) {
      if (
        weatherPatch &&
        (weatherPatch.weather_temp_c !== undefined ||
          weatherPatch.weather_humidity_pct !== undefined ||
          weatherPatch.weather_wind_mps !== undefined ||
          weatherPatch.weather_condition !== undefined)
      ) {
        const { data: updatedRows, error: weatherUpdateErr } = await supabase
          .from("workouts")
          .update({
            weather_temp_c: weatherPatch.weather_temp_c ?? null,
            weather_humidity_pct: weatherPatch.weather_humidity_pct ?? null,
            weather_wind_mps: weatherPatch.weather_wind_mps ?? null,
            weather_condition: weatherPatch.weather_condition ?? null,
          })
          .eq("id", existing.id)
          .eq("user_id", user.id)
          .select("id");
        if (weatherUpdateErr) {
          weatherErrors.push(weatherUpdateErr.message);
        } else if (!updatedRows || updatedRows.length === 0) {
          weatherErrors.push(`No rows updated for workout ${existing.id}`);
        } else {
          weatherUpdatedCount += 1;
        }
      }

      const structuredAndTitlePatch: {
        structured_workout?: StructuredWorkoutDto;
        title?: string;
      } = {};
      if (resolvedStructured !== null) {
        structuredAndTitlePatch.structured_workout = resolvedStructured;
      }
      if (bestTitle && isGenericWorkoutTitle(existing.title)) {
        structuredAndTitlePatch.title = bestTitle;
      }

      if (
        structuredAndTitlePatch.structured_workout !== undefined ||
        structuredAndTitlePatch.title !== undefined
      ) {
        const { data: structuredRows, error: structuredErr } = await supabase
          .from("workouts")
          .update(structuredAndTitlePatch)
          .eq("id", existing.id)
          .eq("user_id", user.id)
          .select("id");
        if (structuredErr && structuredAndTitlePatch.title !== undefined) {
          // Graceful fallback if structured_workout migration has not been run yet
          await supabase
            .from("workouts")
            .update({ title: structuredAndTitlePatch.title })
            .eq("id", existing.id)
            .eq("user_id", user.id);
          structuredErrors.push(structuredErr.message);
        } else if (structuredErr) {
          structuredErrors.push(structuredErr.message);
        } else if (structuredRows && structuredRows.length > 0) {
          structuredUpdatedCount += 1;
        }
      }

      // Backfill wkt_step_index and fixed intensity_type onto existing laps when present
      if (w.laps.some((l) => l.wkt_step_index !== null && l.wkt_step_index !== undefined)) {
        for (const lap of w.laps) {
          if (lap.wkt_step_index === null || lap.wkt_step_index === undefined) continue;
          await supabase
            .from("workout_laps")
            .update({
              wkt_step_index: lap.wkt_step_index,
              intensity_type: lap.intensity_type,
            })
            .eq("workout_id", existing.id)
            .eq("user_id", user.id)
            .eq("lap_index", lap.lap_index);
        }
      }

      skippedDuplicateCount += 1;
      entryReports.push({
        entryName: item.entryName,
        status: "duplicate_skipped",
        workoutId: existing.id,
        warnings: item.result.warnings,
      });
      continue;
    }

    const trimp =
      w.avg_hr_bpm !== null
        ? computeBanisterTrimp({
            duration_sec: w.moving_duration_sec,
            avg_hr_bpm: w.avg_hr_bpm,
            resting_hr_bpm: profile?.resting_hr_fallback_bpm ?? 55,
            max_hr_bpm: profile?.max_hr_bpm ?? 190,
            biologicalSex: profile?.sex_biological ?? "unspecified",
          })
        : null;

    const baseWorkoutInsert = {
      user_id: user.id,
      source_file_hash: w.source_file_hash,
      source_format: w.source_format,
      parser_version: w.parser_version,
      title: bestTitle,
      sport_category: w.sport_category,
      garmin_sport_raw: w.garmin_sport_raw,
      garmin_sub_sport_raw: w.garmin_sub_sport_raw,
      started_at: w.started_at,
      ended_at: w.ended_at,
      local_date: w.local_date,
      timezone_iana: w.timezone_iana,
      elapsed_duration_sec: w.elapsed_duration_sec,
      moving_duration_sec: w.moving_duration_sec,
      distance_m: w.distance_m,
      elevation_gain_m: w.elevation_gain_m,
      elevation_loss_m: w.elevation_loss_m,
      avg_hr_bpm: w.avg_hr_bpm,
      max_hr_bpm: w.max_hr_bpm,
      avg_speed_mps: w.avg_speed_mps,
      max_speed_mps: w.max_speed_mps,
      avg_cadence_spm: w.avg_cadence_spm,
      avg_stride_length_m: w.avg_stride_length_m,
      avg_vertical_oscillation_mm: w.avg_vertical_oscillation_mm,
      avg_ground_contact_time_ms: w.avg_ground_contact_time_ms,
      avg_power_watts: w.avg_power_watts,
      normalized_power_watts: w.normalized_power_watts,
      kilocalories: w.kilocalories,
      training_effect_aerobic: w.training_effect_aerobic,
      training_effect_anaerobic: w.training_effect_anaerobic,
      trimp_banister: trimp,
      total_volume_load_kg: w.total_volume_load_kg,
      total_sets: w.total_sets,
      total_reps: w.total_reps,
      hr_zone_seconds: w.hr_zone_seconds,
      route_polyline: w.route_polyline,
      weather_temp_c: weatherPatch?.weather_temp_c ?? null,
      weather_humidity_pct: weatherPatch?.weather_humidity_pct ?? null,
      weather_wind_mps: weatherPatch?.weather_wind_mps ?? null,
      weather_condition: weatherPatch?.weather_condition ?? null,
    };

    let { data: insertedWorkout, error: insertError } = await supabase
      .from("workouts")
      .insert({
        ...baseWorkoutInsert,
        structured_workout: resolvedStructured,
      })
      .select("id")
      .single();

    if (insertError && insertError.message.includes("structured_workout")) {
      const retry = await supabase
        .from("workouts")
        .insert(baseWorkoutInsert)
        .select("id")
        .single();
      insertedWorkout = retry.data;
      insertError = retry.error;
    }

    if (insertError || !insertedWorkout) {
      if (
        weatherPatch &&
        (weatherPatch.weather_temp_c !== undefined ||
          weatherPatch.weather_humidity_pct !== undefined ||
          weatherPatch.weather_wind_mps !== undefined ||
          weatherPatch.weather_condition !== undefined)
      ) {
        const { error: weatherUpdateErr } = await supabase
          .from("workouts")
          .update({
            weather_temp_c: weatherPatch.weather_temp_c ?? null,
            weather_humidity_pct: weatherPatch.weather_humidity_pct ?? null,
            weather_wind_mps: weatherPatch.weather_wind_mps ?? null,
            weather_condition: weatherPatch.weather_condition ?? null,
          })
          .eq("user_id", user.id)
          .eq("source_file_hash", w.source_file_hash);
        if (weatherUpdateErr) {
          weatherErrors.push(weatherUpdateErr.message);
        } else {
          weatherUpdatedCount += 1;
        }
      }
      if (resolvedStructured !== null) {
        const { error: structuredErr } = await supabase
          .from("workouts")
          .update({
            structured_workout: resolvedStructured,
          })
          .eq("user_id", user.id)
          .eq("source_file_hash", w.source_file_hash);
        if (structuredErr) {
          structuredErrors.push(structuredErr.message);
        } else {
          structuredUpdatedCount += 1;
        }
      }
      skippedDuplicateCount += 1;
      entryReports.push({
        entryName: item.entryName,
        status: "duplicate_skipped",
        warnings: item.result.warnings,
      });
      continue;
    }

    const workoutId = insertedWorkout.id;

    if (w.laps.length > 0) {
      const baseLaps = w.laps.map((lap) => ({
        workout_id: workoutId,
        user_id: user.id,
        lap_index: lap.lap_index,
        started_at: lap.started_at,
        duration_sec: lap.duration_sec,
        distance_m: lap.distance_m,
        avg_speed_mps: lap.avg_speed_mps,
        avg_hr_bpm: lap.avg_hr_bpm,
        max_hr_bpm: lap.max_hr_bpm,
        avg_cadence_spm: lap.avg_cadence_spm,
        avg_power_watts: lap.avg_power_watts,
        elevation_gain_m: lap.elevation_gain_m,
        intensity_type: lap.intensity_type,
      }));
      const { error: lapInsertErr } = await supabase.from("workout_laps").insert(
        baseLaps.map((row, idx) => ({
          ...row,
          wkt_step_index: w.laps[idx]?.wkt_step_index ?? null,
        })),
      );
      if (lapInsertErr && lapInsertErr.message.includes("wkt_step_index")) {
        await supabase.from("workout_laps").insert(baseLaps);
      }
    }

    if (w.strength_sets.length > 0) {
      await supabase.from("strength_sets").insert(
        w.strength_sets.map((s) => ({
          workout_id: workoutId,
          user_id: user.id,
          set_order: s.set_order,
          set_type: s.set_type,
          exercise_slug: s.exercise_slug,
          garmin_category_id: s.garmin_category_id,
          garmin_subcategory_id: s.garmin_subcategory_id,
          garmin_exercise_name_raw: s.garmin_exercise_name_raw,
          repetitions: s.repetitions,
          weight_kg: s.weight_kg,
          is_bodyweight_plus_load: s.is_bodyweight_plus_load,
          active_duration_sec: s.active_duration_sec,
          rest_duration_sec: s.rest_duration_sec,
          estimated_1rm_kg: s.estimated_1rm_kg,
        })),
      );
    }

    if (w.streams) {
      await supabase.from("workout_streams").insert({
        workout_id: workoutId,
        user_id: user.id,
        sample_count: w.streams.sample_count,
        offset_sec: w.streams.offset_sec,
        hr_bpm: w.streams.hr_bpm,
        speed_mps: w.streams.speed_mps,
        cadence_spm: w.streams.cadence_spm,
        power_watts: w.streams.power_watts,
        altitude_m: w.streams.altitude_m,
      });
    }

    insertedCount += 1;
    entryReports.push({
      entryName: item.entryName,
      status: "inserted",
      workoutId,
      warnings: item.result.warnings,
    });
  }

  return NextResponse.json(
    {
      inserted: insertedCount,
      skippedDuplicate: skippedDuplicateCount,
      weatherUpdated: weatherUpdatedCount,
      weatherErrors,
      structuredUpdated: structuredUpdatedCount,
      structuredErrors,
      batchWarnings: batchResult.warnings,
      entries: entryReports,
    },
    { status: 200 },
  );
}
