import { NextResponse } from "next/server";
import { buildPrivacyExportFilename } from "@/domain/auth/account-privacy";
import { createRlsServerClient } from "@/server/supabase/server";

export async function GET(request: Request): Promise<NextResponse> {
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

  const { searchParams } = new URL(request.url);
  const includeStreams = searchParams.get("includeStreams") === "true";

  const [
    profileRes,
    workoutsRes,
    lapsRes,
    setsRes,
    sleepRes,
    bioRes,
    goalsRes,
  ] = await Promise.all([
    supabase.from("tenant_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("workouts")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(2000),
    supabase.from("workout_laps").select("*").order("lap_index", { ascending: true }).limit(20000),
    supabase.from("strength_sets").select("*").order("set_order", { ascending: true }).limit(20000),
    supabase
      .from("sleep_records")
      .select("*")
      .order("calendar_date", { ascending: false })
      .limit(2000),
    supabase
      .from("daily_biometrics")
      .select("*")
      .order("calendar_date", { ascending: false })
      .limit(2000),
    supabase.from("training_goals").select("*").order("target_date", { ascending: true }).limit(200),
  ]);

  if (workoutsRes.error || sleepRes.error || bioRes.error) {
    return NextResponse.json(
      { error: { code: "EXPORT_FAILED", message: "Unable to export tenant data." } },
      { status: 500 },
    );
  }

  let workoutStreams: unknown[] | undefined;
  let sleepStreams: unknown[] | undefined;
  if (includeStreams) {
    const [wsRes, ssRes] = await Promise.all([
      supabase.from("workout_streams").select("*").limit(2000),
      supabase.from("sleep_streams").select("*").limit(2000),
    ]);
    workoutStreams = wsRes.data ?? [];
    sleepStreams = ssRes.error ? [] : (ssRes.data ?? []);
  }

  const exportedAt = new Date().toISOString();
  const payload = {
    schemaVersion: "1.0.0",
    exportedAt,
    includeStreams,
    account: {
      userId: user.id,
      email: user.email ?? null,
    },
    profile: profileRes.data ?? null,
    workouts: workoutsRes.data ?? [],
    workoutLaps: lapsRes.data ?? [],
    strengthSets: setsRes.data ?? [],
    sleepRecords: sleepRes.data ?? [],
    dailyBiometrics: bioRes.data ?? [],
    trainingGoals: goalsRes.error ? [] : (goalsRes.data ?? []),
    ...(includeStreams
      ? {
          workoutStreams: workoutStreams ?? [],
          sleepStreams: sleepStreams ?? [],
        }
      : {}),
  };

  const filename = buildPrivacyExportFilename(exportedAt);
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
