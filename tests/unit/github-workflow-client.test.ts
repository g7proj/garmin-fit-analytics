import { describe, expect, it, vi } from "vitest";
import { getRuntimeEnv } from "@/server/config/env";
import {
  dispatchSyncWorkflow,
  getLatestSyncRun,
  resolveGithubSyncConfig,
} from "@/server/github/workflow-client";

describe("github workflow sync client", () => {
  it("returns null config when GITHUB_SYNC_TOKEN or GITHUB_SYNC_REPO is missing", () => {
    const env = getRuntimeEnv({ NODE_ENV: "test" });
    expect(resolveGithubSyncConfig(env)).toBeNull();
  });

  it("parses valid GitHub sync config from runtime env", () => {
    const env = getRuntimeEnv({
      NODE_ENV: "test",
      GITHUB_SYNC_TOKEN: "github_pat_test",
      GITHUB_SYNC_REPO: "g7proj/garmin-fit-analytics",
    });
    expect(resolveGithubSyncConfig(env)).toEqual({
      token: "github_pat_test",
      repo: "g7proj/garmin-fit-analytics",
      workflow: "garmin-sync.yml",
      ref: "main",
    });
  });

  it("maps GitHub workflow run states accurately", async () => {
    const config = {
      token: "github_pat_test",
      repo: "g7proj/garmin-fit-analytics",
      workflow: "garmin-sync.yml",
      ref: "main",
    };

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          workflow_runs: [
            {
              id: 12345,
              status: "in_progress",
              conclusion: null,
              created_at: "2026-12-04T20:00:00Z",
              updated_at: "2026-12-04T20:01:00Z",
              html_url: "https://github.com/g7proj/garmin-fit-analytics/actions/runs/12345",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const run = await getLatestSyncRun(config, mockFetch);
    expect(run.state).toBe("running");
    expect(run.runId).toBe(12345);
  });

  it("dispatches workflow_dispatch with stringified inputs", async () => {
    const config = {
      token: "github_pat_test",
      repo: "g7proj/garmin-fit-analytics",
      workflow: "garmin-sync.yml",
      ref: "main",
    };

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await dispatchSyncWorkflow(config, { days: 7, biometricsDays: 5 }, mockFetch);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] ?? [];
    expect(url).toBe(
      "https://api.github.com/repos/g7proj/garmin-fit-analytics/actions/workflows/garmin-sync.yml/dispatches",
    );
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      ref: "main",
      inputs: { days: "7", biometrics_days: "5" },
    });
  });

  it("throws without leaking token when GitHub API returns an error", async () => {
    const config = {
      token: "super_secret_pat_value",
      repo: "g7proj/garmin-fit-analytics",
      workflow: "garmin-sync.yml",
      ref: "main",
    };

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));

    await expect(getLatestSyncRun(config, mockFetch)).rejects.toThrow(/HTTP 401/);
  });
});
