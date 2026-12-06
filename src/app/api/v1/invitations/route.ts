import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { CreateInvitationInputSchema } from "@/domain/auth/account-privacy";
import { sha256Hex } from "@/domain/auth/registration-policy";
import { createRlsServerClient } from "@/server/supabase/server";

const SAFE_INVITATION_COLUMNS = "id, invited_email, expires_at, redeemed_at, created_at";

async function requireInstanceAdmin() {
  const supabase = await createRlsServerClient();
  if (!supabase) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: { code: "AUTH_BACKEND_UNCONFIGURED", message: "Database client is not configured." } },
        { status: 503 },
      ),
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
        { status: 401 },
      ),
    };
  }

  const { data: profile, error: profErr } = await supabase
    .from("tenant_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profErr) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: { code: "ROLE_CHECK_FAILED", message: "Unable to verify admin privileges." } },
        { status: 500 },
      ),
    };
  }

  if (profile?.role !== "instance_admin") {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: { code: "ADMIN_REQUIRED", message: "Instance administrator role is required." } },
        { status: 403 },
      ),
    };
  }

  return { ok: true as const, supabase, user };
}

export async function GET(): Promise<NextResponse> {
  const ctx = await requireInstanceAdmin();
  if (!ctx.ok) return ctx.response;

  const { data: invitations, error: dbError } = await ctx.supabase
    .from("invitation_tokens")
    .select(SAFE_INVITATION_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(100);

  if (dbError) {
    return NextResponse.json(
      { error: { code: "INVITATIONS_FETCH_FAILED", message: "Unable to load invitation tokens." } },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { invitations: invitations ?? [] },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const ctx = await requireInstanceAdmin();
  if (!ctx.ok) return ctx.response;

  let rawBody: unknown = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
        { status: 400 },
      );
    }
  }

  const parsed = CreateInvitationInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid invitation parameters.",
        },
      },
      { status: 422 },
    );
  }

  const secret = `gfa_inv_${randomBytes(24).toString("base64url")}`;
  const tokenHash = await sha256Hex(secret);
  const expiresAt = new Date(
    Date.now() + parsed.data.expiresInDays * 86_400_000,
  ).toISOString();

  const { data: created, error: insertErr } = await ctx.supabase
    .from("invitation_tokens")
    .insert({
      user_id: ctx.user.id,
      token_hash: tokenHash,
      invited_email: parsed.data.invitedEmail ?? null,
      expires_at: expiresAt,
    })
    .select(SAFE_INVITATION_COLUMNS)
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: { code: "INVITATION_CREATE_FAILED", message: "Unable to create invitation token." } },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { invitation: created, secret },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
