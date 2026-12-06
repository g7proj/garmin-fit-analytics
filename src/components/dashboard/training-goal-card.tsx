"use client";

import { CheckCircle2, Flag, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatDuration, formatPaceSecPerKm } from "@/components/ui/formatters";
import type { Locale, UiDictionary } from "@/components/ui/i18n";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import type {
  ActiveGoalEvaluation,
  TrainingGoalDto,
  TrainingGoalPlanSource,
  TrainingGoalType,
} from "@/domain/analytics/weekly-review-goals";

interface TrainingGoalCardProps {
  readonly evaluation: ActiveGoalEvaluation | null;
  readonly goals: readonly TrainingGoalDto[];
  readonly isAuthenticatedDb: boolean;
  readonly onGoalsChanged: (nextGoals: TrainingGoalDto[]) => void;
  readonly locale: Locale;
  readonly dict: UiDictionary;
}

const DISTANCE_PRESETS: readonly { labelIt: string; labelEn: string; meters: number }[] = [
  { labelIt: "3K / VMA", labelEn: "3K / VMA", meters: 3000 },
  { labelIt: "5K", labelEn: "5K", meters: 5000 },
  { labelIt: "10K", labelEn: "10K", meters: 10_000 },
  { labelIt: "Mezza", labelEn: "Half", meters: 21_098 },
  { labelIt: "Maratona", labelEn: "Marathon", meters: 42_195 },
];

function parseTargetTimeToSec(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parts = trimmed.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0 || !Number.isInteger(n))) {
    return null;
  }
  if (parts.length === 2) {
    const [mm, ss] = parts as [number, number];
    if (ss >= 60) return null;
    const total = mm * 60 + ss;
    return total >= 60 && total <= 36_000 ? total : null;
  }
  if (parts.length === 3) {
    const [hh, mm, ss] = parts as [number, number, number];
    if (mm >= 60 || ss >= 60) return null;
    const total = hh * 3600 + mm * 60 + ss;
    return total >= 60 && total <= 36_000 ? total : null;
  }
  return null;
}

function formatClockDuration(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return "—";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.round(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function getDefaultFutureDateIso(daysAhead = 42): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function TrainingGoalCard({
  evaluation,
  goals,
  isAuthenticatedDb,
  onGoalsChanged,
  locale,
  dict,
}: TrainingGoalCardProps) {
  const isIt = locale === "it";
  const tooltipLabels = {
    what: dict.labels.tooltipWhat,
    how: dict.labels.tooltipHow,
    action: dict.labels.tooltipAction,
  };

  const [formOpen, setFormOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [planSource, setPlanSource] = useState<TrainingGoalPlanSource>("kiprun");
  const [goalType, setGoalType] = useState<TrainingGoalType>("race");
  const [distanceM, setDistanceM] = useState("10000");
  const [targetTimeStr, setTargetTimeStr] = useState("");
  const [targetDate, setTargetDate] = useState(() => getDefaultFutureDateIso(42));
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function openCreateForm() {
    setEditingGoalId(null);
    setTitle("");
    setPlanSource("kiprun");
    setGoalType("race");
    setDistanceM("10000");
    setTargetTimeStr("");
    setTargetDate(getDefaultFutureDateIso(42));
    setNotes("");
    setFormError(null);
    setFormOpen(true);
  }

  function openEditForm(goal: TrainingGoalDto) {
    setEditingGoalId(goal.id);
    setTitle(goal.title);
    setPlanSource(goal.plan_source);
    setGoalType(goal.goal_type);
    setDistanceM(String(goal.distance_m));
    setTargetTimeStr(goal.target_time_sec !== null ? formatClockDuration(goal.target_time_sec) : "");
    setTargetDate(goal.target_date);
    setNotes(goal.notes ?? "");
    setFormError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError(isIt ? "Inserisci un nome per la gara o test." : "Enter a goal title.");
      return;
    }

    const distNum = Math.round(Number(distanceM));
    if (!Number.isFinite(distNum) || distNum < 400 || distNum > 100_000) {
      setFormError(
        isIt
          ? "Distanza valida tra 400 m e 100.000 m."
          : "Distance must be between 400 m and 100,000 m.",
      );
      return;
    }

    let parsedTime: number | null = null;
    if (targetTimeStr.trim().length > 0) {
      parsedTime = parseTargetTimeToSec(targetTimeStr);
      if (parsedTime === null) {
        setFormError(
          isIt
            ? "Tempo target non valido (usa MM:SS oppure H:MM:SS, es. 45:00 o 1:42:30)."
            : "Invalid target time (use MM:SS or H:MM:SS, e.g. 45:00 or 1:42:30).",
        );
        return;
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      setFormError(isIt ? "Data target non valida." : "Invalid target date.");
      return;
    }

    const payload = {
      title: trimmedTitle,
      plan_source: planSource,
      goal_type: goalType,
      distance_m: distNum,
      target_time_sec: parsedTime,
      target_date: targetDate,
      status: "active" as const,
      notes: notes.trim().length > 0 ? notes.trim() : null,
    };

    if (!isAuthenticatedDb) {
      if (editingGoalId) {
        onGoalsChanged(
          goals.map((g) => (g.id === editingGoalId ? { ...g, ...payload } : g)),
        );
      } else {
        const localGoal: TrainingGoalDto = {
          id: `local-${Date.now()}`,
          ...payload,
        };
        onGoalsChanged([...goals, localGoal]);
      }
      setFormOpen(false);
      return;
    }

    setIsSaving(true);
    try {
      const endpoint = editingGoalId ? `/api/v1/goals/${editingGoalId}` : "/api/v1/goals";
      const method = editingGoalId ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        goal?: TrainingGoalDto;
        error?: { message?: string };
      };
      if (!res.ok || !json.goal) {
        setFormError(
          json.error?.message ??
            (isIt ? "Impossibile salvare l'obiettivo." : "Unable to save training goal."),
        );
        return;
      }

      const savedGoal = json.goal;
      if (editingGoalId) {
        onGoalsChanged(goals.map((g) => (g.id === savedGoal.id ? savedGoal : g)));
      } else {
        onGoalsChanged([...goals, savedGoal]);
      }
      setFormOpen(false);
    } catch {
      setFormError(isIt ? "Errore di rete durante il salvataggio." : "Network error saving goal.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleMarkCompleted(goal: TrainingGoalDto) {
    if (!isAuthenticatedDb) {
      onGoalsChanged(
        goals.map((g) => (g.id === goal.id ? { ...g, status: "completed" } : g)),
      );
      return;
    }
    const res = await fetch(`/api/v1/goals/${goal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    }).catch(() => null);
    if (res?.ok) {
      onGoalsChanged(
        goals.map((g) => (g.id === goal.id ? { ...g, status: "completed" } : g)),
      );
    }
  }

  async function handleDelete(goal: TrainingGoalDto) {
    if (!isAuthenticatedDb) {
      onGoalsChanged(goals.filter((g) => g.id !== goal.id));
      return;
    }
    const res = await fetch(`/api/v1/goals/${goal.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (res?.ok) {
      onGoalsChanged(goals.filter((g) => g.id !== goal.id));
    }
  }

  const phaseLabel = (phase: ActiveGoalEvaluation["phase"]): string => {
    switch (phase) {
      case "base":
        return isIt ? "Fase Base" : "Base Phase";
      case "build":
        return isIt ? "Costruzione" : "Build Phase";
      case "peak":
        return isIt ? "Picco" : "Peak Phase";
      case "taper":
        return isIt ? "Scarico / Taper" : "Taper";
      case "race_day":
        return isIt ? "Giorno Gara!" : "Race Day!";
      case "completed_due":
        return isIt ? "Data trascorsa" : "Past Due";
    }
  };

  const readinessBadge = (ev: ActiveGoalEvaluation): { label: string; cls: string } => {
    switch (ev.readinessStatus) {
      case "on_track":
        return {
          label: isIt ? "In linea con il target" : "On Track",
          cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        };
      case "within_reach":
        return {
          label: isIt ? "A portata" : "Within Reach",
          cls: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        };
      case "stretch":
        return {
          label: isIt ? "Target ambizioso" : "Stretch Goal",
          cls: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
        };
      case "unprojected":
        return {
          label: isIt ? "In costruzione" : "Building Baseline",
          cls: "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]",
        };
    }
  };

  const sourceLabel = (source: TrainingGoalPlanSource): string => {
    if (source === "kiprun") return "Kiprun Pacer";
    if (source === "garmin") return "Garmin Coach";
    return isIt ? "Personale" : "Custom Plan";
  };

  return (
    <article className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <Flag className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>{isIt ? "Obiettivo Gara / Test" : "Race & Test Goal"}</span>
          <MetricTooltip copy={dict.tooltips.training_goal} labels={tooltipLabels} />
        </div>

        <div className="flex items-center gap-2">
          {!formOpen && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-xs font-semibold text-indigo-600 transition hover:border-indigo-500/40 dark:text-indigo-300"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isIt ? "Nuovo obiettivo" : "Add Goal"}</span>
            </button>
          )}
        </div>
      </div>

      {!evaluation && !formOpen && (
        <p className="mt-2.5 text-xs text-[var(--text-muted)]">
          {isIt
            ? "Nessuna gara o test attivo. Imposta la tua prossima data obiettivo (es. programma Kiprun Pacer 10K o test VMA) per coordinare conto alla rovescia, proiezione passo e fase di scarico."
            : "No active race or test target. Add your Kiprun Pacer race date or time trial to align countdown, projected pace, and taper recovery guardrails."}
        </p>
      )}

      {evaluation && !formOpen && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {evaluation.goal.title}
                </h3>
                <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  {sourceLabel(evaluation.goal.plan_source)}
                </span>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  {phaseLabel(evaluation.phase)}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${readinessBadge(evaluation).cls}`}
                >
                  {readinessBadge(evaluation).label}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                {(evaluation.goal.distance_m / 1000).toFixed(evaluation.goal.distance_m % 1000 === 0 ? 0 : 1)}{" "}
                km · {evaluation.goal.target_date}
                {evaluation.goal.notes ? ` · ${evaluation.goal.notes}` : ""}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openEditForm(evaluation.goal)}
                aria-label={isIt ? "Modifica obiettivo" : "Edit goal"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleMarkCompleted(evaluation.goal)}
                aria-label={isIt ? "Segna completato" : "Mark completed"}
                title={isIt ? "Segna completato" : "Mark completed"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(evaluation.goal)}
                aria-label={isIt ? "Elimina obiettivo" : "Delete goal"}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
              <div className="text-[var(--text-muted)]">
                {isIt ? "Conto alla rovescia" : "Countdown"}
              </div>
              <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                {evaluation.daysRemaining >= 0
                  ? `${evaluation.daysRemaining} ${isIt ? "gg" : "d"}`
                  : `${Math.abs(evaluation.daysRemaining)} ${isIt ? "gg fa" : "d ago"}`}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                {evaluation.weeksRemaining} {isIt ? "sett." : "wks"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
              <div className="text-[var(--text-muted)]">
                {isIt ? "Target Kiprun / Tuo" : "Target Time"}
              </div>
              <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                {formatClockDuration(evaluation.goal.target_time_sec)}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                {evaluation.targetPaceSecPerKm !== null
                  ? formatPaceSecPerKm(evaluation.targetPaceSecPerKm)
                  : isIt
                    ? "Solo completamento"
                    : "Finish goal"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
              <div className="text-[var(--text-muted)]">
                {isIt ? "Proiezione Attuale" : "Current Projection"}
              </div>
              <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                {evaluation.projectedTimeSec !== null
                  ? formatDuration(evaluation.projectedTimeSec)
                  : "—"}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                {evaluation.projectedPaceSecPerKm !== null
                  ? formatPaceSecPerKm(evaluation.projectedPaceSecPerKm)
                  : "—"}
              </div>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] p-2.5">
              <div className="text-[var(--text-muted)]">
                {isIt ? "Scarto Passo" : "Pace Gap"}
              </div>
              <div className="mt-0.5 text-base font-bold tabular-nums text-[var(--text-primary)]">
                {evaluation.gapPaceSecPerKm !== null
                  ? `${evaluation.gapPaceSecPerKm > 0 ? "+" : ""}${evaluation.gapPaceSecPerKm} s/km`
                  : "—"}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                {evaluation.gapTimeSec !== null
                  ? `${evaluation.gapTimeSec > 0 ? "+" : ""}${evaluation.gapTimeSec}s ${isIt ? "totale" : "total"}`
                  : evaluation.projectionSource === "garmin_prediction"
                    ? "Garmin"
                    : evaluation.projectionSource === "benchmark_riegel"
                      ? "Riegel"
                      : "—"}
              </div>
            </div>
          </div>
        </div>
      )}

      {formOpen && (
        <form onSubmit={(e) => void handleSave(e)} className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {DISTANCE_PRESETS.map((preset) => (
              <button
                key={preset.meters}
                type="button"
                onClick={() => setDistanceM(String(preset.meters))}
                className={`min-h-9 rounded-md border px-2.5 text-xs font-medium transition ${
                  Number(distanceM) === preset.meters
                    ? "border-indigo-500/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]"
                }`}
              >
                {isIt ? preset.labelIt : preset.labelEn}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Nome gara o test *" : "Race / Test Title *"}
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isIt ? "es. Test 10K Kiprun Pacer" : "e.g. Spring 10K Kiprun"}
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm text-[var(--text-primary)]"
                maxLength={100}
                required
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Data obiettivo *" : "Target Date *"}
              </span>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm text-[var(--text-primary)]"
                required
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Distanza (metri) *" : "Distance (meters) *"}
              </span>
              <input
                type="number"
                value={distanceM}
                onChange={(e) => setDistanceM(e.target.value)}
                min={400}
                max={100000}
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm tabular-nums text-[var(--text-primary)]"
                required
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Tempo target (opz., MM:SS o H:MM:SS)" : "Target Time (opt., MM:SS or H:MM:SS)"}
              </span>
              <input
                type="text"
                value={targetTimeStr}
                onChange={(e) => setTargetTimeStr(e.target.value)}
                placeholder="45:00"
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm tabular-nums text-[var(--text-primary)]"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Piano collegato" : "Plan Source"}
              </span>
              <select
                value={planSource}
                onChange={(e) => setPlanSource(e.target.value as TrainingGoalPlanSource)}
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="kiprun">Kiprun Pacer</option>
                <option value="garmin">Garmin Coach</option>
                <option value="custom">{isIt ? "Personale" : "Custom"}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isIt ? "Tipo evento" : "Event Type"}
              </span>
              <select
                value={goalType}
                onChange={(e) => setGoalType(e.target.value as TrainingGoalType)}
                className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="race">{isIt ? "Gara su strada/trail" : "Race"}</option>
                <option value="time_trial">{isIt ? "Test a tempo" : "Time Trial"}</option>
                <option value="vma_test">{isIt ? "Test VMA / Soglia" : "VMA / Threshold Test"}</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium text-[var(--text-secondary)]">
              {isIt ? "Note (opz.)" : "Notes (optional)"}
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isIt ? "es. Passo obiettivo 4:30/km" : "e.g. Target pace 4:30/km"}
              maxLength={500}
              className="min-h-11 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 text-sm text-[var(--text-primary)]"
            />
          </label>

          {formError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-11 rounded-md border border-[var(--border-subtle)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {isIt ? "Annulla" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-11 rounded-md bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {isSaving
                ? isIt
                  ? "Salvo..."
                  : "Saving..."
                : editingGoalId
                  ? isIt
                    ? "Salva modifiche"
                    : "Save Changes"
                  : isIt
                    ? "Salva obiettivo"
                    : "Create Goal"}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
