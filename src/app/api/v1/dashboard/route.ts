import { NextResponse } from "next/server";
import { createRlsServerClient } from "@/server/supabase/server";

export async function GET(): Promise<NextResponse> {
  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        authenticated: false,
        mode: "local_preview",
        workouts: [],
        sleepRecords: [],
        dailyBiometrics: [],
        trainingGoals: [],
      },
      { status: 200 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      {
        authenticated: false,
        mode: "unauthenticated",
        workouts: [],
        sleepRecords: [],
        dailyBiometrics: [],
        trainingGoals: [],
      },
      { status: 200 },
    );
  }

  const [
    { data: workouts, error: workoutsErr },
    { data: laps },
    { data: sets },
    { data: sleepRecords, error: sleepErr },
    { data: dailyBiometrics, error: bioErr },
    { data: trainingGoals },
  ] = await Promise.all([
    supabase
      .from("workouts")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(250),
    supabase.from("workout_laps").select("*").order("lap_index", { ascending: true }).limit(5000),
    supabase.from("strength_sets").select("*").order("set_order", { ascending: true }).limit(5000),
    supabase
      .from("sleep_records")
      .select("*")
      .order("calendar_date", { ascending: false })
      .limit(180),
    supabase
      .from("daily_biometrics")
      .select("*")
      .order("calendar_date", { ascending: false })
      .limit(180),
    supabase
      .from("training_goals")
      .select("*")
      .order("target_date", { ascending: true })
      .limit(20),
  ]);

  if (workoutsErr || sleepErr || bioErr) {
    return NextResponse.json(
      {
        error: {
          code: "DASHBOARD_QUERY_FAILED",
          message: "Unable to load tenant dashboard telemetry.",
        },
      },
      { status: 500 },
    );
  }

  const lapsByWorkout = new Map<string, typeof laps>();
  for (const lap of laps ?? []) {
    const list = lapsByWorkout.get(lap.workout_id) ?? [];
    list.push(lap);
    lapsByWorkout.set(lap.workout_id, list);
  }

  const setsByWorkout = new Map<string, typeof sets>();
  for (const s of sets ?? []) {
    const list = setsByWorkout.get(s.workout_id) ?? [];
    list.push(s);
    setsByWorkout.set(s.workout_id, list);
  }

  const hydratedWorkouts = (workouts ?? []).map((w) => ({
    ...w,
    entryName: w.title ?? w.sport_category,
    warnings: [],
    laps: lapsByWorkout.get(w.id) ?? [],
    strength_sets: setsByWorkout.get(w.id) ?? [],
  }));

  return NextResponse.json(
    {
      authenticated: true,
      mode: "rls_database",
      workouts: hydratedWorkouts,
      sleepRecords: sleepRecords ?? [],
      dailyBiometrics: dailyBiometrics ?? [],
      trainingGoals: trainingGoals ?? [],
    },
    { status: 200 },
  );
}
