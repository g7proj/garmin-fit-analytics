"use client";

import { useMemo, useState } from "react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { SleepStreamsDto } from "@/domain/biometrics/biometric-dto";
import type {
  DetectedRespiratoryEvent,
  RespiratoryEventConfidence,
} from "@/domain/biometrics/respiratory-events";
import type { HypnogramSegment } from "@/domain/biometrics/sleep-architecture";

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

const SVG_WIDTH = 720;
const PANEL_HEIGHT = 82;
const PAD_LEFT = 36;
const PAD_RIGHT = 10;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;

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
  height: number,
): string {
  if (offsets.length === 0 || totalWindowSec <= 0) return "";
  const span = Math.max(1e-6, maxVal - minVal);
  const padY = 8;
  const usableH = height - padY * 2;
  const parts: string[] = [];
  let prevT = -1;

  for (let i = 0; i < offsets.length; i++) {
    const t = offsets[i];
    const v = values[i];
    if (t === undefined || v === undefined) continue;
    const x = PAD_LEFT + (Math.min(totalWindowSec, Math.max(0, t)) / totalWindowSec) * PLOT_WIDTH;
    const y = padY + (1 - Math.min(1, Math.max(0, (v - minVal) / span))) * usableH;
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
        fill: "rgba(244, 63, 94, 0.25)",
        stroke: "#f43f5e",
        labelIt: "Alta",
        labelEn: "High",
      };
    case "medium":
      return {
        fill: "rgba(245, 158, 11, 0.22)",
        stroke: "#f59e0b",
        labelIt: "Media",
        labelEn: "Medium",
      };
    case "low":
      return {
        fill: "rgba(234, 179, 8, 0.16)",
        stroke: "#eab308",
        labelIt: "Bassa",
        labelEn: "Low",
      };
    case "artifact":
      return {
        fill: "rgba(148, 163, 184, 0.14)",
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

  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const hasSpo2 = streams.spo2_offset_sec.length > 0;
  const hasHr = streams.hr_offset_sec.length > 0;
  const hasResp = streams.resp_offset_sec.length > 0;
  const hasMove = streams.movement_offset_sec.length > 0;
  const hasHrv = streams.hrv_offset_sec.length > 0;

  const hrBounds = useMemo(() => {
    if (!hasHr) return { min: 40, max: 100 };
    const min = Math.floor(Math.min(...streams.hr_bpm) / 5) * 5;
    const max = Math.ceil(Math.max(...streams.hr_bpm) / 5) * 5;
    return { min: Math.max(30, min), max: Math.max(min + 15, max) };
  }, [hasHr, streams.hr_bpm]);

  const respBounds = useMemo(() => {
    if (!hasResp) return { min: 10, max: 24 };
    const min = Math.floor(Math.min(...streams.resp_brpm));
    const max = Math.ceil(Math.max(...streams.resp_brpm));
    return { min: Math.max(6, min - 1), max: Math.max(min + 4, max + 1) };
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
    (!hasSpo2 && !hasHr && !hasResp && !hasMove && !hasHrv)
  ) {
    return null;
  }

  function handlePointer(clientX: number, rect: DOMRect) {
    const relX = clientX - rect.left;
    const svgX = (relX / Math.max(1, rect.width)) * SVG_WIDTH;
    const ratio = Math.min(1, Math.max(0, (svgX - PAD_LEFT) / PLOT_WIDTH));
    setHoverSec(Math.round(ratio * totalWindowSec));
  }

  const cursorX =
    hoverSec !== null
      ? PAD_LEFT + (Math.min(totalWindowSec, Math.max(0, hoverSec)) / totalWindowSec) * PLOT_WIDTH
      : null;

  const hoverClock =
    hoverSec !== null ? formatClock(sleepStartIso, hoverSec, timezoneIana) : null;
  const hoverStage =
    hoverSec !== null ? findStageAt(hypnogramSegments, hoverSec) : null;
  const hoverHr =
    hoverSec !== null ? findNearestValue(streams.hr_offset_sec, streams.hr_bpm, hoverSec) : null;
  const hoverSpo2 =
    hoverSec !== null ? findNearestValue(streams.spo2_offset_sec, streams.spo2_pct, hoverSec) : null;
  const hoverResp =
    hoverSec !== null ? findNearestValue(streams.resp_offset_sec, streams.resp_brpm, hoverSec) : null;
  const hoverMove =
    hoverSec !== null ? findNearestValue(streams.movement_offset_sec, streams.movement_level, hoverSec, 180) : null;
  const hoverHrv =
    hoverSec !== null ? findNearestValue(streams.hrv_offset_sec, streams.hrv_ms, hoverSec, 600) : null;

  const selectedEvent =
    selectedEventIdx !== null ? events[selectedEventIdx] ?? null : null;

  const spo2Path = hasSpo2
    ? buildLinePath(streams.spo2_offset_sec, streams.spo2_pct, totalWindowSec, 80, 100, PANEL_HEIGHT)
    : "";
  const hrPath = hasHr
    ? buildLinePath(streams.hr_offset_sec, streams.hr_bpm, totalWindowSec, hrBounds.min, hrBounds.max, PANEL_HEIGHT)
    : "";
  const respPath = hasResp
    ? buildLinePath(streams.resp_offset_sec, streams.resp_brpm, totalWindowSec, respBounds.min, respBounds.max, PANEL_HEIGHT)
    : "";
  const hrvPath = hasHrv
    ? buildLinePath(streams.hrv_offset_sec, streams.hrv_ms, totalWindowSec, hrvBounds.min, hrvBounds.max, PANEL_HEIGHT)
    : "";

  const spo2NinetyY = 8 + (1 - (90 - 80) / 20) * (PANEL_HEIGHT - 16);

  return (
    <div className="space-y-3">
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
              ? "Passa o trascina sui grafici per leggere i valori sincronizzati"
              : "Hover or drag across charts to inspect synchronized readings"}
          </span>
        )}
      </div>

      {/* 1. SpO2 + Respiratory Events Overlay */}
      {hasSpo2 && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                SpO₂ (%)
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_spo2_curve} labels={tooltipLabels} />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {streams.spo2_pct.length} {locale === "it" ? "campioni" : "samples"}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${PANEL_HEIGHT}`}
            className="h-20 w-full touch-pan-y select-none overflow-visible"
            onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setHoverSec(null)}
          >
            {/* 90% reference threshold */}
            <line
              x1={PAD_LEFT}
              x2={SVG_WIDTH - PAD_RIGHT}
              y1={spo2NinetyY}
              y2={spo2NinetyY}
              stroke="#ef4444"
              strokeOpacity="0.45"
              strokeDasharray="4 4"
            />
            <text x={4} y={14} fontSize="10" fill="currentColor" opacity="0.55">
              100
            </text>
            <text x={8} y={spo2NinetyY + 3} fontSize="10" fill="#ef4444" opacity="0.75">
              90
            </text>
            <text x={8} y={PANEL_HEIGHT - 6} fontSize="10" fill="currentColor" opacity="0.55">
              80
            </text>

            {/* Detected respiratory event bands */}
            {events.map((ev, idx) => {
              const x1 = PAD_LEFT + (ev.start_offset_sec / totalWindowSec) * PLOT_WIDTH;
              const x2 = PAD_LEFT + (ev.end_offset_sec / totalWindowSec) * PLOT_WIDTH;
              const w = Math.max(4, x2 - x1);
              const meta = confidenceColor(ev.confidence);
              return (
                <rect
                  key={`${ev.start_offset_sec}-${idx}`}
                  x={x1}
                  y={4}
                  width={w}
                  height={PANEL_HEIGHT - 8}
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
            {streams.breathing_disruption_events.map((bd, idx) => {
              const x = PAD_LEFT + (bd.start_offset_sec / totalWindowSec) * PLOT_WIDTH;
              return (
                <line
                  key={`bd-${idx}`}
                  x1={x}
                  x2={x}
                  y1={4}
                  y2={PANEL_HEIGHT - 4}
                  stroke="#a855f7"
                  strokeWidth="1.5"
                  strokeDasharray="2 2"
                />
              );
            })}

            <path d={spo2Path} fill="none" stroke="#0ea5e9" strokeWidth="1.75" />

            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={PANEL_HEIGHT}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>

          {events.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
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
          )}

          {selectedEvent && (
            <div className="mt-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-secondary)]">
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

      {/* 2. Heart Rate */}
      {hasHr && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {locale === "it" ? "Frequenza Cardiaca (bpm)" : "Heart Rate (bpm)"}
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_hr_curve} labels={tooltipLabels} />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {hrBounds.min}–{hrBounds.max} bpm
            </span>
          </div>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${PANEL_HEIGHT}`}
            className="h-20 w-full touch-pan-y select-none overflow-visible"
            onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setHoverSec(null)}
          >
            <text x={4} y={14} fontSize="10" fill="currentColor" opacity="0.55">
              {hrBounds.max}
            </text>
            <text x={4} y={PANEL_HEIGHT - 6} fontSize="10" fill="currentColor" opacity="0.55">
              {hrBounds.min}
            </text>
            {events.map((ev, idx) => {
              const x = PAD_LEFT + (ev.nadir_offset_sec / totalWindowSec) * PLOT_WIDTH;
              return (
                <line
                  key={`hr-ev-${idx}`}
                  x1={x}
                  x2={x}
                  y1={4}
                  y2={PANEL_HEIGHT - 4}
                  stroke={confidenceColor(ev.confidence).stroke}
                  strokeOpacity="0.35"
                />
              );
            })}
            <path d={hrPath} fill="none" stroke="#f43f5e" strokeWidth="1.75" />
            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={PANEL_HEIGHT}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>
        </div>
      )}

      {/* 3. Respiration */}
      {hasResp && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {locale === "it" ? "Respirazione (atti/min)" : "Respiration (brpm)"}
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_respiration_curve} labels={tooltipLabels} />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {respBounds.min}–{respBounds.max} brpm
            </span>
          </div>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${PANEL_HEIGHT}`}
            className="h-20 w-full touch-pan-y select-none overflow-visible"
            onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setHoverSec(null)}
          >
            <text x={4} y={14} fontSize="10" fill="currentColor" opacity="0.55">
              {respBounds.max}
            </text>
            <text x={4} y={PANEL_HEIGHT - 6} fontSize="10" fill="currentColor" opacity="0.55">
              {respBounds.min}
            </text>
            <path d={respPath} fill="none" stroke="#10b981" strokeWidth="1.75" />
            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={PANEL_HEIGHT}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>
        </div>
      )}

      {/* 4. Movement (Actigraphy) */}
      {hasMove && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {locale === "it" ? "Movimento Notturno" : "Nocturnal Movement"}
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_movement_curve} labels={tooltipLabels} />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {streams.movement_level.length} {locale === "it" ? "epoche" : "epochs"}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${PANEL_HEIGHT}`}
            className="h-16 w-full touch-pan-y select-none overflow-visible"
            onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setHoverSec(null)}
          >
            {streams.movement_offset_sec.map((t, idx) => {
              const lvl = streams.movement_level[idx] ?? 0;
              if (lvl <= 0) return null;
              const x = PAD_LEFT + (t / totalWindowSec) * PLOT_WIDTH;
              const barH = Math.max(2, (lvl / moveMax) * (PANEL_HEIGHT - 12));
              return (
                <line
                  key={`mv-${idx}`}
                  x1={x}
                  x2={x}
                  y1={PANEL_HEIGHT - 4}
                  y2={PANEL_HEIGHT - 4 - barH}
                  stroke="#f59e0b"
                  strokeWidth="1.5"
                  strokeOpacity="0.85"
                />
              );
            })}
            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={PANEL_HEIGHT}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>
        </div>
      )}

      {/* 5. HRV */}
      {hasHrv && (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2.5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {locale === "it" ? "HRV Notturna (ms)" : "Overnight HRV (ms)"}
              </span>
              <MetricTooltip copy={dict.tooltips.sleep_hrv_curve} labels={tooltipLabels} />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {hrvBounds.min}–{hrvBounds.max} ms
            </span>
          </div>
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${PANEL_HEIGHT}`}
            className="h-20 w-full touch-pan-y select-none overflow-visible"
            onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setHoverSec(null)}
          >
            <text x={4} y={14} fontSize="10" fill="currentColor" opacity="0.55">
              {hrvBounds.max}
            </text>
            <text x={4} y={PANEL_HEIGHT - 6} fontSize="10" fill="currentColor" opacity="0.55">
              {hrvBounds.min}
            </text>
            <path d={hrvPath} fill="none" stroke="#6366f1" strokeWidth="1.75" />
            {cursorX !== null && (
              <line
                x1={cursorX}
                x2={cursorX}
                y1={0}
                y2={PANEL_HEIGHT}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>
        </div>
      )}
    </div>
  );
}
