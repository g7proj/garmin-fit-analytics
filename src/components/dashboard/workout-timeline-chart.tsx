"use client";

import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { ParsedWorkoutStreamsDto } from "@/domain/ingestion/workout-dto";

export interface TimelineHighlightWindow {
  readonly startSec: number;
  readonly endSec: number;
  readonly label: string;
}

interface WorkoutTimelineChartProps {
  readonly streams: ParsedWorkoutStreamsDto;
  readonly locale: Locale;
  readonly dict: UiDictionary;
  readonly highlightedWindow?: TimelineHighlightWindow | null | undefined;
  readonly onClearHighlight?: (() => void) | undefined;
}

type ChannelKey = "pace" | "hr" | "altitude" | "cadence" | "power";

const SVG_WIDTH = 720;
const SVG_HEIGHT = 210;
const PAD_LEFT = 46;
const PAD_RIGHT = 42;
const PAD_TOP = 14;
const PAD_BOTTOM = 24;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function sampleIndices(length: number, maxPoints = 320): number[] {
  if (length <= maxPoints) {
    return Array.from({ length }, (_, idx) => idx);
  }
  const indices: number[] = [];
  const step = (length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    indices.push(Math.round(i * step));
  }
  return indices;
}

interface SeriesBounds {
  readonly min: number;
  readonly max: number;
}

function computeBounds(
  values: readonly (number | null)[] | null,
  predicate: (v: number) => boolean,
  padMin = 0,
): SeriesBounds | null {
  if (!values) return null;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (const v of values) {
    if (v === null || !Number.isFinite(v) || !predicate(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    count += 1;
  }
  if (count < 2) return null;
  if (min === max) {
    return { min: min - Math.max(1, padMin), max: max + Math.max(1, padMin) };
  }
  return { min, max };
}

function resolveSvgX(svg: SVGSVGElement, clientX: number, clientY: number): number | null {
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    return pt.matrixTransform(ctm.inverse()).x;
  }
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0) return null;
  return ((clientX - rect.left) / rect.width) * SVG_WIDTH;
}

export function WorkoutTimelineChart({
  streams,
  locale,
  dict,
  highlightedWindow = null,
  onClearHighlight,
}: WorkoutTimelineChartProps) {
  const isIt = locale === "it";
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [enabled, setEnabled] = useState<Record<ChannelKey, boolean>>({
    pace: true,
    hr: true,
    altitude: true,
    cadence: false,
    power: false,
  });

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const paceSecSeries = useMemo<(number | null)[]>(() => {
    if (!streams.speed_mps) return [];
    return streams.speed_mps.map((spd) => {
      if (spd === null || !Number.isFinite(spd) || spd <= 0.5) return null;
      return Math.min(900, Math.round(1000 / spd));
    });
  }, [streams.speed_mps]);

  const paceBounds = useMemo(
    () => computeBounds(paceSecSeries, (v) => v >= 120 && v <= 900, 10),
    [paceSecSeries],
  );
  const hrBounds = useMemo(
    () => computeBounds(streams.hr_bpm, (v) => v >= 30 && v <= 245, 5),
    [streams.hr_bpm],
  );
  const altBounds = useMemo(
    () => computeBounds(streams.altitude_m, () => true, 2),
    [streams.altitude_m],
  );
  const cadenceBounds = useMemo(
    () => computeBounds(streams.cadence_spm, (v) => v > 0 && v <= 260, 5),
    [streams.cadence_spm],
  );
  const powerBounds = useMemo(
    () => computeBounds(streams.power_watts, (v) => v >= 0 && v <= 1500, 10),
    [streams.power_watts],
  );

  const offsets = streams.offset_sec;
  const maxOffset = offsets[offsets.length - 1] ?? 0;

  const sampledIndices = useMemo(
    () => sampleIndices(offsets.length, 320),
    [offsets.length],
  );

  const hasAnySeries = Boolean(
    paceBounds || hrBounds || altBounds || cadenceBounds || powerBounds,
  );
  if (offsets.length < 2 || maxOffset <= 0 || !hasAnySeries) {
    return null;
  }

  const toX = (sec: number) =>
    PAD_LEFT + Math.min(1, Math.max(0, sec / maxOffset)) * PLOT_WIDTH;

  const toY = (
    val: number,
    bounds: SeriesBounds,
    invert = false,
  ): number => {
    const span = Math.max(1e-6, bounds.max - bounds.min);
    const ratio = (val - bounds.min) / span;
    // Standard: higher value -> smaller Y (higher on screen).
    // Inverted (pace): smaller sec/km (faster) -> smaller Y (higher on screen).
    const norm = invert ? 1 - ratio : ratio;
    return PAD_TOP + (1 - Math.min(1, Math.max(0, norm))) * PLOT_HEIGHT;
  };

  const buildPath = (
    values: readonly (number | null)[] | null,
    bounds: SeriesBounds | null,
    predicate: (v: number) => boolean,
    invert = false,
  ): string => {
    if (!values || !bounds) return "";
    const parts: string[] = [];
    let drawing = false;
    for (const idx of sampledIndices) {
      const t = offsets[idx];
      const v = values[idx];
      if (t === undefined || v === undefined || v === null || !predicate(v)) {
        drawing = false;
        continue;
      }
      const x = toX(t).toFixed(1);
      const y = toY(v, bounds, invert).toFixed(1);
      parts.push(`${drawing ? "L" : "M"} ${x},${y}`);
      drawing = true;
    }
    return parts.join(" ");
  };

  const showAlt = enabled.altitude && altBounds !== null;
  const showCadence = enabled.cadence && cadenceBounds !== null;
  const showPower = enabled.power && powerBounds !== null;
  const showHr = enabled.hr && hrBounds !== null;
  const showPace = enabled.pace && paceBounds !== null;

  const altPath = showAlt
    ? buildPath(streams.altitude_m, altBounds, () => true, false)
    : "";
  const altAreaPath = (() => {
    if (!showAlt || !altBounds || !streams.altitude_m) return "";
    const validPts: { x: number; y: number }[] = [];
    for (const idx of sampledIndices) {
      const t = offsets[idx];
      const v = streams.altitude_m[idx];
      if (t === undefined || v === undefined || v === null) continue;
      validPts.push({ x: toX(t), y: toY(v, altBounds, false) });
    }
    if (validPts.length < 2) return "";
    const first = validPts[0];
    const last = validPts[validPts.length - 1];
    if (!first || !last) return "";
    const bottomY = (PAD_TOP + PLOT_HEIGHT).toFixed(1);
    const lineSegs = validPts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    return `${lineSegs} L ${last.x.toFixed(1)},${bottomY} L ${first.x.toFixed(1)},${bottomY} Z`;
  })();

  const pacePath = showPace
    ? buildPath(paceSecSeries, paceBounds, (v) => v >= 120 && v <= 900, true)
    : "";
  const hrPath = showHr
    ? buildPath(streams.hr_bpm, hrBounds, (v) => v >= 30 && v <= 245, false)
    : "";
  const cadencePath = showCadence
    ? buildPath(streams.cadence_spm, cadenceBounds, (v) => v > 0 && v <= 260, false)
    : "";
  const powerPath = showPower
    ? buildPath(streams.power_watts, powerBounds, (v) => v >= 0 && v <= 1500, false)
    : "";

  const toggleChannel = (key: ChannelKey) => {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePointer = (clientX: number, clientY: number, svg: SVGSVGElement) => {
    const viewX = resolveSvgX(svg, clientX, clientY);
    if (viewX === null) return;
    const ratio = Math.min(1, Math.max(0, (viewX - PAD_LEFT) / PLOT_WIDTH));
    const targetSec = ratio * maxOffset;
    let bestIdx = sampledIndices[0] ?? 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const idx of sampledIndices) {
      const t = offsets[idx];
      if (t === undefined) continue;
      const dist = Math.abs(t - targetSec);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    }
    setHoverIdx(bestIdx);
  };

  const hoverOffsetSec = hoverIdx !== null ? (offsets[hoverIdx] ?? null) : null;
  const hoverX = hoverOffsetSec !== null ? toX(hoverOffsetSec) : null;
  const hoverPace = hoverIdx !== null ? (paceSecSeries[hoverIdx] ?? null) : null;
  const hoverHr = hoverIdx !== null ? (streams.hr_bpm?.[hoverIdx] ?? null) : null;
  const hoverAlt = hoverIdx !== null ? (streams.altitude_m?.[hoverIdx] ?? null) : null;
  const hoverCad = hoverIdx !== null ? (streams.cadence_spm?.[hoverIdx] ?? null) : null;
  const hoverPwr = hoverIdx !== null ? (streams.power_watts?.[hoverIdx] ?? null) : null;

  const timeTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    x: PAD_LEFT + ratio * PLOT_WIDTH,
    label: formatDuration(Math.round(maxOffset * ratio), maxOffset < 600),
  }));

  const checkboxes: readonly {
    key: ChannelKey;
    available: boolean;
    label: string;
    hint?: string | undefined;
    colorHex: string;
    accentClass: string;
    tooltip: UiDictionary["tooltips"][keyof UiDictionary["tooltips"]];
  }[] = [
    {
      key: "pace",
      available: paceBounds !== null,
      label: isIt ? "Passo" : "Pace",
      hint: paceBounds
        ? `${formatPaceSecPerKm(paceBounds.min).replace(" /km", "")}–${formatPaceSecPerKm(paceBounds.max).replace(" /km", "")}`
        : undefined,
      colorHex: "#0ea5e9",
      accentClass: "accent-sky-500",
      tooltip: dict.tooltips.workout_pace_curve,
    },
    {
      key: "hr",
      available: hrBounds !== null,
      label: isIt ? "Battiti" : "HR",
      hint: hrBounds ? `${Math.round(hrBounds.min)}–${Math.round(hrBounds.max)} bpm` : undefined,
      colorHex: "#f43f5e",
      accentClass: "accent-rose-500",
      tooltip: dict.tooltips.workout_hr_curve,
    },
    {
      key: "altitude",
      available: altBounds !== null,
      label: isIt ? "Altitudine" : "Altitude",
      hint: altBounds ? `${Math.round(altBounds.min)}–${Math.round(altBounds.max)} m` : undefined,
      colorHex: "#10b981",
      accentClass: "accent-emerald-500",
      tooltip: dict.tooltips.workout_altitude_curve,
    },
    {
      key: "cadence",
      available: cadenceBounds !== null,
      label: isIt ? "Cadenza" : "Cadence",
      hint: cadenceBounds
        ? `${Math.round(cadenceBounds.min)}–${Math.round(cadenceBounds.max)} spm`
        : undefined,
      colorHex: "#f59e0b",
      accentClass: "accent-amber-500",
      tooltip: dict.tooltips.workout_cadence_curve,
    },
    {
      key: "power",
      available: powerBounds !== null,
      label: isIt ? "Potenza" : "Power",
      hint: powerBounds ? `${Math.round(powerBounds.min)}–${Math.round(powerBounds.max)} W` : undefined,
      colorHex: "#8b5cf6",
      accentClass: "accent-violet-500",
      tooltip: dict.tooltips.workout_power_curve,
    },
  ];

  const anyActive = showPace || showHr || showAlt || showCadence || showPower;

  return (
    <article className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isIt ? "Telemetria Intra-Corsa" : "Intra-Run Telemetry"}
          </h3>
          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
            ({streams.sample_count.toLocaleString()} {isIt ? "campioni" : "samples"})
          </span>
        </div>

        {highlightedWindow && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
            <span>
              {highlightedWindow.label} ({formatDuration(highlightedWindow.startSec)}–
              {formatDuration(highlightedWindow.endSec)})
            </span>
            {onClearHighlight && (
              <button
                type="button"
                onClick={onClearHighlight}
                aria-label={isIt ? "Rimuovi evidenziazione" : "Clear highlight"}
                className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-indigo-500/20"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Checkbox Toggle Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {checkboxes
          .filter((item) => item.available)
          .map((item) => {
            const isChecked = enabled[item.key];
            return (
              <div
                key={item.key}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition ${
                  isChecked
                    ? "border-[var(--border-strong)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)] opacity-75"
                }`}
              >
                <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleChannel(item.key)}
                    className={`h-3.5 w-3.5 cursor-pointer rounded ${item.accentClass}`}
                  />
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.colorHex }}
                    aria-hidden="true"
                  />
                  <span className="font-medium">{item.label}</span>
                  {item.hint && (
                    <span className="hidden text-[10px] tabular-nums text-[var(--text-muted)] sm:inline">
                      {item.hint}
                    </span>
                  )}
                </label>
                <MetricTooltip copy={item.tooltip} labels={tooltipLabels} />
              </div>
            );
          })}
      </div>

      {/* Synchronized Cursor Readout Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2 text-xs">
        {hoverOffsetSec !== null ? (
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {formatDuration(hoverOffsetSec)}
            </span>
            {showPace && hoverPace !== null && (
              <span className="text-sky-600 dark:text-sky-400">
                {isIt ? "Passo" : "Pace"} {formatPaceSecPerKm(hoverPace)}
              </span>
            )}
            {showHr && hoverHr !== null && (
              <span className="text-rose-600 dark:text-rose-400">
                {isIt ? "FC" : "HR"} {hoverHr} bpm
              </span>
            )}
            {showAlt && hoverAlt !== null && (
              <span className="text-emerald-600 dark:text-emerald-400">
                Alt {Math.round(hoverAlt)} m
              </span>
            )}
            {showCadence && hoverCad !== null && (
              <span className="text-amber-600 dark:text-amber-400">
                {isIt ? "Cad" : "Cad"} {hoverCad} spm
              </span>
            )}
            {showPower && hoverPwr !== null && (
              <span className="text-violet-600 dark:text-violet-400">
                {isIt ? "Pot" : "Pwr"} {hoverPwr} W
              </span>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">
            {isIt
              ? "Passa o trascina sul grafico per leggere passo, battiti e quota istantanei"
              : "Hover or drag across the chart to inspect synchronized pace, HR, and elevation"}
          </span>
        )}
      </div>

      {anyActive ? (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2">
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="block h-auto w-full touch-pan-y select-none overflow-visible"
            role="img"
            aria-label={
              isIt
                ? "Grafico telemetrico intra-corsa"
                : "Intra-run telemetry chart"
            }
            onPointerMove={(e) => handlePointer(e.clientX, e.clientY, e.currentTarget)}
            onPointerDown={(e) => handlePointer(e.clientX, e.clientY, e.currentTarget)}
            onPointerLeave={() => setHoverIdx(null)}
          >
            {/* Subtle horizontal grid */}
            {[0.25, 0.5, 0.75].map((ratio) => {
              const y = PAD_TOP + ratio * PLOT_HEIGHT;
              return (
                <line
                  key={ratio}
                  x1={PAD_LEFT}
                  x2={SVG_WIDTH - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.08}
                  strokeDasharray="3 3"
                />
              );
            })}

            {/* Left Y-axis labels: Pace (sky) if shown */}
            {showPace && paceBounds && (
              <g>
                <text
                  x={PAD_LEFT - 6}
                  y={PAD_TOP + 6}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="#0ea5e9"
                >
                  {formatPaceSecPerKm(paceBounds.min).replace(" /km", "")}
                </text>
                <text
                  x={PAD_LEFT - 6}
                  y={PAD_TOP + PLOT_HEIGHT}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="#0ea5e9"
                >
                  {formatPaceSecPerKm(paceBounds.max).replace(" /km", "")}
                </text>
              </g>
            )}

            {/* Right Y-axis labels: HR (rose) if shown */}
            {showHr && hrBounds && (
              <g>
                <text
                  x={SVG_WIDTH - PAD_RIGHT + 6}
                  y={PAD_TOP + 6}
                  textAnchor="start"
                  fontSize="9.5"
                  fill="#f43f5e"
                >
                  {Math.round(hrBounds.max)}
                </text>
                <text
                  x={SVG_WIDTH - PAD_RIGHT + 6}
                  y={PAD_TOP + PLOT_HEIGHT}
                  textAnchor="start"
                  fontSize="9.5"
                  fill="#f43f5e"
                >
                  {Math.round(hrBounds.min)}
                </text>
              </g>
            )}

            {/* Highlighted split / interval band */}
            {highlightedWindow && (() => {
              const x1 = toX(highlightedWindow.startSec);
              const x2 = toX(highlightedWindow.endSec);
              const rectX = Math.min(x1, x2);
              const rectW = Math.max(4, Math.abs(x2 - x1));
              return (
                <rect
                  x={rectX}
                  y={PAD_TOP}
                  width={rectW}
                  height={PLOT_HEIGHT}
                  fill="#6366f1"
                  fillOpacity={0.18}
                  stroke="#6366f1"
                  strokeOpacity={0.45}
                  strokeDasharray="3 2"
                />
              );
            })()}

            {/* Altitude profile area + stroke */}
            {showAlt && altAreaPath && (
              <path d={altAreaPath} fill="#10b981" fillOpacity={0.14} />
            )}
            {showAlt && altPath && (
              <path
                d={altPath}
                fill="none"
                stroke="#10b981"
                strokeWidth="1.4"
                strokeOpacity={0.75}
              />
            )}

            {showCadence && cadencePath && (
              <path
                d={cadencePath}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.5"
                strokeDasharray="3 2"
              />
            )}
            {showPower && powerPath && (
              <path
                d={powerPath}
                fill="none"
                stroke="#8b5cf6"
                strokeWidth="1.5"
              />
            )}
            {showPace && pacePath && (
              <path
                d={pacePath}
                fill="none"
                stroke="#0ea5e9"
                strokeWidth="1.75"
              />
            )}
            {showHr && hrPath && (
              <path
                d={hrPath}
                fill="none"
                stroke="#f43f5e"
                strokeWidth="1.8"
              />
            )}

            {/* Crosshair & Active Dots */}
            {hoverX !== null && (
              <g>
                <line
                  x1={hoverX}
                  x2={hoverX}
                  y1={PAD_TOP}
                  y2={PAD_TOP + PLOT_HEIGHT}
                  stroke="currentColor"
                  strokeOpacity={0.5}
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                {showAlt && hoverAlt !== null && altBounds && (
                  <circle
                    cx={hoverX}
                    cy={toY(hoverAlt, altBounds, false)}
                    r="3.5"
                    fill="#10b981"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.2"
                  />
                )}
                {showCadence && hoverCad !== null && cadenceBounds && hoverCad > 0 && (
                  <circle
                    cx={hoverX}
                    cy={toY(hoverCad, cadenceBounds, false)}
                    r="3.5"
                    fill="#f59e0b"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.2"
                  />
                )}
                {showPower && hoverPwr !== null && powerBounds && (
                  <circle
                    cx={hoverX}
                    cy={toY(hoverPwr, powerBounds, false)}
                    r="3.5"
                    fill="#8b5cf6"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.2"
                  />
                )}
                {showPace && hoverPace !== null && paceBounds && (
                  <circle
                    cx={hoverX}
                    cy={toY(hoverPace, paceBounds, true)}
                    r="4"
                    fill="#0ea5e9"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.4"
                  />
                )}
                {showHr && hoverHr !== null && hrBounds && hoverHr >= 30 && (
                  <circle
                    cx={hoverX}
                    cy={toY(hoverHr, hrBounds, false)}
                    r="4"
                    fill="#f43f5e"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.4"
                  />
                )}
              </g>
            )}

            {/* Elapsed Time Axis */}
            {timeTicks.map((t, idx) => (
              <text
                key={idx}
                x={t.x}
                y={SVG_HEIGHT - 5}
                textAnchor={idx === 0 ? "start" : idx === timeTicks.length - 1 ? "end" : "middle"}
                fontSize="10"
                fill="currentColor"
                opacity={0.6}
              >
                {t.label}
              </text>
            ))}
          </svg>
        </div>
      ) : (
        <p className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {isIt
            ? "Seleziona almeno una metrica sopra per visualizzare il tracciato."
            : "Enable at least one telemetry channel above to render the timeline."}
        </p>
      )}
    </article>
  );
}
