"use client";

import { Check, Pencil, X } from "lucide-react";
import type { RunningWorkoutItem } from "@/components/dashboard/running-tab-view";
import type { Locale } from "@/components/ui/i18n";
import {
  computeRelativeStrengthMetrics,
  resolveBodyMassForDate,
  resolveLeanMassForDate,
} from "@/domain/analytics/body-composition-analytics";
import type { buildHybridAnalyticsSnapshot } from "@/domain/analytics/hybrid-readiness";
import type { ParsedDailyBiometricDto } from "@/domain/biometrics/biometric-dto";

interface LiftingTabViewProps {
  readonly liftProgressions: ReturnType<typeof buildHybridAnalyticsSnapshot>["liftProgressions"];
  readonly liftingWorkouts: readonly RunningWorkoutItem[];
  readonly dailyBiometrics?: readonly ParsedDailyBiometricDto[] | undefined;
  readonly profileBodyMassKg?: number | null | undefined;
  readonly profileSex?: "male" | "female" | "unspecified" | undefined;
  readonly editingSetKey: string | null;
  readonly editSlug: string;
  readonly editReps: string;
  readonly editWeight: string;
  readonly onEditSlugChange: (value: string) => void;
  readonly onEditRepsChange: (value: string) => void;
  readonly onEditWeightChange: (value: string) => void;
  readonly onStartSetEdit: (
    workoutHash: string,
    setOrder: number,
    slug: string,
    reps: number,
    weight: number,
  ) => void;
  readonly onSaveSetEdit: (workout: RunningWorkoutItem, setOrder: number) => void;
  readonly onCancelSetEdit: () => void;
  readonly locale: Locale;
}

export function LiftingTabView({
  liftProgressions,
  liftingWorkouts,
  dailyBiometrics = [],
  profileBodyMassKg = null,
  profileSex = "unspecified",
  editingSetKey,
  editSlug,
  editReps,
  editWeight,
  onEditSlugChange,
  onEditRepsChange,
  onEditWeightChange,
  onStartSetEdit,
  onSaveSetEdit,
  onCancelSetEdit,
  locale,
}: LiftingTabViewProps) {
  const isIt = locale === "it";

  return (
    <section className="space-y-4">
      {liftProgressions.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {liftProgressions.slice(0, 6).map((lift) => {
            const latestDate = lift.points[lift.points.length - 1]?.local_date ?? "";
            const resolvedBw = latestDate
              ? (resolveBodyMassForDate(latestDate, dailyBiometrics, profileBodyMassKg)?.massKg ??
                null)
              : profileBodyMassKg;
            const resolvedLbm = latestDate
              ? resolveLeanMassForDate(latestDate, dailyBiometrics)
              : null;
            const rel = computeRelativeStrengthMetrics(
              lift.best_e1rm_kg,
              resolvedBw,
              resolvedLbm,
              profileSex,
            );

            return (
              <article
                key={lift.exercise_slug}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="font-mono text-xs text-emerald-600 dark:text-emerald-300">
                  {lift.exercise_slug}
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-xl font-bold tabular-nums text-[var(--text-primary)]">
                    {lift.best_e1rm_kg} kg
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {isIt ? "Miglior e1RM" : "Best e1RM"} ({lift.points.length}
                    {isIt ? "g" : "d"})
                  </span>
                </div>
                {(rel.ratioBodyWeight !== null || rel.dotsScore !== null) && (
                  <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] tabular-nums text-[var(--text-muted)]">
                    {rel.ratioBodyWeight !== null && (
                      <span>{rel.ratioBodyWeight}×BW</span>
                    )}
                    {rel.ratioLeanMass !== null && (
                      <span>{rel.ratioLeanMass}×LBM</span>
                    )}
                    {rel.dotsScore !== null && <span>DOTS {rel.dotsScore}</span>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {liftingWorkouts.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">
          {isIt
            ? "Nessuna serie di forza o sollevamento pesi trovata nei file caricati."
            : "No strength or Olympic weightlifting set messages found in uploaded files."}
        </p>
      ) : (
        liftingWorkouts.map((w) => (
          <article
            key={w.source_file_hash}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold capitalize text-[var(--text-primary)]">
                {w.title ?? w.sport_category.replace("_", " ")} · {w.local_date}
              </h2>
              <span className="text-sm font-semibold tabular-nums text-violet-600 dark:text-violet-300">
                {isIt ? "Volume di carico" : "Volume Load"}: {w.total_volume_load_kg.toLocaleString()} kg ({w.total_reps} reps)
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">{isIt ? "Esercizio" : "Exercise"}</th>
                    <th className="py-2 pr-2">{isIt ? "Rip." : "Reps"}</th>
                    <th className="py-2 pr-2">{isIt ? "Carico" : "Load"}</th>
                    <th className="py-2 pr-2">e1RM</th>
                    <th className="py-2 pr-2">{isIt ? "Recupero" : "Rest"}</th>
                    <th className="py-2 text-right">{isIt ? "Modifica" : "Edit"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {w.strength_sets.map((s) => {
                    const rowKey = `${w.source_file_hash}:${s.set_order}`;
                    const isEditing = editingSetKey === rowKey;
                    return (
                      <tr key={s.set_order}>
                        <td className="py-2 pr-2 tabular-nums">{s.set_order}</td>
                        <td className="py-2 pr-2 font-mono text-emerald-600 dark:text-emerald-300">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editSlug}
                              onChange={(e) => onEditSlugChange(e.target.value)}
                              aria-label={isIt ? "Modifica codice esercizio" : "Edit exercise slug"}
                              className="min-h-11 w-36 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          ) : (
                            s.exercise_slug
                          )}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={1000}
                              value={editReps}
                              onChange={(e) => onEditRepsChange(e.target.value)}
                              aria-label={isIt ? "Modifica ripetizioni" : "Edit repetitions"}
                              className="min-h-11 w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          ) : (
                            s.repetitions
                          )}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={1500}
                              step={0.5}
                              value={editWeight}
                              onChange={(e) => onEditWeightChange(e.target.value)}
                              aria-label={isIt ? "Modifica peso kg" : "Edit weight kg"}
                              className="min-h-11 w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-muted)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          ) : (
                            `${s.weight_kg} kg`
                          )}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">
                          {s.estimated_1rm_kg ? `${s.estimated_1rm_kg} kg` : "—"}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">
                          {s.rest_duration_sec ? `${s.rest_duration_sec}s` : "—"}
                        </td>
                        <td className="py-2 text-right">
                          {isEditing ? (
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => onSaveSetEdit(w, s.set_order)}
                                aria-label={isIt ? "Salva modifica serie" : "Save set edit"}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-600 hover:bg-emerald-500/30 dark:text-emerald-300"
                              >
                                <Check className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={onCancelSetEdit}
                                aria-label={isIt ? "Annulla modifica serie" : "Cancel set edit"}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-[var(--bg-surface-muted)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              >
                                <X className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onStartSetEdit(
                                  w.source_file_hash,
                                  s.set_order,
                                  s.exercise_slug,
                                  s.repetitions,
                                  s.weight_kg,
                                )
                              }
                              aria-label={`${isIt ? "Modifica serie" : "Edit set"} ${s.set_order}`}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-emerald-600 dark:hover:text-emerald-300"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>
        ))
      )}
    </section>
  );
}
