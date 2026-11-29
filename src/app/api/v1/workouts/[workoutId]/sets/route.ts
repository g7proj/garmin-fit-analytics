import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeEstimated1RmKg,
  computeSessionVolumeLoadKg,
} from "@/domain/analytics/workload";
import { SetTypeSchema } from "@/domain/types/common";
import { createRlsServerClient } from "@/server/supabase/server";

const PatchStrengthSetSchema = z
  .object({
    set_order: z.number().int().min(1),
    exercise_slug: z.string().trim().min(1).max(120).optional(),
    set_type: SetTypeSchema.optional(),
    repetitions: z.number().int().min(0).max(1000).optional(),
    weight_kg: z.number().min(0).max(1500).optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ workoutId: string }> },
): Promise<NextResponse> {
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

  const { workoutId } = await context.params;
  if (!z.string().uuid().safeParse(workoutId).success) {
    return NextResponse.json(
      { error: { code: "INVALID_WORKOUT_ID", message: "Workout ID must be a valid UUID." } },
      { status: 422 },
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

  const parsed = PatchStrengthSetSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid strength set update payload." } },
      { status: 422 },
    );
  }

  const { data: existingSet, error: fetchErr } = await supabase
    .from("strength_sets")
    .select("*")
    .eq("workout_id", workoutId)
    .eq("set_order", parsed.data.set_order)
    .maybeSingle();

  if (fetchErr || !existingSet) {
    return NextResponse.json(
      { error: { code: "SET_NOT_FOUND", message: "Strength set not found for this workout." } },
      { status: 404 },
    );
  }

  const nextReps = parsed.data.repetitions ?? existingSet.repetitions;
  const nextWeight = parsed.data.weight_kg ?? Number(existingSet.weight_kg);
  const nextType = parsed.data.set_type ?? existingSet.set_type;
  const nextSlug =
    parsed.data.exercise_slug !== undefined
      ? parsed.data.exercise_slug
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "") || "unknown_exercise"
      : existingSet.exercise_slug;

  const { error: updateErr } = await supabase
    .from("strength_sets")
    .update({
      exercise_slug: nextSlug,
      set_type: nextType,
      repetitions: nextReps,
      weight_kg: nextWeight,
      estimated_1rm_kg: computeEstimated1RmKg(nextWeight, nextReps),
    })
    .eq("id", existingSet.id);

  if (updateErr) {
    return NextResponse.json(
      { error: { code: "SET_UPDATE_FAILED", message: "Unable to update strength set." } },
      { status: 500 },
    );
  }

  const { data: allSets } = await supabase
    .from("strength_sets")
    .select("*")
    .eq("workout_id", workoutId)
    .order("set_order", { ascending: true });

  const setsList = allSets ?? [];
  const totalVolumeLoadKg = computeSessionVolumeLoadKg(
    setsList.map((s) => ({
      setType: s.set_type,
      repetitions: s.repetitions,
      weight_kg: Number(s.weight_kg),
    })),
  );
  const totalReps = setsList.reduce((acc, s) => acc + s.repetitions, 0);

  await supabase
    .from("workouts")
    .update({
      total_volume_load_kg: totalVolumeLoadKg,
      total_sets: setsList.length,
      total_reps: totalReps,
    })
    .eq("id", workoutId);

  return NextResponse.json(
    {
      total_volume_load_kg: totalVolumeLoadKg,
      total_sets: setsList.length,
      total_reps: totalReps,
      strength_sets: setsList,
    },
    { status: 200 },
  );
}
