"use client";

import { useMemo, useState } from "react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { SleepStreamsDto } from "@/domain/biometrics/biometric-dto";
import type {
  DetectedRespiratoryEvent,
  RespiratoryEventConfidence,
} from "@/domain/biometrics/respiratory-events";
import type {
  HypnogramSegment,
  SleepStage,
} from "@/domain/biometrics/sleep-architecture";

interface SleepTimelineChartProps {
  readonly streams: SleepStreamsDto;
  readonly events: readonly DetectedRespiratoryEvent[];
  readonly hypnogramSegments: readonly HypnogramSegment[];
  readonly totalWindowSec: number;
  readonly sleepStartIso: string;
  readonly timezoneIana: string;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

type MetricToggleKey =
  | "stages"
  | "spo2"
  | "hr"
  | "resp"
  | "movement"
  | "hrv"
  | "events";

const SVG_WIDTH = 720;
const PAD_LEFT = 46;
const PAD_RIGHT = 34;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PAD_TOP = 8;
const HYPNO_HEIGHT = 88;
const OVERLAY_HEIGHT = 160;
const TIME_AXIS_HEIGHT = 22;

const STAGE_ROW: Record<SleepStage, number> = {
  awake: 0,
  rem: 1,
  light: 2,
  deep: 3,
};

const STAGE_COLOR: Record<SleepStage, string> = {
  awake: "#fbbf24",
  rem: "#34d399",
  light: "#38bdf8",
  deep: "#6366f1",
};

const STAGE_LABEL: Record<SleepStage, string> = {
  awake: "Awake",
  rem: "REM",
  light: "Light",
  deep: "Deep",
};

function formatClock(startIso: string, offsetSec: number, timezoneIana: string): string {
  const dt = new Date(new Date(startIso).getTime() + offsetSec * 1000);
  if (Number.isNaN(dt.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezoneIana.trim() || "UTC",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(dt);
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}

function findNearestValue(
  offsets: readonly number[],
  values: readonly number[],
  targetSec: number,
  maxDeltaSec = 360,
): number | null {
  if (offsets.length === 0 || values.length === 0) return null;
  let bestIdx = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < offsets.length; i++) {
    const t = offsets[i];
    if (t === undefined) continue;
    const dist = Math.abs(t - targetSec);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  if (bestIdx < 0 || bestDist > maxDeltaSec) return null;
  return values[bestIdx] ?? null;
}

function findStageAt(
  segments: readonly HypnogramSegment[],
  offsetSec: number,
): string | null {
  for (const seg of segments) {
    if (offsetSec >= seg.start_offset_sec && offsetSec < seg.end_offset_sec) {
      return seg.stage.toUpperCase();
    }
  }
  return null;
}

function buildLinePath(
  offsets: readonly number[],
  values: readonly number[],
  totalWindowSec: number,
  minVal: number,
  maxVal: number,
  topY: number,
  bottomY: number,
): string {
  if (offsets.length === 0 || totalWindowSec <= 0) return "";
  const span = Math.max(1e-6, maxVal - minVal);
  const usableH = Math.max(1, bottomY - topY);
  const parts: string[] = [];
  let prevT = -1;

  for (let i = 0; i < offsets.length; i++) {
    const t = offsets[i];
    const v = values[i];
    if (t === undefined || v === undefined) continue;
    const x = PAD_LEFT + (Math.min(totalWindowSec, Math.max(0, t)) / totalWindowSec) * PLOT_WIDTH;
    const y = topY + (1 - Math.min(1, Math.max(0, (v - minVal) / span))) * usableH;
    const cmd = prevT < 0 || t - prevT > 420 ? "M" : "L";
    parts.push(`${cmd}${x.toFixed(1)},${y.toFixed(1)}`);
    prevT = t;
  }
  return parts.join(" ");
}

function confidenceColor(conf: RespiratoryEventConfidence): {
  fill: string;
  stroke: string;
  labelIt: string;
  labelEn: string;
} {
  switch (conf) {
    case "high":
      return {
        fill: "rgba(244, 63, 94, 0.24)",
        stroke: "#f43f5e",
        labelIt: "Alta",
        labelEn: "High",
      };
    case "medium":
      return {
        fill: "rgba(245, 158, 11, 0.20)",
        stroke: "#f59e0b",
        labelIt: "Media",
        labelEn: "Medium",
      };
    case "low":
      return {
        fill: "rgba(234, 179, 8, 0.14)",
        stroke: "#eab308",
        labelIt: "Bassa",
        labelEn: "Low",
      };
    case "artifact":
      return {
        fill: "rgba(148, 163, 184, 0.12)",
        stroke: "#94a3b8",
        labelIt: "Artefatto",
        labelEn: "Artifact",
      };
  }
}

export function SleepTimelineChart({
  streams,
  events,
  hypnogramSegments,
  totalWindowSec,
  sleepStartIso,
  timezoneIana,
  locale,
  dict,
}: SleepTimelineChartProps) {
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [selectedEventIdx, setSelectedEventIdx] = useState<number | null>(null);
  const [enabled, setEnabled] = useState<Record<MetricToggleKey, boolean>>({
    stages: true,
    spo2: true,
    hr: true,
    resp: true,
    movement: true,
    hrv: false,
    events: true,
  });

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const hasStages = hypnogramSegments.length > 0;
  const hasSpo2 = streams.spo2_offset_sec.length > 0;
  const hasHr = streams.hr_offset_sec.length > 0;
  const hasResp = streams.resp_offset_sec.length > 0;
  const hasMove = streams.movement_offset_sec.length > 0;
  const hasHrv = streams.hrv_offset_sec.length > 0;
  const hasEvents =
    events.length > 0 || streams.breathing_disruption_events.length > 0;

  const spo2Bounds = useMemo(() => {
    if (!hasSpo2) return { min: 80, max: 100 };
    const min = Math.min(...streams.spo2_pct);
    const max = Math.max(...streams.spo2_pct);
    return { min, max };
  }, [hasSpo2, streams.spo2_pct]);

  const hrBounds = useMemo(() => {
    if (!hasHr) return { min: 40, max: 100 };
    const min = Math.floor(Math.min(...streams.hr_bpm) / 5) * 5;
    const max = Math.ceil(Math.max(...streams.hr_bpm) / 5) * 5;
    return { min: Math.max(30, min), max: Math.max(min + 15, max) };
  }, [hasHr, streams.hr_bpm]);

  const respBounds = useMemo(() => {
    if (!hasResp) return { min: 10, max: 24 };
    const rawMin = Math.min(...streams.resp_brpm);
    const rawMax = Math.max(...streams.resp_brpm);
    const min = Math.floor(rawMin);
    const max = Math.ceil(rawMax);
    return {
      min: Math.max(6, min - 1),
      max: Math.max(min + 4, max + 1),
      rawMin: Math.round(rawMin * 10) / 10,
      rawMax: Math.round(rawMax * 10) / 10,
    };
  }, [hasResp, streams.resp_brpm]);

  const moveMax = useMemo(() => {
    if (!hasMove) return 10;
    return Math.max(2, Math.max(...streams.movement_level));
  }, [hasMove, streams.movement_level]);

  const hrvBounds = useMemo(() => {
    if (!hasHrv) return { min: 10, max: 120 };
    const min = Math.floor(Math.min(...streams.hrv_ms) / 5) * 5;
    const max = Math.ceil(Math.max(...streams.hrv_ms) / 5) * 5;
    return { min: Math.max(0, min), max: Math.max(min + 15, max) };
  }, [hasHrv, streams.hrv_ms]);

  if (
    totalWindowSec <= 0 ||
    (!hasStages && !hasSpo2 && !hasHr && !hasResp && !hasMove && !hasHrv)
  ) {
    return null;
  }

  function toggleMetric(key: MetricToggleKey) {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const showStages = enabled.stages && hasStages;
  const showSpo2 = enabled.spo2 && hasSpo2;
  const showHr = enabled.hr && hasHr;
  const showResp = enabled.resp && hasResp;
  const showMove = enabled.movement && hasMove;
  const showHrv = enabled.hrv && hasHrv;
  const showEvents = enabled.events && hasEvents;
  const showOverlay = showSpo2 || showHr || showResp || showMove || showHrv;

  const hypnoTop = PAD_TOP;
  const hypnoBottom = showStages ? hypnoTop + HYPNO_HEIGHT : PAD_TOP;
  const rowH = HYPNO_HEIGHT / 4;

  const overlayTop = showStages ? hypnoBottom + 8 : PAD_TOP;
  const overlayBottom = showOverlay ? overlayTop + OVERLAY_HEIGHT : hypnoBottom;
  const plotPadY = 8;
  const overlayPlotTop = overlayTop + plotPadY;
  const overlayPlotBottom = overlayBottom - plotPadY;
  const svgHeight = Math.max(40, overlayBottom + TIME_AXIS_HEIGHT);

  const toX = (sec: number) =>
    PAD_LEFT + (Math.min(totalWindowSec, Math.max(0, sec)) / totalWindowSec) * PLOT_WIDTH;

  function handlePointer(clientX: number, clientY: number, svgEl: SVGSVGElement) {
    let svgX: number;
    const ctm = svgEl.getScreenCTM();
    if (ctm) {
      const pt = svgEl.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      svgX = pt.matrixTransform(ctm.inverse()).x;
    } else {
      const rect = svgEl.getBoundingClientRect();
      const relX = clientX - rect.left;
      svgX = (relX / Math.max(1, rect.width)) * SVG_WIDTH;
    }
    const ratio = Math.min(1, Math.max(0, (svgX - PAD_LEFT) / PLOT_WIDTH));
    setHoverSec(Math.round(ratio * totalWindowSec));
  }

  const cursorX = hoverSec !== null ? toX(hoverSec) : null;
  const hoverClock =
    hoverSec !== null ? formatClock(sleepStartIso, hoverSec, timezoneIana) : null;
  const hoverStage =
    hoverSec !== null ? findStageAt(hypnogramSegments, hoverSec) : null;
  const hoverHr =
    hoverSec !== null && showHr
      ? findNearestValue(streams.hr_offset_sec, streams.hr_bpm, hoverSec)
      : null;
  const hoverSpo2 =
    hoverSec !== null && showSpo2
      ? findNearestValue(streams.spo2_offset_sec, streams.spo2_pct, hoverSec)
      : null;
  const hoverResp =
    hoverSec !== null && showResp
      ? findNearestValue(streams.resp_offset_sec, streams.resp_brpm, hoverSec)
      : null;
  const hoverMove =
    hoverSec !== null && showMove
      ? findNearestValue(streams.movement_offset_sec, streams.movement_level, hoverSec, 180)
      : null;
  const hoverHrv =
    hoverSec !== null && showHrv
      ? findNearestValue(streams.hrv_offset_sec, streams.hrv_ms, hoverSec, 600)
      : null;

  const selectedEvent =
    selectedEventIdx !== null ? events[selectedEventIdx] ?? null : null;

  const spo2Path = showSpo2
    ? buildLinePath(
        streams.spo2_offset_sec,
        streams.spo2_pct,
        totalWindowSec,
        80,
        100,
        overlayPlotTop,
        overlayPlotBottom,
      )
    : "";
  const hrPath = showHr
    ? buildLinePath(
        streams.hr_offset_sec,
        streams.hr_bpm,
        totalWindowSec,
        hrBounds.min,
        hrBounds.max,
        overlayPlotTop,
        overlayPlotBottom,
      )
    : "";
  const respPath = showResp
    ? buildLinePath(
        streams.resp_offset_sec,
        streams.resp_brpm,
        totalWindowSec,
        respBounds.min,
        respBounds.max,
        overlayPlotTop,
        overlayPlotBottom,
      )
    : "";
  const hrvPath = showHrv
    ? buildLinePath(
        streams.hrv_offset_sec,
        streams.hrv_ms,
        totalWindowSec,
        hrvBounds.min,
        hrvBounds.max,
        overlayPlotTop,
        overlayPlotBottom,
      )
    : "";

  const spo2NinetyY =
    overlayPlotTop + (1 - (90 - 80) / 20) * Math.max(1, overlayPlotBottom - overlayPlotTop);

  const timeTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    x: PAD_LEFT + ratio * PLOT_WIDTH,
    label: formatClock(sleepStartIso, Math.round(totalWindowSec * ratio), timezoneIana),
  }));

  const checkboxes: readonly {
    key: MetricToggleKey;
    available: boolean;
    label: string;
    hint?: string;
    colorHex: string;
    accentClass: string;
    tooltip: UiDictionary["tooltips"][keyof UiDictionary["tooltips"]];
  }[] = [
    {
      key: "stages",
      available: hasStages,
      label: locale === "it" ? "Fasi Sonno" : "Stages",
      colorHex: "#6366f1",
      accentClass: "accent-indigo-500",
      tooltip: dict.tooltips.sleep_hypnogram,
    },
    {
      key: "spo2",
      available: hasSpo2,
      label: "SpO₂",
      hint: `${spo2Bounds.min}–${spo2Bounds.max}%`,
      colorHex: "#0ea5e9",
      accentClass: "accent-sky-500",
      tooltip: dict.tooltips.sleep_spo2_curve,
    },
    {
      key: "hr",
      available: hasHr,
      label: locale === "it" ? "Battiti" : "HR",
      hint: `${hrBounds.min}–${hrBounds.max} bpm`,
      colorHex: "#f43f5e",
      accentClass: "accent-rose-500",
      tooltip: dict.tooltips.sleep_hr_curve,
    },
    {
      key: "resp",
      available: hasResp,
      label: locale === "it" ? "Respirazione" : "Respiration",
      hint:
        "rawMin" in respBounds
          ? `${respBounds.rawMin}–${respBounds.rawMax}`
          : `${respBounds.min}–${respBounds.max}`,
      colorHex: "#10b981",
      accentClass: "accent-emerald-500",
      tooltip: dict.tooltips.sleep_respiration_curve,
    },
    {
      key: "movement",
      available: hasMove,
      label: locale === "it" ? "Movimento" : "Movement",
      colorHex: "#f59e0b",
      accentClass: "accent-amber-500",
      tooltip: dict.tooltips.sleep_movement_curve,
    },
    {
      key: "hrv",
      available: hasHrv,
      label: "HRV",
      hint: `${hrvBounds.min}–${hrvBounds.max} ms`,
      colorHex: "#6366f1",
      accentClass: "accent-indigo-500",
      tooltip: dict.tooltips.sleep_hrv_curve,
    },
    {
      key: "events",
      available: hasEvents,
      label: locale === "it" ? `Apnee (${events.length})` : `Events (${events.length})`,
      colorHex: "#f43f5e",
      accentClass: "accent-rose-500",
      tooltip: dict.tooltips.resp_screening_overview,
    },
  ];

  return (
    <div className="space-y-2.5">
      {/* Interactive Checkbox Layer Selector + Metric Tooltips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {checkboxes
          .filter((item) => item.available)
          .map((item) => {
            const isChecked = enabled[item.key];
            return (
              <div
                key={item.key}
                className={`inline-flex min-h-8 items-center gap-1 rounded-md border px-2 py-1 text-xs transition ${
                  isChecked
                    ? "border-[var(--border-strong)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] opacity-75"
                }`}
              >
                <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleMetric(item.key)}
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
        {hoverSec !== null ? (
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span className="font-semibold text-[var(--text-primary)]">
              {hoverClock}
              {hoverStage ? ` · ${hoverStage}` : ""}
            </span>
            {hoverSpo2 !== null && (
              <span className="text-sky-600 dark:text-sky-400">SpO₂ {hoverSpo2}%</span>
            )}
            {hoverHr !== null && (
              <span className="text-rose-600 dark:text-rose-400">FC {hoverHr} bpm</span>
            )}
            {hoverResp !== null && (
              <span className="text-emerald-600 dark:text-emerald-400">
                Resp {hoverResp.toFixed(1)} brpm
              </span>
            )}
            {hoverMove !== null && (
              <span className="text-amber-600 dark:text-amber-400">
                Mov {hoverMove.toFixed(1)}
              </span>
            )}
            {hoverHrv !== null && (
              <span className="text-indigo-600 dark:text-indigo-400">
                HRV {Math.round(hoverHrv)} ms
              </span>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">
            {locale === "it"
              ? "Passa o trascina sul grafico per leggere fasi e misurazioni sincronizzate"
              : "Hover or drag across the chart to inspect synchronized stages & readings"}
          </span>
        )}
      </div>

      {/* Unified Integrated SVG Chart */}
      {showStages || showOverlay ? (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2">
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${svgHeight}`}
            className="block h-auto w-full touch-pan-y select-none overflow-visible"
            role="img"
            aria-label={
              locale === "it"
                ? "Grafico notturno integrato di fasi del sonno e biometria"
                : "Integrated overnight sleep stages and biometric chart"
            }
            onPointerMove={(e) => handlePointer(e.clientX, e.clientY, e.currentTarget)}
            onPointerDown={(e) => handlePointer(e.clientX, e.clientY, e.currentTarget)}
            onPointerLeave={() => setHoverSec(null)}
          >
            {/* Stage-colored vertical backdrop bands inside overlay plot */}
            {showStages &&
              showOverlay &&
              hypnogramSegments.map((seg, idx) => {
                const x1 = toX(seg.start_offset_sec);
                const x2 = toX(seg.end_offset_sec);
                const w = Math.max(1, x2 - x1);
                return (
                  <rect
                    key={`bg-${seg.start_offset_sec}-${idx}`}
                    x={x1}
                    y={overlayTop}
                    width={w}
                    height={OVERLAY_HEIGHT}
                    fill={STAGE_COLOR[seg.stage]}
                    fillOpacity={0.09}
                  />
                );
              })}

            {/* Respiratory Event Bands across active chart height */}
            {showEvents &&
              events.map((ev, idx) => {
                const x1 = toX(ev.start_offset_sec);
                const x2 = toX(ev.end_offset_sec);
                const w = Math.max(4, x2 - x1);
                const meta = confidenceColor(ev.confidence);
                const bandTop = showStages ? hypnoTop : overlayTop;
                const bandBottom = showOverlay ? overlayBottom : hypnoBottom;
                return (
                  <rect
                    key={`ev-${ev.start_offset_sec}-${idx}`}
                    x={x1}
                    y={bandTop}
                    width={w}
                    height={Math.max(10, bandBottom - bandTop)}
                    fill={meta.fill}
                    stroke={meta.stroke}
                    strokeWidth={selectedEventIdx === idx ? 1.5 : 0.75}
                    strokeDasharray={ev.confidence === "artifact" ? "3 2" : undefined}
                    className="cursor-pointer"
                    onClick={() => setSelectedEventIdx(idx === selectedEventIdx ? null : idx)}
                  />
                );
              })}

            {/* Garmin native breathing disruptions */}
            {showEvents &&
              streams.breathing_disruption_events.map((bd, idx) => {
                const x = toX(bd.start_offset_sec);
                const bandTop = showStages ? hypnoTop : overlayTop;
                const bandBottom = showOverlay ? overlayBottom : hypnoBottom;
                return (
                  <line
                    key={`bd-${idx}`}
                    x1={x}
                    x2={x}
                    y1={bandTop}
                    y2={bandBottom}
                    stroke="#a855f7"
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                );
              })}

            {/* Top Section: Sleep Stages Hypnogram */}
            {showStages && (
              <g>
                {(["awake", "rem", "light", "deep"] as const).map((stage) => {
                  const row = STAGE_ROW[stage];
                  const y = hypnoTop + row * rowH;
                  return (
                    <g key={stage}>
                      <line
                        x1={PAD_LEFT}
                        y1={y + rowH / 2}
                        x2={SVG_WIDTH - PAD_RIGHT}
                        y2={y + rowH / 2}
                        stroke="currentColor"
                        strokeOpacity={0.08}
                        strokeDasharray="3 3"
                      />
                      <text
                        x={PAD_LEFT - 6}
                        y={y + rowH / 2 + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        fill="currentColor"
                        opacity={0.65}
                      >
                        {STAGE_LABEL[stage]}
                      </text>
                    </g>
                  );
                })}

                {hypnogramSegments.map((seg, idx) => {
                  const x1 = toX(seg.start_offset_sec);
                  const x2 = toX(seg.end_offset_sec);
                  const w = Math.max(1.5, x2 - x1);
                  const y = hypnoTop + STAGE_ROW[seg.stage] * rowH + 2.5;
                  const h = Math.max(5, rowH - 5);
                  return (
                    <rect
                      key={`stage-${seg.start_offset_sec}-${idx}`}
                      x={x1}
                      y={y}
                      width={w}
                      height={h}
                      rx={2}
                      fill={STAGE_COLOR[seg.stage]}
                      fillOpacity={0.92}
                    />
                  );
                })}
              </g>
            )}

            {/* Divider between hypnogram and biometric overlay */}
            {showStages && showOverlay && (
              <line
                x1={PAD_LEFT}
                y1={overlayTop - 4}
                x2={SVG_WIDTH - PAD_RIGHT}
                y2={overlayTop - 4}
                stroke="currentColor"
                strokeOpacity={0.14}
              />
            )}

            {/* Bottom Section: Integrated Biometric Curves */}
            {showOverlay && (
              <g>
                {/* Horizontal subtle grid lines */}
                {[0.25, 0.5, 0.75].map((ratio) => {
                  const y =
                    overlayPlotTop + ratio * Math.max(1, overlayPlotBottom - overlayPlotTop);
                  return (
                    <line
                      key={`grid-${ratio}`}
                      x1={PAD_LEFT}
                      y1={y}
                      x2={SVG_WIDTH - PAD_RIGHT}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity={0.07}
                      strokeDasharray="2 3"
                    />
                  );
                })}

                {/* Left Y-Axis Labels (SpO2 %) */}
                {showSpo2 && (
                  <g>
                    <line
                      x1={PAD_LEFT}
                      x2={SVG_WIDTH - PAD_RIGHT}
                      y1={spo2NinetyY}
                      y2={spo2NinetyY}
                      stroke="#ef4444"
                      strokeOpacity="0.45"
                      strokeDasharray="4 4"
                    />
                    <text x={PAD_LEFT - 6} y={overlayPlotTop + 4} textAnchor="end" fontSize="9.5" fill="#0ea5e9">
                      100%
                    </text>
                    <text x={PAD_LEFT - 6} y={spo2NinetyY + 3} textAnchor="end" fontSize="9.5" fill="#ef4444">
                      90%
                    </text>
                    <text x={PAD_LEFT - 6} y={overlayPlotBottom + 2} textAnchor="end" fontSize="9.5" fill="#0ea5e9">
                      80%
                    </text>
                  </g>
                )}

                {/* Right Y-Axis Labels (HR bpm) */}
                {showHr && (
                  <g>
                    <text
                      x={SVG_WIDTH - PAD_RIGHT + 4}
                      y={overlayPlotTop + 4}
                      textAnchor="start"
                      fontSize="9.5"
                      fill="#f43f5e"
                    >
                      {hrBounds.max}
                    </text>
                    <text
                      x={SVG_WIDTH - PAD_RIGHT + 4}
                      y={overlayPlotBottom + 2}
                      textAnchor="start"
                      fontSize="9.5"
                      fill="#f43f5e"
                    >
                      {hrBounds.min}
                    </text>
                  </g>
                )}

                {/* Movement vertical bars behind curves */}
                {showMove &&
                  streams.movement_offset_sec.map((t, idx) => {
                    const lvl = streams.movement_level[idx] ?? 0;
                    if (lvl <= 0) return null;
                    const x = toX(t);
                    const usableH = Math.max(1, overlayPlotBottom - overlayPlotTop);
                    const barH = Math.max(2, (lvl / moveMax) * (usableH * 0.45));
                    return (
                      <line
                        key={`mv-${idx}`}
                        x1={x}
                        x2={x}
                        y1={overlayPlotBottom}
                        y2={overlayPlotBottom - barH}
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                        strokeOpacity="0.55"
                      />
                    );
                  })}

                {showHrv && (
                  <path
                    d={hrvPath}
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                  />
                )}
                {showResp && (
                  <path d={respPath} fill="none" stroke="#10b981" strokeWidth="1.65" />
                )}
                {showHr && (
                  <path d={hrPath} fill="none" stroke="#f43f5e" strokeWidth="1.75" />
                )}
                {showSpo2 && (
                  <path d={spo2Path} fill="none" stroke="#0ea5e9" strokeWidth="1.9" />
                )}
              </g>
            )}

            {/* Shared Synchronized Crosshair */}
            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={PAD_TOP}
                y2={overlayBottom}
                stroke="currentColor"
                strokeOpacity="0.55"
                strokeWidth="1"
              />
            )}

            {/* Shared Bottom Clock Axis */}
            {timeTicks.map((t, idx) => (
              <text
                key={idx}
                x={t.x}
                y={svgHeight - 5}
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
          {locale === "it"
            ? "Seleziona almeno una misurazione sopra per visualizzare il grafico."
            : "Enable at least one metric checkbox above to display the chart."}
        </p>
      )}

      {/* Clickable Respiratory Event Pills & Detail Inspector */}
      {showEvents && events.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {events.map((ev, idx) => {
              const meta = confidenceColor(ev.confidence);
              const isSelected = selectedEventIdx === idx;
              return (
                <button
                  key={`pill-${ev.start_offset_sec}-${idx}`}
                  type="button"
                  onClick={() => setSelectedEventIdx(isSelected ? null : idx)}
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium tabular-nums transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-500/15 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {formatClock(sleepStartIso, ev.start_offset_sec, timezoneIana)} · −{ev.drop_pct}% ·{" "}
                  {locale === "it" ? meta.labelIt : meta.labelEn}
                </button>
              );
            })}
          </div>

          {selectedEvent && (
            <div className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-secondary)]">
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[var(--text-primary)]">
                <span>
                  {formatClock(sleepStartIso, selectedEvent.start_offset_sec, timezoneIana)} –{" "}
                  {formatClock(sleepStartIso, selectedEvent.end_offset_sec, timezoneIana)} (
                  {selectedEvent.duration_sec}s)
                </span>
                <span>
                  {selectedEvent.baseline_spo2_pct}% → {selectedEvent.nadir_spo2_pct}% (−
                  {selectedEvent.drop_pct}%)
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {locale === "it" ? "Risalita FC" : "HR surge"}:{" "}
                {selectedEvent.hr_surge_bpm !== null ? `+${selectedEvent.hr_surge_bpm} bpm` : "—"} ·{" "}
                {locale === "it" ? "Arousal/Movimento" : "Arousal/Movement"}:{" "}
                {selectedEvent.has_arousal_corroboration
                  ? locale === "it"
                    ? "Sì"
                    : "Yes"
                  : "No"}{" "}
                · Garmin:{" "}
                {selectedEvent.has_garmin_disruption_overlap
                  ? locale === "it"
                    ? "Sì"
                    : "Yes"
                  : "No"}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
