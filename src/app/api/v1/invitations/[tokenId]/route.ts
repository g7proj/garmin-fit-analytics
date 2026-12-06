import { NextResponse } from "next/server";
import { z } from "zod";
import { createRlsServerClient } from "@/server/supabase/server";

const TokenIdSchema = z.string().uuid();

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ tokenId: string }> },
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

  const { data: profile } = await supabase
    .from("tenant_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profile?.role !== "instance_admin") {
    return NextResponse.json(
      { error: { code: "ADMIN_REQUIRED", message: "Instance administrator role is required." } },
      { status: 403 },
    );
  }

  const { tokenId } = await context.params;
  if (!TokenIdSchema.safeParse(tokenId).success) {
    return NextResponse.json(
      { error: { code: "INVALID_TOKEN_ID", message: "Invalid invitation token identifier." } },
      { status: 400 },
    );
  }

  const { data: deleted, error: deleteErr } = await supabase
    .from("invitation_tokens")
    .delete()
    .eq("id", tokenId)
    .eq("user_id", user.id)
    .is("redeemed_at", null)
    .select("id");

  if (deleteErr) {
    return NextResponse.json(
      { error: { code: "INVITATION_DELETE_FAILED", message: "Unable to revoke invitation token." } },
      { status: 500 },
    );
  }

  if (!deleted || deleted.length === 0) {
    return NextResponse.json(
      {
        error: {
          code: "INVITATION_NOT_FOUND",
          message: "Active unredeemed invitation token not found.",
        },
      },
      { status: 404 },
    );
  }

  return NextResponse.json({ deleted: true }, { status: 200 });
}
