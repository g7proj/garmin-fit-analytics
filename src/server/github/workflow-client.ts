import { z } from "zod";
import type { RuntimeEnv } from "@/server/config/env";

export type SyncWorkflowState =
  | "unconfigured"
  | "idle"
  | "queued"
  | "running"
  | "success"
  | "failure";

export interface LatestSyncRun {
  readonly state: Exclude<SyncWorkflowState, "unconfigured">;
  readonly runId: number | null;
  readonly startedAt: string | null;
  readonly updatedAt: string | null;
  readonly htmlUrl: string | null;
}

export interface GithubSyncConfig {
  readonly token: string;
  readonly repo: string;
  readonly workflow: string;
  readonly ref: string;
}

const GithubRunSchema = z.object({
  id: z.number().int().positive(),
  status: z.string().nullable().optional(),
  conclusion: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  html_url: z.string().url().nullable().optional(),
});

const GithubRunsResponseSchema = z.object({
  workflow_runs: z.array(GithubRunSchema).default([]),
});

export function resolveGithubSyncConfig(env: RuntimeEnv): GithubSyncConfig | null {
  if (!env.GITHUB_SYNC_TOKEN || !env.GITHUB_SYNC_REPO) {
    return null;
  }
  return {
    token: env.GITHUB_SYNC_TOKEN,
    repo: env.GITHUB_SYNC_REPO,
    workflow: env.GITHUB_SYNC_WORKFLOW,
    ref: env.GITHUB_SYNC_REF,
  };
}

function mapGithubRunState(
  status: string | null | undefined,
  conclusion: string | null | undefined,
): LatestSyncRun["state"] {
  const s = (status ?? "").toLowerCase();
  if (s === "queued" || s === "waiting" || s === "requested" || s === "pending") {
    return "queued";
  }
  if (s === "in_progress") {
    return "running";
  }
  if (s === "completed") {
    return (conclusion ?? "").toLowerCase() === "success" ? "success" : "failure";
  }
  return "idle";
}

function buildGithubHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "garmin-fit-analytics",
  };
}

export async function getLatestSyncRun(
  config: GithubSyncConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<LatestSyncRun> {
  const url = `https://api.github.com/repos/${config.repo}/actions/workflows/${encodeURIComponent(config.workflow)}/runs?per_page=1`;
  const resp = await fetchImpl(url, {
    method: "GET",
    headers: buildGithubHeaders(config.token),
    cache: "no-store",
  });

  if (!resp.ok) {
    throw new Error(`GitHub Actions status request failed with HTTP ${resp.status}.`);
  }

  const parsed = GithubRunsResponseSchema.parse(await resp.json());
  const latest = parsed.workflow_runs[0];
  if (!latest) {
    return {
      state: "idle",
      runId: null,
      startedAt: null,
      updatedAt: null,
      htmlUrl: null,
    };
  }

  return {
    state: mapGithubRunState(latest.status, latest.conclusion),
    runId: latest.id,
    startedAt: latest.created_at ?? null,
    updatedAt: latest.updated_at ?? null,
    htmlUrl: latest.html_url ?? null,
  };
}

export async function dispatchSyncWorkflow(
  config: GithubSyncConfig,
  inputs: { readonly days: number; readonly biometricsDays: number },
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const url = `https://api.github.com/repos/${config.repo}/actions/workflows/${encodeURIComponent(config.workflow)}/dispatches`;
  const resp = await fetchImpl(url, {
    method: "POST",
    headers: {
      ...buildGithubHeaders(config.token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ref: config.ref,
      inputs: {
        days: String(inputs.days),
        biometrics_days: String(inputs.biometricsDays),
      },
    }),
  });

  if (!resp.ok) {
    throw new Error(`GitHub Actions dispatch failed with HTTP ${resp.status}.`);
  }
}
