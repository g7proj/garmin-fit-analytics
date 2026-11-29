import { NextResponse } from "next/server";
import {
  buildPerformanceTrajectories,
  buildRecoveryCorrelationSummary,
} from "@/domain/analytics/correlation-forecast";
import { buildHybridAnalyticsSnapshot } from "@/domain/analytics/hybrid-readiness";
import type {
  ParsedDailyBiometricDto,
  ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";
import { createRlsServerClient } from "@/server/supabase/server";

export async function GET(): Promise<NextResponse> {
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

  const [{ data: profile }, { data: workouts }, { data: sets }, { data: sleep }, { data: bio }] =
    await Promise.all([
      supabase
        .from("tenant_profiles")
        .select("resting_hr_fallback_bpm, max_hr_bpm, sex_biological")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("workouts")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(90),
      supabase.from("strength_sets").select("*").order("set_order", { ascending: true }),
      supabase
        .from("sleep_records")
        .select("*")
        .order("calendar_date", { ascending: false })
        .limit(90),
      supabase
        .from("daily_biometrics")
        .select("*")
        .order("calendar_date", { ascending: false })
        .limit(90),
    ]);

  const setsByWorkout = new Map<string, ParsedWorkoutDto["strength_sets"]>();
  for (const s of sets ?? []) {
    const arr = setsByWorkout.get(s.workout_id) ?? [];
    arr.push({
      set_order: s.set_order,
      set_type: s.set_type,
      exercise_slug: s.exercise_slug,
      garmin_category_id: s.garmin_category_id,
      garmin_subcategory_id: s.garmin_subcategory_id,
      garmin_exercise_name_raw: s.garmin_exercise_name_raw,
      repetitions: s.repetitions,
      weight_kg: Number(s.weight_kg),
      is_bodyweight_plus_load: s.is_bodyweight_plus_load,
      active_duration_sec: s.active_duration_sec,
      rest_duration_sec: s.rest_duration_sec,
      estimated_1rm_kg: s.estimated_1rm_kg !== null ? Number(s.estimated_1rm_kg) : null,
    });
    setsByWorkout.set(s.workout_id, arr);
  }

  const workoutDtos: ParsedWorkoutDto[] = (workouts ?? []).map((w) => ({
    source_file_hash: w.source_file_hash,
    source_format: w.source_format,
    parser_version: w.parser_version,
    title: w.title,
    sport_category: w.sport_category,
    garmin_sport_raw: w.garmin_sport_raw,
    garmin_sub_sport_raw: w.garmin_sub_sport_raw,
    started_at: w.started_at,
    ended_at: w.ended_at,
    local_date: w.local_date,
    timezone_iana: w.timezone_iana,
    elapsed_duration_sec: w.elapsed_duration_sec,
    moving_duration_sec: w.moving_duration_sec,
    distance_m: Number(w.distance_m),
    elevation_gain_m: w.elevation_gain_m !== null ? Number(w.elevation_gain_m) : null,
    elevation_loss_m: w.elevation_loss_m !== null ? Number(w.elevation_loss_m) : null,
    avg_hr_bpm: w.avg_hr_bpm,
    max_hr_bpm: w.max_hr_bpm,
    avg_speed_mps: w.avg_speed_mps !== null ? Number(w.avg_speed_mps) : null,
    max_speed_mps: w.max_speed_mps !== null ? Number(w.max_speed_mps) : null,
    avg_cadence_spm: w.avg_cadence_spm,
    avg_stride_length_m:
      w.avg_stride_length_m !== null ? Number(w.avg_stride_length_m) : null,
    avg_vertical_oscillation_mm:
      w.avg_vertical_oscillation_mm !== null ? Number(w.avg_vertical_oscillation_mm) : null,
    avg_ground_contact_time_ms: w.avg_ground_contact_time_ms,
    avg_power_watts: w.avg_power_watts,
    normalized_power_watts: w.normalized_power_watts,
    kilocalories: w.kilocalories,
    training_effect_aerobic:
      w.training_effect_aerobic !== null ? Number(w.training_effect_aerobic) : null,
    training_effect_anaerobic:
      w.training_effect_anaerobic !== null ? Number(w.training_effect_anaerobic) : null,
    total_volume_load_kg: Number(w.total_volume_load_kg),
    total_sets: w.total_sets,
    total_reps: w.total_reps,
    hr_zone_seconds: w.hr_zone_seconds,
    route_polyline: w.route_polyline,
    laps: [],
    strength_sets: setsByWorkout.get(w.id) ?? [],
    streams: null,
  }));

  const sleepDtos = (sleep ?? []) as unknown as ParsedSleepRecordDto[];
  const bioDtos = (bio ?? []) as unknown as ParsedDailyBiometricDto[];

  const snapshot = buildHybridAnalyticsSnapshot(
    workoutDtos,
    sleepDtos,
    bioDtos,
    {
      ...(profile?.resting_hr_fallback_bpm != null
        ? { restingHrFallback_bpm: profile.resting_hr_fallback_bpm }
        : {}),
      ...(profile?.max_hr_bpm != null ? { maxHr_bpm: profile.max_hr_bpm } : {}),
      ...(profile?.sex_biological != null
        ? { biologicalSex: profile.sex_biological }
        : {}),
    },
  );

  const correlations = buildRecoveryCorrelationSummary(workoutDtos, sleepDtos, bioDtos);
  const trajectories = buildPerformanceTrajectories(workoutDtos);

  return NextResponse.json(
    {
      ...snapshot,
      correlations,
      trajectories,
    },
    { status: 200 },
  );
}
