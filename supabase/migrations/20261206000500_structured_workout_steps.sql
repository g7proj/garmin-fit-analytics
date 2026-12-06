-- Forward-only migration: Structured workout steps & Garmin/Kiprun target metadata
-- Safe and idempotent; preserves existing FORCE ROW LEVEL SECURITY policies on public.workouts and public.workout_laps.

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS structured_workout JSONB;

ALTER TABLE public.workout_laps
  ADD COLUMN IF NOT EXISTS wkt_step_index SMALLINT
  CHECK (wkt_step_index IS NULL OR wkt_step_index >= 0);

COMMENT ON COLUMN public.workouts.structured_workout IS
  'Canonical structured workout steps and prescribed targets recovered from FIT workout_step messages or Garmin Connect typedsplits/stepdetails.';

COMMENT ON COLUMN public.workout_laps.wkt_step_index IS
  'Zero-based index linking a recorded FIT lap (including Auto-Lap splits) to its originating structured workout step.';
