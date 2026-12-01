import { NextResponse } from "next/server";
import { z } from "zod";
import { createRlsServerClient } from "@/server/supabase/server";

const PatchWorkoutMetadataSchema = z
  .object({
    title: z.string().trim().max(160).nullable(),
    session_rpe: z.number().min(1).max(10).nullable(),
    notes: z.string().trim().max(4000).nullable(),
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

  const normalizedTitle =
    parsed.data.title && parsed.data.title.length > 0 ? parsed.data.title : null;
  const normalizedNotes =
    parsed.data.notes && parsed.data.notes.length > 0 ? parsed.data.notes : null;
  const normalizedRpe =
    parsed.data.session_rpe !== null
      ? Math.round(parsed.data.session_rpe * 10) / 10
      : null;

  const { data: updated, error: updateError } = await supabase
    .from("workouts")
    .update({
      title: normalizedTitle,
      session_rpe: normalizedRpe,
      notes: normalizedNotes,
    })
    .eq("id", workoutId)
    .eq("user_id", user.id)
    .select("id, title, session_rpe, notes")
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
