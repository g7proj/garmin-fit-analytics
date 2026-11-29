import {
  Activity,
  Dumbbell,
  HeartPulse,
  LogIn,
  MoonStar,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import Link from "next/link";

const SUMMARY_CARDS = [
  {
    label: "Sleep & Recovery",
    metric: "8h 12m",
    detail: "Score 86 · Deep 1h 48m · REM 1h 55m",
    icon: MoonStar,
    accent: "text-sky-400",
  },
  {
    label: "Overnight HRV",
    metric: "68 ms",
    detail: "Balanced · 7d Baseline 64–71 ms · RHR 46 bpm",
    icon: HeartPulse,
    accent: "text-emerald-400",
  },
  {
    label: "Endurance Load",
    metric: "12.4 km",
    detail: "Threshold Run · 4:18 /km · TRIMP 118",
    icon: Activity,
    accent: "text-amber-400",
  },
  {
    label: "Strength & Lifting",
    metric: "6,420 kg",
    detail: "Clean & Jerk + Back Squat · 18 Working Sets",
    icon: Dumbbell,
    accent: "text-violet-400",
  },
] as const;

export default function HomePage() {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 pb-24 pt-6 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="min-w-0 flex-1">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Self-Hosted · Multi-Tenant RLS</span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            Garmin FIT Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Hybrid endurance, Olympic weightlifting, and daily systemic recovery telemetry.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign In</span>
          </Link>

          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Import .FIT / Archive</span>
            <span className="sm:hidden">Import</span>
          </button>
        </div>
      </header>

      <main className="mt-6 flex-1 space-y-6">
        <section aria-labelledby="overview-heading">
          <div className="flex items-baseline justify-between">
            <h2
              id="overview-heading"
              className="text-sm font-semibold uppercase tracking-wider text-slate-400"
            >
              Systemic &amp; Training Snapshot
            </h2>
            <span className="text-xs text-slate-500">Preview Shell · M1.1 Ready</span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SUMMARY_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.label}
                  className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-300">{card.label}</span>
                    <Icon className={`h-5 w-5 ${card.accent}`} aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-2xl font-bold tracking-tight text-slate-50">
                    {card.metric}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{card.detail}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="pipeline-status-heading"
          className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5"
        >
          <h2 id="pipeline-status-heading" className="text-base font-semibold text-slate-100">
            Architecture Layers Initialized
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-300">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span>
                <strong>Ingestion Engine:</strong> CRC-16 &amp; magic-byte `.fit` header inspector +
                Garmin epoch/semicircle converters.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sky-400" />
              <span>
                <strong>Analytics Domain:</strong> Deterministic Volume Load, Epley e1RM, Banister
                TRIMP, and 7d:28d EWMA ACWR engines.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-400" />
              <span>
                <strong>Security Boundary:</strong> Strict CSP headers, Zod environment validation,
                and zero-telemetry PWA shell.
              </span>
            </li>
          </ul>
        </section>
      </main>

      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-800 bg-slate-950/95 px-2 py-1.5 backdrop-blur sm:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {[
            { label: "Today", icon: HeartPulse, active: true },
            { label: "Workouts", icon: Activity, active: false },
            { label: "Lifting", icon: Dumbbell, active: false },
            { label: "Sleep", icon: MoonStar, active: false },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                className={`flex min-h-11 flex-col items-center justify-center rounded-xl text-xs font-medium ${
                  item.active ? "text-emerald-400" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="mt-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
