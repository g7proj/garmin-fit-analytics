import { NextResponse } from "next/server";
import { z } from "zod";
import { getRuntimeEnv } from "@/server/config/env";
import {
  dispatchSyncWorkflow,
  getLatestSyncRun,
  resolveGithubSyncConfig,
} from "@/server/github/workflow-client";
import { createRlsServerClient } from "@/server/supabase/server";

const TriggerSyncBodySchema = z
  .object({
    days: z.number().int().min(1).max(30).default(7),
    biometricsDays: z.number().int().min(1).max(30).default(5),
  })
  .strict();

const SYNC_COOLDOWN_MS = 180_000;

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

  const config = resolveGithubSyncConfig(getRuntimeEnv());
  if (!config) {
    return NextResponse.json(
      {
        error: {
          code: "SYNC_NOT_CONFIGURED",
          message: "GitHub sync workflow trigger is not configured on this server.",
        },
      },
      { status: 503 },
    );
  }

  let rawBody: unknown = {};
  const textBody = await request.text();
  if (textBody.trim().length > 0) {
    try {
      rawBody = JSON.parse(textBody);
    } catch {
      return NextResponse.json(
        { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
        { status: 400 },
      );
    }
  }

  const parsedBody = TriggerSyncBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsedBody.error.issues[0]?.message ?? "Invalid sync parameters.",
        },
      },
      { status: 422 },
    );
  }

  try {
    const latest = await getLatestSyncRun(config);
    if (latest.state === "queued" || latest.state === "running") {
      return NextResponse.json(
        {
          error: {
            code: "SYNC_ALREADY_RUNNING",
            message: "A Garmin sync workflow run is already in progress.",
          },
          ...latest,
        },
        { status: 409 },
      );
    }

    if (latest.startedAt) {
      const elapsedMs = Date.now() - new Date(latest.startedAt).getTime();
      if (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < SYNC_COOLDOWN_MS) {
        const retryAfterSec = Math.ceil((SYNC_COOLDOWN_MS - elapsedMs) / 1000);
        return NextResponse.json(
          {
            error: {
              code: "SYNC_COOLDOWN_ACTIVE",
              message: `Please wait ${retryAfterSec}s before triggering another Garmin sync.`,
            },
            retryAfterSec,
            ...latest,
          },
          { status: 429 },
        );
      }
    }

    await dispatchSyncWorkflow(config, parsedBody.data);
    return NextResponse.json(
      {
        accepted: true,
        state: "queued",
      },
      { status: 202 },
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "SYNC_DISPATCH_FAILED",
          message: "Unable to trigger Garmin sync workflow.",
        },
      },
      { status: 502 },
    );
  }
}
