import { NextResponse } from "next/server";
import {
  evaluateRegistrationGate,
  sha256Hex,
  SignupPayloadSchema,
} from "@/domain/auth/registration-policy";
import { getRuntimeEnv } from "@/server/config/env";
import { createRlsServerClient } from "@/server/supabase/server";

export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const parsed = SignupPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid registration fields.",
        },
      },
      { status: 422 },
    );
  }

  const env = getRuntimeEnv();
  const gate = evaluateRegistrationGate(env.REGISTRATION_MODE, parsed.data.invitationToken);

  if (!gate.allowed) {
    const statusMap = {
      REGISTRATION_CLOSED: 403,
      INVITATION_REQUIRED: 403,
      INVITATION_TOO_SHORT: 422,
      ALLOWED: 200,
    } as const;

    const messageMap = {
      REGISTRATION_CLOSED: "Public registration is disabled on this instance.",
      INVITATION_REQUIRED: "A valid invitation token is required to create an account.",
      INVITATION_TOO_SHORT: "Invitation token format is invalid.",
      ALLOWED: "Allowed.",
    } as const;

    return NextResponse.json(
      {
        error: {
          code: gate.reason,
          message: messageMap[gate.reason],
        },
      },
      { status: statusMap[gate.reason] },
    );
  }

  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: {
          code: "AUTH_BACKEND_UNCONFIGURED",
          message:
            "Supabase connection is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
        },
      },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        display_name: parsed.data.displayName,
        default_timezone: parsed.data.defaultTimezone,
        unit_preference: parsed.data.unitPreference,
      },
    },
  });

  if (error || !data.user) {
    return NextResponse.json(
      {
        error: {
          code: "REGISTRATION_FAILED",
          message: "Unable to complete account registration. Verify your details and try again.",
        },
      },
      { status: 400 },
    );
  }

  if (data.session && gate.requiresTokenRedemption && parsed.data.invitationToken) {
    const tokenHash = await sha256Hex(parsed.data.invitationToken);
    const { data: redeemed, error: redeemError } = await supabase.rpc(
      "redeem_invitation_token",
      {
        raw_token_hash: tokenHash,
        claiming_email: parsed.data.email,
      },
    );

    if (redeemError || !redeemed) {
      await supabase.auth.signOut();
      return NextResponse.json(
        {
          error: {
            code: "INVALID_INVITATION_TOKEN",
            message: "Invitation token is invalid, expired, or already redeemed.",
          },
        },
        { status: 403 },
      );
    }
  }

  if (data.session) {
    await supabase.from("tenant_profiles").upsert(
      {
        user_id: data.user.id,
        display_name: parsed.data.displayName,
        default_timezone: parsed.data.defaultTimezone,
        unit_preference: parsed.data.unitPreference,
      },
      { onConflict: "user_id" },
    );
  }

  return NextResponse.json(
    {
      status: data.session ? "registered_and_authenticated" : "confirmation_required",
      userId: data.user.id,
    },
    { status: 201 },
  );
}
