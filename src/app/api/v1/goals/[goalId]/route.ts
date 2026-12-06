import { NextResponse } from "next/server";
import { z } from "zod";
import { TrainingGoalUpdateSchema } from "@/domain/analytics/weekly-review-goals";
import type { Database } from "@/server/db/database.types";
import { createRlsServerClient } from "@/server/supabase/server";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ goalId: string }> },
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

  const { goalId } = await context.params;
  if (!z.string().uuid().safeParse(goalId).success) {
    return NextResponse.json(
      { error: { code: "INVALID_GOAL_ID", message: "Goal ID must be a valid UUID." } },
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

  const parsed = TrainingGoalUpdateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid training goal update.",
        },
      },
      { status: 422 },
    );
  }

  const updatePatch: Database["public"]["Tables"]["training_goals"]["Update"] = {};
  if (parsed.data.title !== undefined) updatePatch.title = parsed.data.title;
  if (parsed.data.plan_source !== undefined) updatePatch.plan_source = parsed.data.plan_source;
  if (parsed.data.goal_type !== undefined) updatePatch.goal_type = parsed.data.goal_type;
  if (parsed.data.distance_m !== undefined) updatePatch.distance_m = parsed.data.distance_m;
  if (parsed.data.target_time_sec !== undefined) {
    updatePatch.target_time_sec = parsed.data.target_time_sec;
  }
  if (parsed.data.target_date !== undefined) updatePatch.target_date = parsed.data.target_date;
  if (parsed.data.status !== undefined) updatePatch.status = parsed.data.status;
  if (parsed.data.notes !== undefined) {
    updatePatch.notes =
      parsed.data.notes && parsed.data.notes.length > 0 ? parsed.data.notes : null;
  }

  const { data: updated, error: updateErr } = await supabase
    .from("training_goals")
    .update(updatePatch)
    .eq("id", goalId)
    .select("*")
    .maybeSingle();

  if (updateErr) {
    return NextResponse.json(
      { error: { code: "GOAL_UPDATE_FAILED", message: "Unable to update training goal." } },
      { status: 500 },
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: { code: "GOAL_NOT_FOUND", message: "Training goal not found." } },
      { status: 404 },
    );
  }

  return NextResponse.json({ goal: updated }, { status: 200 });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ goalId: string }> },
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

  const { goalId } = await context.params;
  if (!z.string().uuid().safeParse(goalId).success) {
    return NextResponse.json(
      { error: { code: "INVALID_GOAL_ID", message: "Goal ID must be a valid UUID." } },
      { status: 400 },
    );
  }

  const { error: deleteErr } = await supabase
    .from("training_goals")
    .delete()
    .eq("id", goalId);

  if (deleteErr) {
    return NextResponse.json(
      { error: { code: "GOAL_DELETE_FAILED", message: "Unable to delete training goal." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
