import { NextResponse } from "next/server";
import { TrainingGoalInputSchema } from "@/domain/analytics/weekly-review-goals";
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

  const { data: goals, error: dbError } = await supabase
    .from("training_goals")
    .select("*")
    .order("target_date", { ascending: true })
    .limit(50);

  if (dbError) {
    return NextResponse.json(
      { error: { code: "GOALS_FETCH_FAILED", message: "Unable to load training goals." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ goals: goals ?? [] }, { status: 200 });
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = TrainingGoalInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid training goal payload.",
        },
      },
      { status: 422 },
    );
  }

  const normalizedNotes =
    parsed.data.notes && parsed.data.notes.length > 0 ? parsed.data.notes : null;

  const { data: created, error: insertError } = await supabase
    .from("training_goals")
    .insert({
      user_id: user.id,
      title: parsed.data.title,
      plan_source: parsed.data.plan_source,
      goal_type: parsed.data.goal_type,
      distance_m: parsed.data.distance_m,
      target_time_sec: parsed.data.target_time_sec ?? null,
      target_date: parsed.data.target_date,
      status: parsed.data.status,
      notes: normalizedNotes,
    })
    .select("*")
    .single();

  if (insertError) {
    return NextResponse.json(
      { error: { code: "GOAL_CREATE_FAILED", message: "Unable to create training goal." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ goal: created }, { status: 201 });
}
