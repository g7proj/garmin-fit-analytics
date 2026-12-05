import { NextResponse } from "next/server";
import { z } from "zod";
import { createRlsServerClient } from "@/server/supabase/server";

export async function GET(
  _request: Request,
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
      { status: 400 },
    );
  }

  const { data: streams, error: streamErr } = await supabase
    .from("workout_streams")
    .select("sample_count, offset_sec, hr_bpm, speed_mps, cadence_spm, power_watts, altitude_m")
    .eq("workout_id", workoutId)
    .maybeSingle();

  if (streamErr) {
    return NextResponse.json(
      { error: { code: "STREAMS_QUERY_FAILED", message: "Unable to load workout streams." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ streams: streams ?? null }, { status: 200 });
}
