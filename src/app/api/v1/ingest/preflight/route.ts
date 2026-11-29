import { NextResponse } from "next/server";
import { z } from "zod";
import { createRlsServerClient } from "@/server/supabase/server";

const PreflightRequestSchema = z
  .object({
    hashes: z
      .array(z.string().regex(/^[0-9a-f]{64}$/))
      .min(1)
      .max(500),
  })
  .strict();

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

  const parsed = PreflightRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Expected 1..500 lowercase SHA-256 hex hashes." } },
      { status: 422 },
    );
  }

  const [{ data: existingWorkoutRows, error: workoutErr }, { data: existingSleepRows, error: sleepErr }] =
    await Promise.all([
      supabase
        .from("workouts")
        .select("source_file_hash")
        .in("source_file_hash", parsed.data.hashes),
      supabase
        .from("sleep_records")
        .select("source_payload_hash")
        .in("source_payload_hash", parsed.data.hashes),
    ]);

  if (workoutErr || sleepErr) {
    return NextResponse.json(
      { error: { code: "PREFLIGHT_QUERY_FAILED", message: "Unable to check existing file hashes." } },
      { status: 500 },
    );
  }

  const existingWorkoutHashes = (existingWorkoutRows ?? []).map((r) => r.source_file_hash);
  const existingSleepHashes = (existingSleepRows ?? []).map((r) => r.source_payload_hash);
  const combined = Array.from(new Set([...existingWorkoutHashes, ...existingSleepHashes]));

  return NextResponse.json(
    {
      existingHashes: combined,
      existingWorkoutHashes,
      existingSleepHashes,
    },
    { status: 200 },
  );
}
