"use client";

import { KeyRound, Lock, ShieldCheck, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { RegistrationMode } from "@/domain/auth/registration-policy";

interface AuthFormProps {
  readonly registrationMode: RegistrationMode;
}

export function AuthForm({ registrationMode }: AuthFormProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [invitationToken, setInvitationToken] = useState("");
  const [unitPreference, setUnitPreference] = useState<"metric" | "imperial">("metric");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canRegister = registrationMode !== "closed";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const resolvedTimezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

      const endpoint =
        tab === "login" ? "/api/v1/auth/login" : "/api/v1/auth/signup";
      const payload =
        tab === "login"
          ? { email, password }
          : {
              displayName,
              email,
              password,
              defaultTimezone: resolvedTimezone,
              unitPreference,
              ...(invitationToken.trim().length > 0
                ? { invitationToken: invitationToken.trim() }
                : {}),
            };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body: unknown = await response.json();
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "object" &&
          body.error !== null &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "Authentication request failed.";
        setErrorMessage(message);
        return;
      }

      if (
        typeof body === "object" &&
        body !== null &&
        "status" in body &&
        body.status === "confirmation_required"
      ) {
        setStatusMessage("Check your inbox to confirm your account before signing in.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setErrorMessage("Network error while contacting authentication server.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
      <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Tenant-Isolated Biometric Vault · PostgreSQL RLS</span>
      </div>

      <h1 className="mt-2 text-xl font-semibold text-slate-50">
        {tab === "login" ? "Sign in to your account" : "Create athlete tenant"}
      </h1>
      <p className="mt-1 text-xs text-slate-400">
        {registrationMode === "invite_only"
          ? "Invite-only instance: new accounts require an administrator invitation token."
          : registrationMode === "closed"
            ? "Private instance: new account registration is currently closed."
            : "Open self-hosted instance: create an isolated athlete profile."}
      </p>

      {canRegister && (
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "login"}
            onClick={() => {
              setTab("login");
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
              tab === "login"
                ? "bg-slate-800 text-slate-50"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>Sign In</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "signup"}
            onClick={() => {
              setTab("signup");
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-medium transition ${
              tab === "signup"
                ? "bg-slate-800 text-slate-50"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>Register</span>
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
        {tab === "signup" && (
          <div>
            <label
              htmlFor="display-name"
              className="block text-xs font-medium text-slate-300"
            >
              Athlete Display Name
            </label>
            <input
              id="display-name"
              name="displayName"
              type="text"
              required
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Alex Rivera"
              className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label htmlFor="email" className="block text-xs font-medium text-slate-300">
            Email Address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="athlete@example.com"
            className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-xs font-medium text-slate-300">
            Password {tab === "signup" && <span className="text-slate-500">(min 12 chars)</span>}
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={tab === "signup" ? 12 : 8}
            autoComplete={tab === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>

        {tab === "signup" && (
          <>
            <div>
              <label
                htmlFor="unit-preference"
                className="block text-xs font-medium text-slate-300"
              >
                Preferred Units
              </label>
              <select
                id="unit-preference"
                name="unitPreference"
                value={unitPreference}
                onChange={(e) =>
                  setUnitPreference(e.target.value === "imperial" ? "imperial" : "metric")
                }
                className="mt-1.5 block min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none"
              >
                <option value="metric">Metric (km, kg, min/km)</option>
                <option value="imperial">Imperial (mi, lb, min/mi)</option>
              </select>
            </div>

            {registrationMode === "invite_only" && (
              <div>
                <label
                  htmlFor="invitation-token"
                  className="flex items-center gap-1.5 text-xs font-medium text-amber-300"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Invitation Token</span>
                </label>
                <input
                  id="invitation-token"
                  name="invitationToken"
                  type="text"
                  required
                  autoComplete="off"
                  value={invitationToken}
                  onChange={(e) => setInvitationToken(e.target.value)}
                  placeholder="Paste one-time invite secret"
                  className="mt-1.5 block min-h-11 w-full rounded-xl border border-amber-500/40 bg-slate-950 px-3.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>
            )}
          </>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
          >
            {statusMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting
            ? "Verifying..."
            : tab === "login"
              ? "Sign In"
              : "Create Isolated Account"}
        </button>
      </form>
    </div>
  );
}
