"use client";

import { Check, Copy, KeyRound, Loader2, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/components/ui/i18n";

interface IngestTokenSummary {
  readonly id: string;
  readonly label: string;
  readonly token_prefix: string;
  readonly created_at: string;
  readonly last_used_at: string | null;
}

interface HealthConnectWebhookPanelProps {
  readonly locale: Locale;
}

export function HealthConnectWebhookPanel({ locale }: HealthConnectWebhookPanelProps) {
  const [token, setToken] = useState<IngestTokenSummary | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [endpointUrl, setEndpointUrl] = useState<string>("/api/v1/ingest/health-connect");
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"url" | "token" | null>(null);

  const loadToken = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/ingest/health-connect/token", { cache: "no-store" });
      if (!res.ok) {
        setErrorMsg(
          locale === "it"
            ? "Impossibile verificare lo stato del token."
            : "Unable to check token status.",
        );
        return;
      }
      const json = (await res.json()) as { token?: IngestTokenSummary | null };
      setToken(json.token ?? null);
      setErrorMsg(null);
    } catch {
      setErrorMsg(
        locale === "it"
          ? "Errore di rete nel caricamento del token."
          : "Network error loading token.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setEndpointUrl(`${window.location.origin}/api/v1/ingest/health-connect`);
      void loadToken();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loadToken]);

  async function handleGenerateOrRotate() {
    setIsMutating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/ingest/health-connect/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Android Health Connect" }),
      });
      if (!res.ok) {
        setErrorMsg(
          locale === "it"
            ? "Generazione token non riuscita."
            : "Failed to generate token.",
        );
        return;
      }
      const json = (await res.json()) as {
        token?: IngestTokenSummary | null;
        secret?: string;
      };
      setToken(json.token ?? null);
      setSecret(json.secret ?? null);
    } catch {
      setErrorMsg(
        locale === "it"
          ? "Errore di rete durante la generazione del token."
          : "Network error generating token.",
      );
    } finally {
      setIsMutating(false);
    }
  }

  async function handleRevoke() {
    setIsMutating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/ingest/health-connect/token", {
        method: "DELETE",
      });
      if (!res.ok) {
        setErrorMsg(
          locale === "it"
            ? "Revoca token non riuscita."
            : "Failed to revoke token.",
        );
        return;
      }
      setToken(null);
      setSecret(null);
    } catch {
      setErrorMsg(
        locale === "it"
          ? "Errore di rete durante la revoca."
          : "Network error revoking token.",
      );
    } finally {
      setIsMutating(false);
    }
  }

  async function copyText(value: string, field: "url" | "token") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      setErrorMsg(
        locale === "it"
          ? "Copia negli appunti non disponibile."
          : "Clipboard copy unavailable.",
      );
    }
  }

  return (
    <section className="mt-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Smartphone
            className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {locale === "it"
                ? "Webhook Health Connect (Android)"
                : "Health Connect Webhook (Android)"}
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              {locale === "it"
                ? "Invia peso e % massa grassa da Android (HC Webhook / MacroDroid) direttamente al tuo profilo."
                : "Push weight and body fat % from Android (HC Webhook / MacroDroid) directly to your profile."}
            </p>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-md bg-[var(--bg-surface-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>{locale === "it" ? "Verifica stato token..." : "Checking token status..."}</span>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-indigo-500" aria-hidden="true" />
              {token ? (
                <span>
                  {locale === "it" ? "Token attivo:" : "Active token:"}{" "}
                  <code className="rounded bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    {token.token_prefix}…
                  </code>
                </span>
              ) : (
                <span>
                  {locale === "it"
                    ? "Nessun token webhook configurato"
                    : "No webhook token configured"}
                </span>
              )}
            </div>
            {token?.last_used_at && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {locale === "it" ? "Ultimo uso:" : "Last used:"}{" "}
                {token.last_used_at.slice(0, 10)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isMutating}
              onClick={() => void handleGenerateOrRotate()}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-500/20 disabled:opacity-60 dark:text-indigo-200"
            >
              {isMutating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {token
                  ? locale === "it"
                    ? "Rigenera token"
                    : "Rotate token"
                  : locale === "it"
                    ? "Genera token"
                    : "Generate token"}
              </span>
            </button>

            {token && (
              <button
                type="button"
                disabled={isMutating}
                onClick={() => void handleRevoke()}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/20 disabled:opacity-60 dark:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{locale === "it" ? "Revoca" : "Revoke"}</span>
              </button>
            )}
          </div>

          {secret && (
            <div className="space-y-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2">
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-200">
                {locale === "it"
                  ? "Copia ora il token (mostrato una sola volta):"
                  : "Copy your token now (shown only once):"}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]">
                  {secret}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(secret, "token")}
                  aria-label={locale === "it" ? "Copia token" : "Copy token"}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {copiedField === "token" ? (
                    <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              Endpoint URL (POST JSON)
            </div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]">
                {endpointUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyText(endpointUrl, "url")}
                aria-label={locale === "it" ? "Copia URL endpoint" : "Copy endpoint URL"}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                {copiedField === "url" ? (
                  <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <pre className="overflow-x-auto rounded bg-[var(--bg-surface)] p-2 font-mono text-[10px] leading-relaxed text-[var(--text-secondary)]">
            {`Authorization: Bearer <token>\n{"weight": [{"kg": 74.2, "time": "2026-12-06T07:30:00Z"}]}`}
          </pre>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      )}
    </section>
  );
}
