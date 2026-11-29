import { NextResponse } from "next/server";
import { TenantProfileInputSchema } from "@/domain/auth/registration-policy";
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

  const { data: profile, error: dbError } = await supabase
    .from("tenant_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (dbError) {
    return NextResponse.json(
      { error: { code: "PROFILE_FETCH_FAILED", message: "Unable to load tenant profile." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ profile }, { status: 200 });
}

export async function PUT(request: Request): Promise<NextResponse> {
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

  const parsed = TenantProfileInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid physiological profile settings.",
        },
      },
      { status: 422 },
    );
  }

  const { data: updated, error: upsertError } = await supabase
    .from("tenant_profiles")
    .upsert(
      {
        user_id: user.id,
        display_name: parsed.data.displayName,
        default_timezone: parsed.data.defaultTimezone,
        unit_preference: parsed.data.unitPreference,
        sex_biological: parsed.data.sexBiological,
        resting_hr_fallback_bpm: parsed.data.restingHrFallback_bpm,
        max_hr_bpm: parsed.data.maxHr_bpm,
        lactate_threshold_hr_bpm: parsed.data.lactateThresholdHr_bpm,
        ftp_watts: parsed.data.ftp_watts,
        body_mass_kg: parsed.data.bodyMass_kg,
      },
      { onConflict: "user_id" },
    )
    .select("*")
    .single();

  if (upsertError) {
    return NextResponse.json(
      { error: { code: "PROFILE_UPDATE_FAILED", message: "Unable to persist profile settings." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ profile: updated }, { status: 200 });
}
