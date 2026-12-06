"use client";

import {
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import {
  classifyInvitationStatus,
  DELETE_CONFIRMATION_PHRASE,
  validateAccountDeletionConfirmation,
} from "@/domain/auth/account-privacy";

interface AccountSummaryResponse {
  readonly account: {
    readonly userId: string;
    readonly email: string | null;
    readonly createdAt: string | null;
    readonly displayName: string | null;
    readonly role: "member" | "instance_admin";
    readonly defaultTimezone: string;
    readonly unitPreference: "metric" | "imperial";
  };
  readonly security: {
    readonly registrationMode: string;
    readonly rlsEnforced: boolean;
    readonly zeroExternalTelemetry: boolean;
    readonly sessionMode: string;
  };
  readonly counts: {
    readonly workouts: number;
    readonly sleepRecords: number;
    readonly dailyBiometrics: number;
    readonly trainingGoals: number;
    readonly activeHealthConnectTokens: number;
    readonly invitations: number;
  };
}

interface InvitationItem {
  readonly id: string;
  readonly invited_email: string | null;
  readonly expires_at: string;
  readonly redeemed_at: string | null;
  readonly created_at: string;
}

interface AccountPrivacyModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly locale: Locale;
  readonly dict: UiDictionary;
  readonly onAccountDeleted: () => void;
}

export function AccountPrivacyModal({
  isOpen,
  onClose,
  locale,
  dict,
  onAccountDeleted,
}: AccountPrivacyModalProps) {
  if (!isOpen) return null;
  return (
    <AccountPrivacyDialog
      onClose={onClose}
      locale={locale}
      dict={dict}
      onAccountDeleted={onAccountDeleted}
    />
  );
}

function AccountPrivacyDialog({
  onClose,
  locale,
  dict,
  onAccountDeleted,
}: Omit<AccountPrivacyModalProps, "isOpen">) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<AccountSummaryResponse | null>(null);
  const [invitations, setInvitations] = useState<readonly InvitationItem[]>([]);

  // Export state
  const [includeStreams, setIncludeStreams] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Invitation creation state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteDays, setInviteDays] = useState<number>(7);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [newInviteSecret, setNewInviteSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Account deletion state
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/v1/account/summary", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) {
            setErrorMsg(
              isIt
                ? "Impossibile caricare il riepilogo account."
                : "Failed to load account summary.",
            );
          }
          return;
        }
        const data = (await res.json()) as AccountSummaryResponse;
        if (!cancelled) setSummary(data);

        if (data.account.role === "instance_admin") {
          const invRes = await fetch("/api/v1/invitations", { cache: "no-store" });
          if (invRes.ok && !cancelled) {
            const invJson = (await invRes.json()) as { invitations?: InvitationItem[] };
            setInvitations(invJson.invitations ?? []);
          }
        }
      } catch {
        if (!cancelled) {
          setErrorMsg(
            isIt
              ? "Errore di rete nel caricamento account."
              : "Network error loading account.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [isIt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleExportJson() {
    setExporting(true);
    setErrorMsg(null);
    try {
      const url = `/api/v1/account/export?includeStreams=${includeStreams ? "true" : "false"}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        setErrorMsg(isIt ? "Esportazione dati non riuscita." : "Failed to export data archive.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const nameMatch = /filename="([^"]+)"/.exec(disposition);
      const filename =
        nameMatch?.[1] ??
        `garmin-fit-analytics-export-${new Date().toISOString().slice(0, 10)}.json`;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch {
      setErrorMsg(isIt ? "Errore durante il download dell'export." : "Download error during export.");
    } finally {
      setExporting(false);
    }
  }

  async function handleCreateInvitation(e: React.FormEvent) {
    e.preventDefault();
    setCreatingInvite(true);
    setErrorMsg(null);
    setNewInviteSecret(null);
    setCopiedSecret(false);
    try {
      const trimmedEmail = inviteEmail.trim();
      const res = await fetch("/api/v1/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invitedEmail: trimmedEmail.length > 0 ? trimmedEmail : null,
          expiresInDays: inviteDays,
        }),
      });
      const json = (await res.json()) as {
        invitation?: InvitationItem;
        secret?: string;
        error?: { message?: string };
      };
      if (!res.ok || !json.invitation || !json.secret) {
        setErrorMsg(
          json.error?.message ??
            (isIt ? "Impossibile generare il token invito." : "Unable to create invitation token."),
        );
        return;
      }
      setInvitations((prev) => [json.invitation as InvitationItem, ...prev]);
      setNewInviteSecret(json.secret);
      setInviteEmail("");
    } catch {
      setErrorMsg(isIt ? "Errore nella creazione invito." : "Network error creating invitation.");
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleRevokeInvitation(tokenId: string) {
    setRevokingId(tokenId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/invitations/${tokenId}`, { method: "DELETE" });
      if (res.ok) {
        setInvitations((prev) => prev.filter((item) => item.id !== tokenId));
      } else {
        setErrorMsg(isIt ? "Revoca invito non riuscita." : "Unable to revoke invitation.");
      }
    } catch {
      setErrorMsg(isIt ? "Errore nella revoca invito." : "Network error revoking invitation.");
    } finally {
      setRevokingId(null);
    }
  }

  async function handleCopySecret() {
    if (!newInviteSecret) return;
    try {
      await navigator.clipboard.writeText(newInviteSecret);
      setCopiedSecret(true);
    } catch {
      // Clipboard fallback unavailable
    }
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!summary?.account.email) return;

    const validation = validateAccountDeletionConfirmation({
      expectedEmail: summary.account.email,
      confirmEmail,
      confirmationPhrase: confirmPhrase,
    });
    if (!validation.ok) {
      setDeleteError(
        validation.code === "EMAIL_MISMATCH"
          ? isIt
            ? "L'email inserita non corrisponde a quella dell'account."
            : "Confirmation email does not match your account email."
          : isIt
            ? `Digita esattamente "${DELETE_CONFIRMATION_PHRASE}".`
            : `Please type "${DELETE_CONFIRMATION_PHRASE}" exactly.`,
      );
      return;
    }

    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/v1/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmEmail: confirmEmail.trim(),
          confirmationPhrase: confirmPhrase.trim(),
        }),
      });
      const json = (await res.json()) as { deleted?: boolean; error?: { message?: string } };
      if (!res.ok || !json.deleted) {
        setDeleteError(
          json.error?.message ??
            (isIt ? "Eliminazione account non riuscita." : "Unable to delete account."),
        );
        return;
      }
      onAccountDeleted();
    } catch {
      setDeleteError(
        isIt ? "Errore di rete durante l'eliminazione." : "Network error deleting account.",
      );
    } finally {
      setDeletingAccount(false);
    }
  }

  const canConfirmDelete = Boolean(
    summary?.account.email &&
      validateAccountDeletionConfirmation({
        expectedEmail: summary.account.email,
        confirmEmail,
        confirmationPhrase: confirmPhrase,
      }).ok,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isIt ? "Account e Privacy" : "Account & Privacy"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-indigo-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {isIt ? "Account, Sicurezza & Privacy" : "Account, Security & Privacy"}
            </h2>
            <MetricTooltip copy={dict.tooltips.account_privacy} labels={tooltipLabels} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isIt ? "Chiudi pannello" : "Close dialog"}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300"
            >
              {errorMsg}
            </div>
          )}

          {loading && !summary ? (
            <div className="flex items-center gap-2 py-8 text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>{isIt ? "Caricamento stato account..." : "Loading account details..."}</span>
            </div>
          ) : summary ? (
            <>
              {/* 1. Security & Account Summary */}
              <section className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {summary.account.displayName ?? summary.account.email ?? "Authenticated Tenant"}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {summary.account.email} · {summary.account.defaultTimezone}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:text-indigo-300">
                      {summary.account.role === "instance_admin" ? "Instance Admin" : "Member"}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      FORCE RLS · Zero Telemetry
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded bg-[var(--bg-surface)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {isIt ? "Allenamenti" : "Workouts"}
                    </div>
                    <div className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {summary.counts.workouts}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {isIt ? "Notti Sonno" : "Sleep Nights"}
                    </div>
                    <div className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {summary.counts.sleepRecords}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {isIt ? "Giorni Bio" : "Bio Days"}
                    </div>
                    <div className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {summary.counts.dailyBiometrics}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {isIt ? "Obiettivi" : "Goals"}
                    </div>
                    <div className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {summary.counts.trainingGoals}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--bg-surface)] p-2">
                    <div className="text-[10px] text-[var(--text-muted)]">Health Connect</div>
                    <div className="text-sm font-bold tabular-nums text-[var(--text-primary)]">
                      {summary.counts.activeHealthConnectTokens}{" "}
                      <span className="text-[10px] font-normal text-[var(--text-muted)]">
                        {isIt ? "attivi" : "active"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--text-muted)]">
                  {isIt ? "Modalità registrazione istanza:" : "Registration policy:"}{" "}
                  <strong className="font-mono text-[var(--text-secondary)]">
                    {summary.security.registrationMode}
                  </strong>
                </div>
              </section>

              {/* 2. GDPR Data Portability / Export */}
              <section className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      {isIt ? "Esportazione Completa Dati (JSON)" : "Full Data Portability Export (JSON)"}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {isIt
                        ? "Scarica profilo, allenamenti, lap, serie pesi, sonno, biometria e obiettivi in formato portabile."
                        : "Download profile, workouts, laps, lifting sets, sleep, biometrics, and goals as JSON."}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleExportJson()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
                  >
                    {exporting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isIt ? "Scarica JSON" : "Download JSON"}</span>
                  </button>
                </div>
                <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={includeStreams}
                    onChange={(e) => setIncludeStreams(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border-strong)]"
                  />
                  <span>
                    {isIt
                      ? "Includi serie ad alta frequenza (stream 1Hz corsa e stream notturni sonno)"
                      : "Include high-frequency 1Hz workout & overnight sleep streams"}
                  </span>
                </label>
              </section>

              {/* 3. Instance Admin Invitations */}
              <section className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    {isIt ? "Gestione Inviti Istanza" : "Instance Invitation Tokens"}
                  </h3>
                </div>

                {summary.account.role !== "instance_admin" ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isIt
                      ? "La generazione dei token di invito è riservata agli utenti con ruolo instance_admin in tenant_profiles."
                      : "Generating invitation tokens requires the instance_admin role on tenant_profiles."}
                  </p>
                ) : (
                  <>
                    <form
                      onSubmit={(e) => void handleCreateInvitation(e)}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <label className="flex min-w-[180px] flex-1 flex-col gap-1">
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {isIt ? "Email invitato (opzionale)" : "Invited email (optional)"}
                        </span>
                        <input
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="athlete@example.com"
                          className="min-h-11 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {isIt ? "Scadenza" : "Expiry"}
                        </span>
                        <select
                          value={inviteDays}
                          onChange={(e) => setInviteDays(Number(e.target.value))}
                          className="min-h-11 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
                        >
                          <option value={7}>{isIt ? "7 giorni" : "7 days"}</option>
                          <option value={14}>{isIt ? "14 giorni" : "14 days"}</option>
                          <option value={30}>{isIt ? "30 giorni" : "30 days"}</option>
                        </select>
                      </label>
                      <button
                        type="submit"
                        disabled={creatingInvite}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isIt ? "Genera Invito" : "Create Invite"}</span>
                      </button>
                    </form>

                    {newInviteSecret && (
                      <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5">
                        <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {isIt
                            ? "Codice invito monouso (copialo ora, non verrà mostrato di nuovo):"
                            : "One-time invitation code (copy now, it cannot be viewed again):"}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <code className="flex-1 break-all rounded bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]">
                            {newInviteSecret}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopySecret()}
                            className="inline-flex min-h-11 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            {copiedSecret ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{copiedSecret ? (isIt ? "Copiato" : "Copied") : isIt ? "Copia" : "Copy"}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {invitations.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11px] tabular-nums">
                          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                            <tr>
                              <th className="py-1.5 pr-2">{isIt ? "Destinatario" : "Recipient"}</th>
                              <th className="py-1.5 pr-2">{isIt ? "Stato" : "Status"}</th>
                              <th className="py-1.5 pr-2">{isIt ? "Scadenza" : "Expires"}</th>
                              <th className="py-1.5 text-right">{isIt ? "Azione" : "Action"}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]">
                            {invitations.map((inv) => {
                              const status = classifyInvitationStatus(inv);
                              return (
                                <tr key={inv.id}>
                                  <td className="py-1.5 pr-2 text-[var(--text-primary)]">
                                    {inv.invited_email ?? (isIt ? "Qualsiasi email" : "Any email")}
                                  </td>
                                  <td className="py-1.5 pr-2">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        status === "active"
                                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                          : status === "redeemed"
                                            ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                            : "bg-zinc-500/15 text-[var(--text-muted)]"
                                      }`}
                                    >
                                      {status === "active"
                                        ? isIt
                                          ? "Attivo"
                                          : "Active"
                                        : status === "redeemed"
                                          ? isIt
                                            ? "Usato"
                                            : "Redeemed"
                                          : isIt
                                            ? "Scaduto"
                                            : "Expired"}
                                    </span>
                                  </td>
                                  <td className="py-1.5 pr-2 text-[var(--text-muted)]">
                                    {inv.expires_at.slice(0, 10)}
                                  </td>
                                  <td className="py-1.5 text-right">
                                    {inv.redeemed_at === null && (
                                      <button
                                        type="button"
                                        disabled={revokingId === inv.id}
                                        onClick={() => void handleRevokeInvitation(inv.id)}
                                        className="inline-flex min-h-9 items-center rounded px-2 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                      >
                                        {isIt ? "Revoca" : "Revoke"}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* 4. Right to Erasure (Danger Zone) */}
              <section className="space-y-2.5 rounded-lg border border-rose-500/40 bg-rose-500/5 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                      {isIt ? "Zona Pericolosa — Diritto all'Oblio" : "Danger Zone — Right to Erasure"}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {isIt
                        ? "Cancella in modo atomico e irreversibile account, workout, tracce GPS, sonno e biometria."
                        : "Atomically and irreversibly erase your account, workouts, GPS tracks, sleep, and biometrics."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDangerZone((v) => !v)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {showDangerZone
                        ? isIt
                          ? "Nascondi"
                          : "Hide"
                        : isIt
                          ? "Elimina Account..."
                          : "Delete Account..."}
                    </span>
                  </button>
                </div>

                {showDangerZone && (
                  <form onSubmit={(e) => void handleDeleteAccount(e)} className="space-y-2.5 pt-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {isIt ? "Conferma la tua email" : "Re-enter your email"}
                        </span>
                        <input
                          type="email"
                          required
                          value={confirmEmail}
                          onChange={(e) => setConfirmEmail(e.target.value)}
                          placeholder={summary.account.email ?? "email@example.com"}
                          className="min-h-11 rounded-md border border-rose-500/30 bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)]"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {isIt
                            ? `Digita ${DELETE_CONFIRMATION_PHRASE}`
                            : `Type ${DELETE_CONFIRMATION_PHRASE}`}
                        </span>
                        <input
                          type="text"
                          required
                          value={confirmPhrase}
                          onChange={(e) => setConfirmPhrase(e.target.value)}
                          placeholder={DELETE_CONFIRMATION_PHRASE}
                          className="min-h-11 rounded-md border border-rose-500/30 bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
                        />
                      </label>
                    </div>

                    {deleteError && (
                      <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        {deleteError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!canConfirmDelete || deletingAccount}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {deletingAccount ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isIt
                          ? "Conferma Eliminazione Definitiva"
                          : "Confirm Permanent Erasure"}
                      </span>
                    </button>
                  </form>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
