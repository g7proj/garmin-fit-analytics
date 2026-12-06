"use client";

import { AlertTriangle, Flame, Scale } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { Locale, MetricTooltipCopy, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import {
  buildBodyCompositionAnalytics,
  type BodyCompositionSeriesPoint,
} from "@/domain/analytics/body-composition-analytics";
import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";
import type { WellnessKpiSummary } from "@/domain/biometrics/wellness-insights";

interface BodyCompositionPanelProps {
  readonly dailyBiometrics: readonly ParsedDailyBiometricDto[];
  readonly wellnessKpis: WellnessKpiSummary;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

function resolveSvgX(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number,
  viewWidth: number,
): number | null {
  if (!svg) return null;
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(ctm.inverse()).x;
  }
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0) return null;
  return ((clientX - rect.left) / rect.width) * viewWidth;
}

function findNearestIndex(coords: readonly { x: number }[], viewX: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < coords.length; i += 1) {
    const c = coords[i];
    if (!c) continue;
    const dist = Math.abs(c.x - viewX);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

interface TooltipLabels {
  readonly what: string;
  readonly how: string;
  readonly action: string;
}

function WeightEwmaChart({
  points,
  locale,
  tooltip,
  tooltipLabels,
}: {
  readonly points: readonly BodyCompositionSeriesPoint[];
  readonly locale: Locale;
  readonly tooltip: MetricTooltipCopy;
  readonly tooltipLabels: TooltipLabels;
}) {
  const isIt = locale === "it";
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const valid = points.filter(
    (p): p is BodyCompositionSeriesPoint & { body_mass_kg: number } =>
      p.body_mass_kg !== null,
  );

  if (valid.length === 0) {
    return (
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "Peso & EWMA (7g / 14g)" : "Weight & EWMA (7d / 14d)"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="left" />
        </div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          {isIt ? "Nessun dato peso nella finestra." : "No weight samples in window."}
        </p>
      </article>
    );
  }

  const allVals = valid.flatMap((p) =>
    [p.body_mass_kg, p.ewma_7d_kg, p.ewma_14d_kg].filter(
      (v): v is number => v !== null,
    ),
  );
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(0.5, maxVal - minVal);
  const width = 280;
  const height = 84;
  const padX = 8;
  const padY = 10;

  const toX = (idx: number) =>
    valid.length <= 1 ? width / 2 : padX + (idx / (valid.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    height - padY - ((val - minVal) / span) * (height - padY * 2);

  const coords = valid.map((p, idx) => ({
    x: toX(idx),
    yMass: toY(p.body_mass_kg),
    yEwma7: p.ewma_7d_kg !== null ? toY(p.ewma_7d_kg) : null,
    yEwma14: p.ewma_14d_kg !== null ? toY(p.ewma_14d_kg) : null,
    point: p,
  }));

  const ewma7Path = coords
    .filter((c): c is typeof c & { yEwma7: number } => c.yEwma7 !== null)
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.yEwma7.toFixed(1)}`)
    .join(" ");

  const ewma14Path = coords
    .filter((c): c is typeof c & { yEwma14: number } => c.yEwma14 !== null)
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.yEwma14.toFixed(1)}`)
    .join(" ");

  const active =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < coords.length
      ? coords[hoveredIdx]
      : coords[coords.length - 1];

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "Peso & EWMA (7g / 14g)" : "Weight & EWMA (7d / 14d)"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="left" />
        </div>
        {active && (
          <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            <span className="mr-1.5 text-[11px] font-normal text-[var(--text-muted)]">
              {active.point.calendar_date.slice(5)}
            </span>
            {active.point.body_mass_kg} kg
            {active.point.ewma_7d_kg !== null ? ` · EWMA ${active.point.ewma_7d_kg}` : ""}
          </span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-24 w-full touch-none select-none overflow-visible"
        role="img"
        aria-label={isIt ? "Andamento peso ed EWMA" : "Weight and EWMA trend"}
        onPointerMove={(e) => {
          const vx = resolveSvgX(svgRef.current, e.clientX, e.clientY, width);
          if (vx !== null && coords.length > 0) setHoveredIdx(findNearestIndex(coords, vx));
        }}
        onPointerLeave={() => setHoveredIdx(null)}
      >
        {ewma14Path && (
          <path
            d={ewma14Path}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
        )}
        {ewma7Path && (
          <path
            d={ewma7Path}
            fill="none"
            stroke="#6366f1"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {coords.map((c, idx) => (
          <circle
            key={c.point.calendar_date}
            cx={c.x}
            cy={c.yMass}
            r={hoveredIdx === idx ? 3.5 : 2}
            fill="#818cf8"
            opacity={hoveredIdx === idx ? 1 : 0.75}
          />
        ))}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="tabular-nums">
          {valid[0]?.calendar_date.slice(5)} → {valid[valid.length - 1]?.calendar_date.slice(5)}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-indigo-500" /> EWMA 7g
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 border-t border-dashed border-slate-400" /> EWMA 14g
          </span>
        </span>
      </div>
    </article>
  );
}

function RecompositionChart({
  points,
  locale,
  tooltip,
  tooltipLabels,
}: {
  readonly points: readonly BodyCompositionSeriesPoint[];
  readonly locale: Locale;
  readonly tooltip: MetricTooltipCopy;
  readonly tooltipLabels: TooltipLabels;
}) {
  const isIt = locale === "it";
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const valid = points.filter(
    (p) => p.lean_mass_7d_kg !== null || p.fat_mass_7d_kg !== null,
  );

  if (valid.length === 0) {
    return (
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "Ricomposizione (Magra vs Grassa)" : "Recomposition (Lean vs Fat)"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="left" />
        </div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          {isIt
            ? "Servono dati di massa magra o % massa grassa."
            : "Requires lean mass or body fat % readings."}
        </p>
      </article>
    );
  }

  const leanVals = valid.map((p) => p.lean_mass_7d_kg).filter((v): v is number => v !== null);
  const fatVals = valid.map((p) => p.fat_mass_7d_kg).filter((v): v is number => v !== null);

  const minLean = leanVals.length > 0 ? Math.min(...leanVals) : 0;
  const spanLean = leanVals.length > 0 ? Math.max(0.5, Math.max(...leanVals) - minLean) : 1;
  const minFat = fatVals.length > 0 ? Math.min(...fatVals) : 0;
  const spanFat = fatVals.length > 0 ? Math.max(0.5, Math.max(...fatVals) - minFat) : 1;

  const width = 280;
  const height = 84;
  const padX = 8;
  const padY = 10;

  const toX = (idx: number) =>
    valid.length <= 1 ? width / 2 : padX + (idx / (valid.length - 1)) * (width - padX * 2);
  const scaleY = (val: number, min: number, span: number) =>
    height - padY - ((val - min) / span) * (height - padY * 2);

  const coords = valid.map((p, idx) => ({
    x: toX(idx),
    yLean: p.lean_mass_7d_kg !== null ? scaleY(p.lean_mass_7d_kg, minLean, spanLean) : null,
    yFat: p.fat_mass_7d_kg !== null ? scaleY(p.fat_mass_7d_kg, minFat, spanFat) : null,
    point: p,
  }));

  const leanPath = coords
    .filter((c): c is typeof c & { yLean: number } => c.yLean !== null)
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.yLean.toFixed(1)}`)
    .join(" ");

  const fatPath = coords
    .filter((c): c is typeof c & { yFat: number } => c.yFat !== null)
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.yFat.toFixed(1)}`)
    .join(" ");

  const active =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < coords.length
      ? coords[hoveredIdx]
      : coords[coords.length - 1];

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "Ricomposizione (7g BIA)" : "Recomposition (7d BIA)"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="left" />
        </div>
        {active && (
          <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            {active.point.lean_mass_7d_kg !== null
              ? `${isIt ? "M" : "L"} ${active.point.lean_mass_7d_kg}kg`
              : ""}
            {active.point.lean_mass_7d_kg !== null && active.point.fat_mass_7d_kg !== null
              ? " · "
              : ""}
            {active.point.fat_mass_7d_kg !== null
              ? `${isIt ? "G" : "F"} ${active.point.fat_mass_7d_kg}kg`
              : ""}
          </span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-24 w-full touch-none select-none overflow-visible"
        role="img"
        aria-label={isIt ? "Grafico ricomposizione corporea" : "Body recomposition chart"}
        onPointerMove={(e) => {
          const vx = resolveSvgX(svgRef.current, e.clientX, e.clientY, width);
          if (vx !== null && coords.length > 0) setHoveredIdx(findNearestIndex(coords, vx));
        }}
        onPointerLeave={() => setHoveredIdx(null)}
      >
        {leanPath && (
          <path
            d={leanPath}
            fill="none"
            stroke="#10b981"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {fatPath && (
          <path
            d={fatPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {hoveredIdx !== null && coords[hoveredIdx] && (
          <line
            x1={coords[hoveredIdx]?.x}
            x2={coords[hoveredIdx]?.x}
            y1={padY}
            y2={height - padY}
            stroke="#94a3b8"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="tabular-nums">
          {active ? active.point.calendar_date.slice(5) : ""}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {isIt ? "Magra" : "Lean"}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            {isIt ? "Grassa" : "Fat"}
          </span>
        </span>
      </div>
    </article>
  );
}

function BodyFatPctChart({
  points,
  locale,
  tooltip,
  tooltipLabels,
}: {
  readonly points: readonly BodyCompositionSeriesPoint[];
  readonly locale: Locale;
  readonly tooltip: MetricTooltipCopy;
  readonly tooltipLabels: TooltipLabels;
}) {
  const isIt = locale === "it";
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const valid = points.filter(
    (p): p is BodyCompositionSeriesPoint & { body_fat_pct: number } =>
      p.body_fat_pct !== null,
  );

  if (valid.length === 0) {
    return (
      <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "% Massa Grassa" : "Body Fat %"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="right" />
        </div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          {isIt ? "Nessun dato % grasso nella finestra." : "No body fat % samples in window."}
        </p>
      </article>
    );
  }

  const values = valid.map((p) => p.body_fat_pct);
  const meanPct = Math.round((values.reduce((acc, v) => acc + v, 0) / values.length) * 10) / 10;
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(0.5, maxVal - minVal);
  const width = 280;
  const height = 84;
  const padX = 8;
  const padY = 10;

  const toX = (idx: number) =>
    valid.length <= 1 ? width / 2 : padX + (idx / (valid.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    height - padY - ((val - minVal) / span) * (height - padY * 2);

  const coords = valid.map((p, idx) => ({
    x: toX(idx),
    y: toY(p.body_fat_pct),
    point: p,
  }));

  const pathD = coords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");

  const meanY = toY(meanPct);
  const active =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < coords.length
      ? coords[hoveredIdx]
      : coords[coords.length - 1];

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
          <span>{isIt ? "% Massa Grassa" : "Body Fat %"}</span>
          <MetricTooltip copy={tooltip} labels={tooltipLabels} align="right" />
        </div>
        {active && (
          <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            <span className="mr-1.5 text-[11px] font-normal text-[var(--text-muted)]">
              {active.point.calendar_date.slice(5)}
            </span>
            {active.point.body_fat_pct}%
          </span>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-24 w-full touch-none select-none overflow-visible"
        role="img"
        aria-label={isIt ? "Andamento percentuale massa grassa" : "Body fat percentage trend"}
        onPointerMove={(e) => {
          const vx = resolveSvgX(svgRef.current, e.clientX, e.clientY, width);
          if (vx !== null && coords.length > 0) setHoveredIdx(findNearestIndex(coords, vx));
        }}
        onPointerLeave={() => setHoveredIdx(null)}
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={meanY}
          y2={meanY}
          stroke="#94a3b8"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
        <path
          d={pathD}
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, idx) => (
          <circle
            key={c.point.calendar_date}
            cx={c.x}
            cy={c.y}
            r={hoveredIdx === idx ? 3.5 : 2}
            fill="#f59e0b"
          />
        ))}
      </svg>

      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
        <span>
          {valid[0]?.calendar_date.slice(5)} → {valid[valid.length - 1]?.calendar_date.slice(5)}
        </span>
        <span>
          {isIt ? "Media:" : "Avg:"} {meanPct}%
        </span>
      </div>
    </article>
  );
}

export function BodyCompositionPanel({
  dailyBiometrics,
  wellnessKpis,
  locale,
  dict,
}: BodyCompositionPanelProps) {
  const isIt = locale === "it";
  const [windowDays, setWindowDays] = useState<30 | 90>(30);

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const report = useMemo(
    () =>
      buildBodyCompositionAnalytics(dailyBiometrics, {
        windowDays,
        hrvDeltaVs30dPct: wellnessKpis.hrv_delta_vs_30d_pct,
      }),
    [dailyBiometrics, windowDays, wellnessKpis.hrv_delta_vs_30d_pct],
  );

  if (report.points.length === 0) {
    return (
      <article className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-muted)]">
        {isIt
          ? "Nessuna misura di composizione corporea disponibile. Sincronizza tramite Health Connect Webhook o Garmin Connect per sbloccare EWMA peso, ricomposizione e stima TDEE."
          : "No body composition measurements yet. Sync via Health Connect Webhook or Garmin Connect to unlock weight EWMA, recomposition, and TDEE analytics."}
      </article>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <Scale className="h-4 w-4 text-indigo-500" aria-hidden="true" />
          <span>{dict.labels.bodyCompositionTitle} ({windowDays}d)</span>
          <MetricTooltip copy={dict.tooltips.body_composition} labels={tooltipLabels} />
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          {([30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              className={`min-h-11 rounded-md px-3 text-xs font-semibold transition ${
                windowDays === days
                  ? "bg-indigo-600/10 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {days}d
            </button>
          ))}
        </div>
      </div>

      {report.energyBalance.aggressiveDeficitAlert && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isIt
              ? `Deficit energetico aggressivo (${report.energyBalance.weeklyMassRatePct}%/sett) accompagnato da HRV soppressa: valuta di ridurre il deficit calorico per proteggere recupero e massa magra.`
              : `Aggressive energy deficit (${report.energyBalance.weeklyMassRatePct}%/wk) alongside suppressed HRV: consider easing the caloric deficit to protect recovery & lean mass.`}
          </span>
        </div>
      )}

      {/* 6-Tile Body Composition KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isIt ? "Peso EWMA 7g" : "7d EWMA Weight"}</span>
            <MetricTooltip copy={dict.tooltips.bc_weight_ewma} labels={tooltipLabels} align="left" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.latestEwma7dKg !== null ? `${report.latestEwma7dKg} kg` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.latestEwma14dKg !== null
              ? `14g: ${report.latestEwma14dKg} kg`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isIt ? "Ritmo / sett." : "Weekly Rate"}</span>
            <MetricTooltip copy={dict.tooltips.bc_weekly_rate} labels={tooltipLabels} align="left" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.energyBalance.weeklyMassRateKg !== null
              ? `${report.energyBalance.weeklyMassRateKg >= 0 ? "+" : ""}${report.energyBalance.weeklyMassRateKg} kg`
              : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.energyBalance.weeklyMassRatePct !== null
              ? `${report.energyBalance.weeklyMassRatePct >= 0 ? "+" : ""}${report.energyBalance.weeklyMassRatePct}% / ${isIt ? "sett" : "wk"}`
              : isIt
                ? "Servono ≥5g"
                : "Need ≥5d"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isIt ? "Massa Magra (7g)" : "Lean Mass (7d)"}</span>
            <MetricTooltip copy={dict.tooltips.bc_lean_mass} labels={tooltipLabels} align="right" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.latestLean7dKg !== null ? `${report.latestLean7dKg} kg` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.leanDeltaKg !== null
              ? `${report.leanDeltaKg >= 0 ? "+" : ""}${report.leanDeltaKg} kg (${windowDays}d)`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isIt ? "Massa Grassa (7g)" : "Fat Mass (7d)"}</span>
            <MetricTooltip copy={dict.tooltips.bc_fat_mass} labels={tooltipLabels} align="left" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.latestFatMass7dKg !== null ? `${report.latestFatMass7dKg} kg` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.fatDeltaKg !== null
              ? `${report.fatDeltaKg >= 0 ? "+" : ""}${report.fatDeltaKg} kg (${windowDays}d)`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isIt ? "Massa Ossea" : "Bone Mass"}</span>
            <MetricTooltip copy={dict.tooltips.bc_bone_mass} labels={tooltipLabels} align="right" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.latestBoneMassKg !== null ? `${report.latestBoneMassKg} kg` : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.latestBodyFatPct !== null
              ? `${isIt ? "% Grasso:" : "Body Fat:"} ${report.latestBodyFatPct}%`
              : "—"}
          </div>
        </article>

        <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <span className="flex items-center gap-1">
              <Flame className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span>{isIt ? "TDEE Stimato" : "Est. TDEE"}</span>
            </span>
            <MetricTooltip copy={dict.tooltips.bc_tdee_balance} labels={tooltipLabels} align="right" />
          </div>
          <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text-primary)]">
            {report.energyBalance.estimatedTdeeKcal !== null
              ? `${report.energyBalance.estimatedTdeeKcal} kcal`
              : report.energyBalance.latestBmrKcal !== null
                ? `BMR ${report.energyBalance.latestBmrKcal}`
                : "—"}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
            {report.energyBalance.impliedDailyBalanceKcal !== null
              ? `${isIt ? "Bilancio" : "Balance"} ${report.energyBalance.impliedDailyBalanceKcal >= 0 ? "+" : ""}${report.energyBalance.impliedDailyBalanceKcal} kcal/g`
              : report.energyBalance.avgActiveKcal7d !== null
                ? `${isIt ? "Attive 7g:" : "7d Act:"} ${report.energyBalance.avgActiveKcal7d}`
                : "—"}
          </div>
        </article>
      </div>

      {/* 3 Single-Row Charts on Desktop */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <WeightEwmaChart
          points={report.points}
          locale={locale}
          tooltip={dict.tooltips.bc_weight_ewma}
          tooltipLabels={tooltipLabels}
        />
        <RecompositionChart
          points={report.points}
          locale={locale}
          tooltip={dict.tooltips.bc_recomposition}
          tooltipLabels={tooltipLabels}
        />
        <BodyFatPctChart
          points={report.points}
          locale={locale}
          tooltip={dict.tooltips.bc_body_fat_pct}
          tooltipLabels={tooltipLabels}
        />
      </div>
    </div>
  );
}
