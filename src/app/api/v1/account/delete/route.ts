import { NextResponse } from "next/server";
import {
  DeleteAccountInputSchema,
  validateAccountDeletionConfirmation,
} from "@/domain/auth/account-privacy";
import { createRlsServerClient } from "@/server/supabase/server";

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

  const parsed = DeleteAccountInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid confirmation fields.",
        },
      },
      { status: 422 },
    );
  }

  const check = validateAccountDeletionConfirmation({
    expectedEmail: user.email ?? "",
    confirmEmail: parsed.data.confirmEmail,
    confirmationPhrase: parsed.data.confirmationPhrase,
  });

  if (!check.ok) {
    return NextResponse.json(
      {
        error: {
          code: check.code,
          message:
            check.code === "EMAIL_MISMATCH"
              ? "Confirmation email does not match the signed-in account."
              : "Confirmation phrase must exactly match DELETE MY ACCOUNT.",
        },
      },
      { status: 400 },
    );
  }

  const { data: deleted, error: rpcError } = await supabase.rpc("delete_own_account");
  if (rpcError) {
    const msg = rpcError.message.toLowerCase();
    if (msg.includes("delete_own_account") && (msg.includes("could not find") || msg.includes("does not exist"))) {
      return NextResponse.json(
        {
          error: {
            code: "ERASURE_RPC_NOT_INSTALLED",
            message: "Database migration 20261206000600_account_erasure_rpc.sql must be applied before account deletion.",
          },
        },
        { status: 501 },
      );
    }
    return NextResponse.json(
      { error: { code: "ERASURE_FAILED", message: "Unable to erase tenant account." } },
      { status: 500 },
    );
  }

  if (!deleted) {
    return NextResponse.json(
      { error: { code: "ERASURE_FAILED", message: "Account record could not be removed." } },
      { status: 500 },
    );
  }

  await supabase.auth.signOut();
  return NextResponse.json(
    { deleted: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
