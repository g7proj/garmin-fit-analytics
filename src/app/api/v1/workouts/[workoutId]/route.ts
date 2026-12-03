import { NextResponse } from "next/server";
import { z } from "zod";
import type { Database } from "@/server/db/database.types";
import { createRlsServerClient } from "@/server/supabase/server";

const PatchWorkoutMetadataSchema = z
  .object({
    title: z.string().trim().max(160).nullable().optional(),
    session_rpe: z.number().min(1).max(10).nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
    weather_temp_c: z.number().min(-60).max(65).nullable().optional(),
    weather_humidity_pct: z.number().int().min(0).max(100).nullable().optional(),
    weather_wind_mps: z.number().min(0).max(100).nullable().optional(),
    weather_condition: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ workoutId: string }> },
): Promise<NextResponse> {
  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: {
          code: "AUTH_BACKEND_UNCONFIGURED",
          message: "Database client is not configured.",
        },
      },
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

  const { workoutId } = await context.params;
  if (!z.string().uuid().safeParse(workoutId).success) {
    return NextResponse.json(
      { error: { code: "INVALID_WORKOUT_ID", message: "Workout ID must be a valid UUID." } },
      { status: 400 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = PatchWorkoutMetadataSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid workout metadata payload.",
        },
      },
      { status: 422 },
    );
  }

  const updatePatch: Database["public"]["Tables"]["workouts"]["Update"] = {};
  if (parsed.data.title !== undefined) {
    updatePatch.title =
      parsed.data.title && parsed.data.title.length > 0 ? parsed.data.title : null;
  }
  if (parsed.data.notes !== undefined) {
    updatePatch.notes =
      parsed.data.notes && parsed.data.notes.length > 0 ? parsed.data.notes : null;
  }
  if (parsed.data.session_rpe !== undefined) {
    updatePatch.session_rpe =
      parsed.data.session_rpe !== null
        ? Math.round(parsed.data.session_rpe * 10) / 10
        : null;
  }
  if (parsed.data.weather_temp_c !== undefined) {
    updatePatch.weather_temp_c = parsed.data.weather_temp_c;
  }
  if (parsed.data.weather_humidity_pct !== undefined) {
    updatePatch.weather_humidity_pct = parsed.data.weather_humidity_pct;
  }
  if (parsed.data.weather_wind_mps !== undefined) {
    updatePatch.weather_wind_mps = parsed.data.weather_wind_mps;
  }
  if (parsed.data.weather_condition !== undefined) {
    updatePatch.weather_condition = parsed.data.weather_condition;
  }

  const { data: updated, error: updateError } = await supabase
    .from("workouts")
    .update(updatePatch)
    .eq("id", workoutId)
    .eq("user_id", user.id)
    .select("id, title, session_rpe, notes, weather_temp_c, weather_humidity_pct, weather_wind_mps, weather_condition")
    .maybeSingle();

  if (updateError || !updated) {
    return NextResponse.json(
      {
        error: {
          code: "WORKOUT_UPDATE_FAILED",
          message: "Unable to update workout metadata.",
        },
      },
      { status: updateError ? 500 : 404 },
    );
  }

  return NextResponse.json({ workout: updated }, { status: 200 });
}
