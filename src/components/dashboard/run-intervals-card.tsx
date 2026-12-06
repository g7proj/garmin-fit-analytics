"use client";

import { Repeat } from "lucide-react";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { RunIntervalAnalysis } from "@/domain/analytics/running-weather-intervals";

interface RunIntervalsCardProps {
  readonly analysis: RunIntervalAnalysis;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

export function RunIntervalsCard({
  analysis,
  locale,
  dict,
}: RunIntervalsCardProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const fadeColor =
    analysis.paceFadePct === null
      ? "text-[var(--text-primary)]"
      : analysis.paceFadePct <= 1.5
        ? "text-emerald-600 dark:text-emerald-400"
        : analysis.paceFadePct <= 4.0
          ? "text-amber-600 dark:text-amber-400"
          : "text-rose-600 dark:text-rose-400";

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Repeat className="h-4 w-4 text-rose-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isIt ? "Ripetute & Intervalli Rilevati" : "Detected Intervals & Repeats"}
          </h3>
          <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-rose-700 dark:text-rose-300">
            {analysis.summaryLabel}
          </span>
          <MetricTooltip copy={dict.tooltips.interval_detection} labels={tooltipLabels} />
        </div>

        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
          {analysis.source === "structured_laps"
            ? isIt
              ? "Lap Strutturati"
              : "Structured Laps"
            : isIt
              ? "Auto-Stream 1Hz"
              : "1Hz Velocity Stream"}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Passo Medio Lavoro" : "Avg Work Pace"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {formatPaceSecPerKm(analysis.avgWorkPaceSecPerKm)}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {analysis.fastestWorkPaceSecPerKm !== null
              ? `${isIt ? "Picco" : "Best"} ${formatPaceSecPerKm(analysis.fastestWorkPaceSecPerKm)}`
              : "—"}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Tenuta (Fade)" : "Pace Fade"}
          </div>
          <div className={`mt-0.5 text-base font-bold tabular-nums ${fadeColor}`}>
            {analysis.paceFadePct !== null
              ? `${analysis.paceFadePct > 0 ? "+" : ""}${analysis.paceFadePct}%`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {analysis.paceFadePct !== null
              ? analysis.paceFadePct <= 0
                ? isIt
                  ? "Chiusura in progressione"
                  : "Negative / strong finish"
                : analysis.paceFadePct <= 2.5
                  ? isIt
                    ? "Ritmo costante"
                    : "Consistent splits"
                  : isIt
                    ? "Calo finale"
                    : "Late fade"
              : "—"}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "FC Media Lavoro" : "Avg Work HR"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {analysis.avgWorkHrBpm !== null ? `${analysis.avgWorkHrBpm} bpm` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {(analysis.totalWorkDistance_m / 1000).toFixed(2)} km ·{" "}
            {formatDuration(analysis.totalWorkDuration_sec)}
          </div>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
          <div className="text-[var(--text-muted)]">
            {isIt ? "Recupero FC (60s)" : "HR Recovery (60s)"}
          </div>
          <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
            {analysis.avgHrr60Bpm !== null ? `-${analysis.avgHrr60Bpm} bpm` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            {analysis.avgHrr60Bpm !== null
              ? isIt
                ? "Media post-ripetuta"
                : "Post-rep avg drop"
              : isIt
                ? "Richiede stream FC 1Hz"
                : "Needs 1Hz HR stream"}
          </div>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
            <tr>
              <th className="py-1.5 pr-2 font-medium">#</th>
              <th className="py-1.5 pr-2 font-medium">{isIt ? "Dist." : "Dist."}</th>
              <th className="py-1.5 pr-2 font-medium">{isIt ? "Durata" : "Time"}</th>
              <th className="py-1.5 pr-2 font-medium">{isIt ? "Passo" : "Pace"}</th>
              <th className="py-1.5 pr-2 font-medium">{isIt ? "FC (Med/Max)" : "HR (Avg/Max)"}</th>
              <th className="py-1.5 pr-2 font-medium">{isIt ? "Recupero" : "Rest"}</th>
              <th className="py-1.5 font-medium">HRR 60s</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {analysis.reps.map((rep) => (
              <tr key={rep.repIndex} className="text-[var(--text-primary)]">
                <td className="py-1.5 pr-2 font-semibold">{rep.repIndex}</td>
                <td className="py-1.5 pr-2">{rep.distance_m} m</td>
                <td className="py-1.5 pr-2">{formatDuration(rep.duration_sec)}</td>
                <td className="py-1.5 pr-2 font-semibold">
                  {formatPaceSecPerKm(rep.paceSecPerKm)}
                </td>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">
                  {rep.avgHrBpm ?? "—"} / {rep.maxHrBpm ?? "—"}
                </td>
                <td className="py-1.5 pr-2 text-[var(--text-muted)]">
                  {rep.recoveryDurationSec !== null ? formatDuration(rep.recoveryDurationSec) : "—"}
                </td>
                <td className="py-1.5 text-emerald-600 dark:text-emerald-400">
                  {rep.hrr60Bpm !== null ? `-${rep.hrr60Bpm} bpm` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
