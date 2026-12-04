"use client";

import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { SyncWorkflowState } from "@/server/github/workflow-client";

interface SyncButtonProps {
  readonly isAuthenticatedDb: boolean;
  readonly dict: UiDictionary;
  readonly onSyncCompleted: () => Promise<boolean>;
}

interface SyncStatusResponse {
  readonly configured: boolean;
  readonly state: SyncWorkflowState;
  readonly htmlUrl?: string | null;
}

const POLL_INTERVAL_MS = 10_000;

export function SyncButton({
  isAuthenticatedDb,
  dict,
  onSyncCompleted,
}: SyncButtonProps) {
  const [configured, setConfigured] = useState(false);
  const [state, setState] = useState<SyncWorkflowState>("idle");
  const [runUrl, setRunUrl] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isTriggering, setIsTriggering] = useState(false);
  const prevStateRef = useRef<SyncWorkflowState>("idle");
  const onSyncCompletedRef = useRef(onSyncCompleted);
  useEffect(() => {
    onSyncCompletedRef.current = onSyncCompleted;
  }, [onSyncCompleted]);

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/sync/status", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as SyncStatusResponse;
      setConfigured(Boolean(json.configured));
      setRunUrl(json.htmlUrl ?? null);
      const nextState = json.state;
      const wasActive =
        prevStateRef.current === "queued" || prevStateRef.current === "running";
      prevStateRef.current = nextState;
      setState(nextState);
      if (wasActive && nextState === "success") {
        setStatusNote(dict.labels.garminSyncDone);
        await onSyncCompletedRef.current();
      } else if (wasActive && nextState === "failure") {
        setStatusNote(dict.labels.garminSyncFailed);
      }
    } catch {
      // Keep current UI state if status polling fails transiently.
    }
  }, [dict.labels.garminSyncDone, dict.labels.garminSyncFailed]);

  useEffect(() => {
    if (!isAuthenticatedDb) {
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchStatus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isAuthenticatedDb, fetchStatus]);

  useEffect(() => {
    if (!configured || (state !== "queued" && state !== "running")) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [configured, state, fetchStatus]);

  async function handleTrigger() {
    setIsTriggering(true);
    setStatusNote(null);
    try {
      const res = await fetch("/api/v1/sync/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: 7, biometricsDays: 5 }),
      });
      if (res.status === 202 || res.status === 409) {
        const next: SyncWorkflowState = res.status === 202 ? "queued" : "running";
        prevStateRef.current = next;
        setState(next);
        return;
      }
      if (res.status === 429) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setStatusNote(errJson?.error?.message ?? "Cooldown");
        return;
      }
      setStatusNote(dict.labels.garminSyncFailed);
    } catch {
      setStatusNote(dict.labels.garminSyncFailed);
    } finally {
      setIsTriggering(false);
    }
  }

  if (!isAuthenticatedDb || !configured) {
    return null;
  }

  const isActive = isTriggering || state === "queued" || state === "running";
  const buttonLabel = isTriggering || state === "queued"
    ? dict.labels.garminSyncQueued
    : state === "running"
      ? dict.labels.garminSyncRunning
      : dict.labels.garminSyncBtn;

  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={isActive}
        onClick={() => void handleTrigger()}
        aria-label={buttonLabel}
        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition ${
          isActive
            ? "cursor-wait border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
        }`}
      >
        {isActive ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>{buttonLabel}</span>
      </button>

      {statusNote && (
        <span
          className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium ${
            state === "failure"
              ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          {state === "failure" ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          {runUrl && state === "failure" ? (
            <a
              href={runUrl}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              {statusNote}
            </a>
          ) : (
            <span>{statusNote}</span>
          )}
        </span>
      )}

      <MetricTooltip
        copy={dict.tooltips.sync_garmin}
        labels={tooltipLabels}
        align="right"
      />
    </div>
  );
}
