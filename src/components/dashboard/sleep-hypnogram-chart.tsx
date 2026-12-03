"use client";

import type {
  HypnogramSegment,
  SleepStage,
} from "@/domain/biometrics/sleep-architecture";

interface SleepHypnogramChartProps {
  readonly segments: readonly HypnogramSegment[];
  readonly totalWindowSec: number;
  readonly sleepStartIso: string;
  readonly timezoneIana: string;
}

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

function formatClockLabel(startIso: string, offsetSec: number, timezoneIana: string): string {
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

export function SleepHypnogramChart({
  segments,
  totalWindowSec,
  sleepStartIso,
  timezoneIana,
}: SleepHypnogramChartProps) {
  if (segments.length === 0 || totalWindowSec <= 0) {
    return null;
  }

  const width = 560;
  const height = 132;
  const padLeft = 46;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const rowH = plotH / 4;

  const toX = (sec: number) =>
    padLeft + Math.min(1, Math.max(0, sec / totalWindowSec)) * plotW;

  const timeTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    x: padLeft + ratio * plotW,
    label: formatClockLabel(sleepStartIso, Math.round(totalWindowSec * ratio), timezoneIana),
  }));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-36 w-full"
      role="img"
      aria-label="Overnight sleep hypnogram"
    >
      {(["awake", "rem", "light", "deep"] as const).map((stage) => {
        const row = STAGE_ROW[stage];
        const y = padTop + row * rowH;
        return (
          <g key={stage}>
            <line
              x1={padLeft}
              y1={y + rowH / 2}
              x2={width - padRight}
              y2={y + rowH / 2}
              stroke="currentColor"
              strokeOpacity={0.08}
              strokeDasharray="3 3"
            />
            <text
              x={padLeft - 6}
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

      {segments.map((seg, idx) => {
        const x1 = toX(seg.start_offset_sec);
        const x2 = toX(seg.end_offset_sec);
        const w = Math.max(1.5, x2 - x1);
        const y = padTop + STAGE_ROW[seg.stage] * rowH + 3;
        const h = Math.max(6, rowH - 6);
        const durMin = Math.round(seg.duration_sec / 60);
        const tStart = formatClockLabel(sleepStartIso, seg.start_offset_sec, timezoneIana);
        const tEnd = formatClockLabel(sleepStartIso, seg.end_offset_sec, timezoneIana);

        return (
          <rect
            key={`${seg.start_offset_sec}-${idx}`}
            x={x1}
            y={y}
            width={w}
            height={h}
            rx={2}
            fill={STAGE_COLOR[seg.stage]}
            fillOpacity={0.9}
          >
            <title>{`${STAGE_LABEL[seg.stage]} · ${tStart}–${tEnd} (${durMin} min)`}</title>
          </rect>
        );
      })}

      {timeTicks.map((t, idx) => (
        <text
          key={idx}
          x={t.x}
          y={height - 5}
          textAnchor={idx === 0 ? "start" : idx === timeTicks.length - 1 ? "end" : "middle"}
          fontSize="10"
          fill="currentColor"
          opacity={0.55}
        >
          {t.label}
        </text>
      ))}
    </svg>
  );
}
