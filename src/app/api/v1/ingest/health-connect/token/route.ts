import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sha256Hex } from "@/domain/auth/registration-policy";
import { createRlsServerClient } from "@/server/supabase/server";

const CreateTokenBodySchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

const TOKEN_PUBLIC_COLUMNS = "id, label, token_prefix, created_at, last_used_at";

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

  const { data: token, error: dbError } = await supabase
    .from("ingest_tokens")
    .select(TOKEN_PUBLIC_COLUMNS)
    .eq("user_id", user.id)
    .eq("provider", "health_connect")
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (dbError) {
    return NextResponse.json(
      { error: { code: "TOKEN_FETCH_FAILED", message: "Unable to load Health Connect token." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ token: token ?? null }, { status: 200 });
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

  let label = "Android Health Connect";
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
        { status: 400 },
      );
    }
    const parsedBody = CreateTokenBodySchema.safeParse(parsedJson);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsedBody.error.issues[0]?.message ?? "Invalid token configuration.",
          },
        },
        { status: 422 },
      );
    }
    if (parsedBody.data.label) {
      label = parsedBody.data.label;
    }
  }

  const nowIso = new Date().toISOString();
  const { error: revokeErr } = await supabase
    .from("ingest_tokens")
    .update({ revoked_at: nowIso })
    .eq("user_id", user.id)
    .eq("provider", "health_connect")
    .is("revoked_at", null);

  if (revokeErr) {
    return NextResponse.json(
      { error: { code: "TOKEN_ROTATE_FAILED", message: "Unable to rotate existing token." } },
      { status: 500 },
    );
  }

  const secret = `gfa_hc_${randomBytes(32).toString("base64url")}`;
  const tokenHash = await sha256Hex(secret);
  const tokenPrefix = secret.slice(0, 14);

  const { data: created, error: insertErr } = await supabase
    .from("ingest_tokens")
    .insert({
      user_id: user.id,
      provider: "health_connect",
      label,
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
    })
    .select(TOKEN_PUBLIC_COLUMNS)
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: { code: "TOKEN_CREATE_FAILED", message: "Unable to create Health Connect token." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ token: created, secret }, { status: 201 });
}

export async function DELETE(): Promise<NextResponse> {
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

  const { error: revokeErr } = await supabase
    .from("ingest_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .eq("provider", "health_connect")
    .is("revoked_at", null);

  if (revokeErr) {
    return NextResponse.json(
      { error: { code: "TOKEN_REVOKE_FAILED", message: "Unable to revoke Health Connect token." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ revoked: true }, { status: 200 });
}
