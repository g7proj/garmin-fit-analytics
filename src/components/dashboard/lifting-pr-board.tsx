"use client";

import { Flame, Trophy } from "lucide-react";
import { useState } from "react";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type { LiftingPrBoard as LiftingPrBoardModel } from "@/domain/analytics/personal-records";

interface LiftingPrBoardProps {
  readonly board: LiftingPrBoardModel;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

export function LiftingPrBoard({ board, locale, dict }: LiftingPrBoardProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const [selectedSlug, setSelectedSlug] = useState<string | null>(
    board.exercises[0]?.exerciseSlug ?? null,
  );

  if (board.exercises.length === 0) {
    return null;
  }

  const activeExercise =
    board.exercises.find((e) => e.exerciseSlug === selectedSlug) ?? board.exercises[0];
  if (!activeExercise) {
    return null;
  }

  return (
    <article className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            {isIt ? "Bacheca Personal Record — Pesi" : "Lifting Personal Records"}
          </h3>
          <MetricTooltip copy={dict.tooltips.lifting_pr_board} labels={tooltipLabels} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {board.topDotsExercise?.dotsScore !== null &&
            board.topDotsExercise?.dotsScore !== undefined && (
              <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                Top DOTS: {board.topDotsExercise.dotsScore} ({board.topDotsExercise.exerciseSlug})
              </span>
            )}
          {board.recentPrCount30d > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Flame className="h-3 w-3" aria-hidden="true" />
              {board.recentPrCount30d} {isIt ? "PR ultimi 30g" : "PRs last 30d"}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {board.exercises.slice(0, 9).map((lift) => {
          const isSelected = lift.exerciseSlug === activeExercise.exerciseSlug;
          return (
            <button
              key={lift.exerciseSlug}
              type="button"
              onClick={() => setSelectedSlug(lift.exerciseSlug)}
              className={`min-h-11 rounded-md border p-3 text-left transition ${
                isSelected
                  ? "border-emerald-500/60 bg-emerald-500/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] hover:border-[var(--border-strong)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {lift.exerciseSlug}
                </span>
                {lift.hasRecentPr30d && (
                  <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {isIt ? "PR 30g" : "30d PR"}
                  </span>
                )}
              </div>

              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                  {lift.bestE1rm_kg} kg{" "}
                  <span className="text-xs font-normal text-[var(--text-muted)]">e1RM</span>
                </span>
                <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                  {lift.totalSessions} {isIt ? "sedute" : "sess."}
                  {lift.e1rmGainKg !== null && lift.e1rmGainKg > 0 && (
                    <strong className="ml-1 text-emerald-600 dark:text-emerald-400">
                      +{lift.e1rmGainKg}kg
                    </strong>
                  )}
                </span>
              </div>

              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                {lift.maxLoad && <span>Max {lift.maxLoad.weight_kg}kg</span>}
                {lift.best3Rm && <span>3RM {lift.best3Rm.weight_kg}kg</span>}
                {lift.best5Rm && <span>5RM {lift.best5Rm.weight_kg}kg</span>}
              </div>

              {(lift.ratioBodyWeight !== null ||
                lift.ratioLeanMass !== null ||
                lift.dotsScore !== null) && (
                <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] tabular-nums text-[var(--text-muted)]">
                  {lift.ratioBodyWeight !== null && <span>{lift.ratioBodyWeight}×BW</span>}
                  {lift.ratioLeanMass !== null && <span>{lift.ratioLeanMass}×LBM</span>}
                  {lift.dotsScore !== null && <span>DOTS {lift.dotsScore}</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected exercise e1RM progression chart */}
      <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-[var(--text-primary)]">
            <span className="font-mono text-emerald-600 dark:text-emerald-300">
              {activeExercise.exerciseSlug}
            </span>{" "}
            — {isIt ? "Progressione e1RM" : "e1RM Progression"}
          </div>
          <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
            {isIt ? "Top set:" : "Top set:"}{" "}
            <strong className="text-[var(--text-primary)]">
              {activeExercise.bestE1rmSetLabel}
            </strong>{" "}
            ({activeExercise.bestE1rmDate})
          </div>
        </div>

        {activeExercise.progression.length >= 2 ? (
          <svg
            viewBox="0 0 600 130"
            className="mt-2 h-32 w-full overflow-visible"
            role="img"
            aria-label={`${activeExercise.exerciseSlug} e1RM progression`}
          >
            {(() => {
              const pts = activeExercise.progression;
              const padX = 36;
              const padY = 20;
              const width = 600 - padX * 2;
              const height = 130 - padY * 2;
              const vals = pts.map((p) => p.e1rm_kg);
              const minVal = Math.min(...vals);
              const maxVal = Math.max(...vals);
              const span = Math.max(2, maxVal - minVal);

              const coords = pts.map((pt, idx) => {
                const x =
                  pts.length === 1
                    ? padX + width / 2
                    : padX + (idx / (pts.length - 1)) * width;
                const y = padY + height - ((pt.e1rm_kg - minVal) / span) * height;
                return { x, y, pt };
              });

              const polyPoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
              const labelEvery = Math.max(1, Math.ceil(coords.length / 6));

              return (
                <>
                  <line
                    x1={padX}
                    y1={padY + height}
                    x2={600 - padX}
                    y2={padY + height}
                    stroke="currentColor"
                    strokeOpacity="0.15"
                  />
                  <polyline
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.5"
                    points={polyPoints}
                  />
                  {coords.map(({ x, y, pt }, idx) => {
                    const showLabel =
                      pt.isNewPr || idx === coords.length - 1 || idx % labelEvery === 0;
                    return (
                      <g key={`${pt.workoutHash}-${idx}`}>
                        <circle
                          cx={x}
                          cy={y}
                          r={pt.isNewPr ? 5 : 3.5}
                          fill={pt.isNewPr ? "#f59e0b" : "#10b981"}
                        />
                        {showLabel && (
                          <>
                            <text
                              x={x}
                              y={Math.max(12, y - 8)}
                              textAnchor="middle"
                              className="fill-[var(--text-primary)] text-[10px] font-semibold"
                            >
                              {pt.e1rm_kg}
                            </text>
                            <text
                              x={x}
                              y={124}
                              textAnchor="middle"
                              className="fill-[var(--text-muted)] text-[9px]"
                            >
                              {pt.local_date.slice(2)}
                            </text>
                          </>
                        )}
                      </g>
                    );
                  })}
                </>
              );
            })()}
          </svg>
        ) : (
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {isIt
              ? "Registra almeno 2 sedute su questo esercizio per sbloccare la curva di progressione."
              : "Log at least 2 sessions on this exercise to plot the progression curve."}
          </p>
        )}
      </div>
    </article>
  );
}
