import { NextResponse } from "next/server";
import { getRuntimeEnv } from "@/server/config/env";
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

  const env = getRuntimeEnv();

  const [
    profileRes,
    workoutsRes,
    sleepRes,
    bioRes,
    goalsRes,
    hcTokensRes,
  ] = await Promise.all([
    supabase
      .from("tenant_profiles")
      .select("display_name, role, default_timezone, unit_preference, created_at")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("workouts").select("id", { count: "exact", head: true }),
    supabase.from("sleep_records").select("id", { count: "exact", head: true }),
    supabase.from("daily_biometrics").select("id", { count: "exact", head: true }),
    supabase.from("training_goals").select("id", { count: "exact", head: true }),
    supabase
      .from("ingest_tokens")
      .select("id", { count: "exact", head: true })
      .eq("provider", "health_connect")
      .is("revoked_at", null),
  ]);

  if (profileRes.error) {
    return NextResponse.json(
      { error: { code: "ACCOUNT_SUMMARY_FAILED", message: "Unable to load account summary." } },
      { status: 500 },
    );
  }

  const role = profileRes.data?.role ?? "member";
  let invitationCount = 0;
  if (role === "instance_admin") {
    const invRes = await supabase
      .from("invitation_tokens")
      .select("id", { count: "exact", head: true });
    invitationCount = invRes.count ?? 0;
  }

  return NextResponse.json(
    {
      account: {
        userId: user.id,
        email: user.email ?? null,
        createdAt: profileRes.data?.created_at ?? user.created_at ?? null,
        displayName: profileRes.data?.display_name ?? null,
        role,
        defaultTimezone: profileRes.data?.default_timezone ?? "UTC",
        unitPreference: profileRes.data?.unit_preference ?? "metric",
      },
      security: {
        registrationMode: env.REGISTRATION_MODE,
        rlsEnforced: true,
        zeroExternalTelemetry: true,
        sessionMode: "httpOnly_cookie",
      },
      counts: {
        workouts: workoutsRes.count ?? 0,
        sleepRecords: sleepRes.count ?? 0,
        dailyBiometrics: bioRes.count ?? 0,
        trainingGoals: goalsRes.error ? 0 : (goalsRes.count ?? 0),
        activeHealthConnectTokens: hcTokensRes.error ? 0 : (hcTokensRes.count ?? 0),
        invitations: invitationCount,
      },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
