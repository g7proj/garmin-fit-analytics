import { NextResponse } from "next/server";
import { getRuntimeEnv } from "@/server/config/env";
import {
  getLatestSyncRun,
  resolveGithubSyncConfig,
} from "@/server/github/workflow-client";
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

  const config = resolveGithubSyncConfig(getRuntimeEnv());
  if (!config) {
    return NextResponse.json(
      {
        configured: false,
        state: "unconfigured",
        runId: null,
        startedAt: null,
        updatedAt: null,
        htmlUrl: null,
      },
      { status: 200 },
    );
  }

  try {
    const latest = await getLatestSyncRun(config);
    return NextResponse.json(
      {
        configured: true,
        ...latest,
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "SYNC_STATUS_UNAVAILABLE",
          message: "Unable to query Garmin sync workflow status.",
        },
      },
      { status: 502 },
    );
  }
}
