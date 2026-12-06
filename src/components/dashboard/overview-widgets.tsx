"use client";

import { Scale } from "lucide-react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { RecoveryCorrelationSummary } from "@/domain/analytics/correlation-forecast";
import type {
  ActionBriefReasonCode,
  BodyCompositionSummary,
  DailyActionBrief,
} from "@/domain/analytics/overview-insights";

const REASON_COPY: Record<Locale, Record<ActionBriefReasonCode, string>> = {
  en: {
    readiness_optimal: "Readiness optimal: green light for threshold or key workouts",
    readiness_moderate: "Moderate readiness: stick to steady Z2 aerobic work",
    readiness_low: "Low readiness: prioritize Z1 recovery or full rest",
    acwr_overload: "ACWR > 1.4: trim intensity to prevent overload",
    acwr_underload: "ACWR < 0.8: gradual mileage build recommended",
    respiration_elevated: "Overnight respiration elevated vs 30d baseline",
    hrv_suppressed: "HRV suppressed (>12% below 30d baseline)",
    sleep_debt_high: "7d sleep debt > 3h: prioritize earlier bedtime",
    circadian_irregular: "Irregular sleep/wake schedule (>60m SD)",
    hydration_low: "Body water dropped below 14d baseline: hydrate & refuel glycogen",
    aggressive_deficit: "Rapid weight drop (>1%/wk) with suppressed HRV: increase recovery fuel",
  },
  it: {
    readiness_optimal: "Prontezza ottimale: via libera a lavori di soglia o qualità",
    readiness_moderate: "Prontezza media: mantieni uscite aerobiche regolari in Z2",
    readiness_low: "Prontezza bassa: privilegia recupero attivo Z1 o riposo",
    acwr_overload: "ACWR > 1.4: riduci l'intensità per evitare sovraccarico",
    acwr_underload: "ACWR < 0.8: possibile ripresa graduale del volume",
    respiration_elevated: "Respirazione notturna in rialzo rispetto alla media 30g",
    hrv_suppressed: "HRV soppressa (>12% sotto la baseline 30g)",
    sleep_debt_high: "Debito di sonno 7g > 3h: anticipa l'orario del sonno",
    circadian_irregular: "Orari sonno/sveglia irregolari (>60m DS)",
    hydration_low: "Idratazione sotto baseline 14g: reintegra liquidi e carboidrati",
    aggressive_deficit: "Calo peso rapido (>1%/sett) con HRV bassa: aumenta apporto calorico",
  },
};

export function DailyActionBriefBanner({
  brief,
  locale,
}: {
  readonly brief: DailyActionBrief;
  readonly locale: Locale;
}) {
  const badgeStyle =
    brief.status === "go"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : brief.status === "caution"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300";

  const statusLabel =
    locale === "it"
      ? brief.status === "go"
        ? "Via Libera"
        : brief.status === "caution"
          ? "Cautela"
          : "Recupero"
      : brief.status === "go"
        ? "Go"
        : brief.status === "caution"
          ? "Caution"
          : "Recover";

  if (brief.reasons.length === 0) return null;

  return (
    <div className={`mt-2.5 flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-2 text-xs ${badgeStyle}`}>
      <span className="font-bold uppercase tracking-wide">{statusLabel}:</span>
      <span className="font-medium">
        {brief.reasons.map((code) => REASON_COPY[locale][code]).join(" · ")}
      </span>
    </div>
  );
}

export function CorrelationDivergingBars({
  summary,
  locale,
}: {
  readonly summary: RecoveryCorrelationSummary;
  readonly locale: Locale;
}) {
  const rows = [
    {
      label: locale === "it" ? "HRV vs. EF Corsa" : "HRV vs. Running EF",
      r: summary.pearsonHrvVsEf,
      invertGood: false,
    },
    {
      label: locale === "it" ? "Sleep Score vs. EF" : "Sleep Score vs. EF",
      r: summary.pearsonSleepVsEf,
      invertGood: false,
    },
    {
      label: locale === "it" ? "Durata Sonno vs. EF" : "Sleep Duration vs. EF",
      r: summary.pearsonSleepDurationVsEf,
      invertGood: false,
    },
    {
      label: locale === "it" ? "FC Riposo vs. EF" : "Resting HR vs. EF",
      r: summary.pearsonRhrVsEf,
      invertGood: true,
    },
    {
      label: locale === "it" ? "Body Battery vs. EF" : "Body Battery vs. EF",
      r: summary.pearsonBodyBatteryVsEf,
      invertGood: false,
    },
    {
      label: locale === "it" ? "HRV vs. Picco e1RM" : "HRV vs. Peak e1RM",
      r: summary.pearsonHrvVsE1rm,
      invertGood: false,
    },
  ].filter((row): row is { label: string; r: number; invertGood: boolean } => row.r !== null);

  if (rows.length === 0) {
    return (
      <p className="mt-2 text-xs text-[var(--text-muted)]">
        {locale === "it"
          ? "Nessuna coppia valida per calcolare r."
          : "No valid paired observations to compute r."}
      </p>
    );
  }

  return (
    <div className="mt-2.5 space-y-2 text-xs">
      {rows.map((row) => {
        const widthPct = Math.min(50, Math.round(Math.abs(row.r) * 50));
        const isNegative = row.r < 0;
        const favorable = row.invertGood ? row.r <= -0.15 : row.r >= 0.15;
        const barColor = favorable
          ? "bg-emerald-500"
          : Math.abs(row.r) < 0.15
            ? "bg-slate-400"
            : "bg-amber-500";

        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between tabular-nums">
              <span className="text-[var(--text-secondary)]">{row.label}</span>
              <span className="font-semibold text-[var(--text-primary)]">
                r = {row.r > 0 ? `+${row.r}` : row.r}
              </span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
              <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]" />
              <div
                className={`absolute inset-y-0 rounded-full ${barColor}`}
                style={{
                  width: `${widthPct}%`,
                  left: isNegative ? `${50 - widthPct}%` : "50%",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BodyCompositionCard({
  summary,
  dict,
  locale,
  onOpenComposition,
}: {
  readonly summary: BodyCompositionSummary;
  readonly dict: UiDictionary;
  readonly locale: Locale;
  readonly onOpenComposition?: (() => void) | undefined;
}) {
  const hasExtended =
    summary.latestLeanMassKg !== null ||
    summary.latestWaterMassKg !== null ||
    summary.latestBoneMassKg !== null ||
    summary.latestBmrKcal !== null;

  if (summary.latestMassKg === null && summary.avgActiveKcal7d === null && !hasExtended) {
    return null;
  }

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <Scale className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>{dict.labels.bodyCompositionTitle}</span>
          <MetricTooltip copy={dict.tooltips.body_composition} labels={tooltipLabels} />
        </div>
        <div className="flex items-center gap-2">
          {summary.latestDate && (
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {summary.latestDate}
            </span>
          )}
          {onOpenComposition && (
            <button
              type="button"
              onClick={onOpenComposition}
              className="inline-flex min-h-9 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 text-[11px] font-semibold text-indigo-600 transition hover:border-indigo-500/40 dark:text-indigo-300"
            >
              {locale === "it" ? "Vedi trend →" : "View trends →"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {locale === "it" ? "Peso attuale" : "Latest Mass"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {summary.latestMassKg !== null ? `${summary.latestMassKg} kg` : "—"}
          </div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {locale === "it" ? "Media 7g vs 14g" : "7d vs 14d Avg"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {summary.rolling7dMassKg !== null ? `${summary.rolling7dMassKg} kg` : "—"}
            {summary.massDeltaVs14dKg !== null && (
              <span className="ml-1.5 text-xs font-medium text-[var(--text-muted)]">
                ({summary.massDeltaVs14dKg >= 0 ? "+" : ""}
                {summary.massDeltaVs14dKg})
              </span>
            )}
          </div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {locale === "it" ? "Massa Grassa" : "Body Fat"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {summary.latestBodyFatPct !== null ? `${summary.latestBodyFatPct}%` : "—"}
          </div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {locale === "it" ? "Kcal Attive (7g)" : "Active Kcal (7d)"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {summary.avgActiveKcal7d !== null ? `${summary.avgActiveKcal7d}` : "—"}
          </div>
        </div>
      </div>

      {hasExtended && (
        <div
          className={`mt-2 grid grid-cols-2 gap-2 text-xs ${
            summary.latestWaterMassKg !== null ? "sm:grid-cols-4" : "sm:grid-cols-3"
          }`}
        >
          <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">
              {locale === "it" ? "Massa Magra" : "Lean Mass"}
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {summary.latestLeanMassKg !== null ? `${summary.latestLeanMassKg} kg` : "—"}
            </div>
          </div>
          {summary.latestWaterMassKg !== null && (
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
              <div className="text-[var(--text-muted)]">
                {locale === "it" ? "Acqua" : "Body Water"}
              </div>
              <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
                {summary.latestWaterMassKg} kg
                {summary.latestWaterPct !== null && (
                  <span className="ml-1 text-xs font-medium text-[var(--text-muted)]">
                    ({summary.latestWaterPct}%)
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">
              {locale === "it" ? "Massa Ossea" : "Bone Mass"}
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {summary.latestBoneMassKg !== null ? `${summary.latestBoneMassKg} kg` : "—"}
            </div>
          </div>
          <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
            <div className="text-[var(--text-muted)]">BMR</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text-primary)]">
              {summary.latestBmrKcal !== null ? `${summary.latestBmrKcal} kcal` : "—"}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
