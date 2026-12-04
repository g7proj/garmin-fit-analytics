-- Forward-only migration: Intra-Night Sleep Streams & Respiratory Screening Summaries
-- Preserves strict multi-tenant RLS isolation and physiological CHECK constraints.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_sleep_records_id_user'
      AND conrelid = 'public.sleep_records'::regclass
  ) THEN
    ALTER TABLE public.sleep_records
      ADD CONSTRAINT uq_sleep_records_id_user UNIQUE (id, user_id);
  END IF;
END $$;

ALTER TABLE public.sleep_records
  ADD COLUMN IF NOT EXISTS est_odi3_per_hour NUMERIC(5,1)
    CHECK (est_odi3_per_hour IS NULL OR est_odi3_per_hour BETWEEN 0.0 AND 200.0),
  ADD COLUMN IF NOT EXISTS est_odi4_per_hour NUMERIC(5,1)
    CHECK (est_odi4_per_hour IS NULL OR est_odi4_per_hour BETWEEN 0.0 AND 200.0),
  ADD COLUMN IF NOT EXISTS spo2_min_pct NUMERIC(4,1)
    CHECK (spo2_min_pct IS NULL OR spo2_min_pct BETWEEN 50.0 AND 100.0),
  ADD COLUMN IF NOT EXISTS spo2_t90_sec INTEGER
    CHECK (spo2_t90_sec IS NULL OR spo2_t90_sec BETWEEN 0 AND 86400),
  ADD COLUMN IF NOT EXISTS cvhr_index_per_hour NUMERIC(5,1)
    CHECK (cvhr_index_per_hour IS NULL OR cvhr_index_per_hour BETWEEN 0.0 AND 200.0),
  ADD COLUMN IF NOT EXISTS valid_spo2_sec INTEGER
    CHECK (valid_spo2_sec IS NULL OR valid_spo2_sec BETWEEN 0 AND 86400),
  ADD COLUMN IF NOT EXISTS respiratory_algorithm_version TEXT;

CREATE TABLE IF NOT EXISTS public.sleep_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sleep_record_id UUID NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  hr_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  hr_bpm SMALLINT[] NOT NULL DEFAULT '{}',
  spo2_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  spo2_pct SMALLINT[] NOT NULL DEFAULT '{}',
  spo2_confidence SMALLINT[] NOT NULL DEFAULT '{}',
  resp_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  resp_brpm REAL[] NOT NULL DEFAULT '{}',
  movement_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  movement_level REAL[] NOT NULL DEFAULT '{}',
  hrv_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  hrv_ms REAL[] NOT NULL DEFAULT '{}',
  stress_offset_sec INTEGER[] NOT NULL DEFAULT '{}',
  stress_level SMALLINT[] NOT NULL DEFAULT '{}',
  breathing_disruption_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  parser_version TEXT NOT NULL DEFAULT '1.0.0',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_sleep_streams_owner FOREIGN KEY (sleep_record_id, user_id)
    REFERENCES public.sleep_records(id, user_id) ON DELETE CASCADE,
  CONSTRAINT chk_sleep_streams_hr_len CHECK (cardinality(hr_offset_sec) = cardinality(hr_bpm)),
  CONSTRAINT chk_sleep_streams_spo2_len CHECK (
    cardinality(spo2_offset_sec) = cardinality(spo2_pct)
    AND cardinality(spo2_offset_sec) = cardinality(spo2_confidence)
  ),
  CONSTRAINT chk_sleep_streams_resp_len CHECK (cardinality(resp_offset_sec) = cardinality(resp_brpm)),
  CONSTRAINT chk_sleep_streams_move_len CHECK (cardinality(movement_offset_sec) = cardinality(movement_level)),
  CONSTRAINT chk_sleep_streams_hrv_len CHECK (cardinality(hrv_offset_sec) = cardinality(hrv_ms)),
  CONSTRAINT chk_sleep_streams_stress_len CHECK (cardinality(stress_offset_sec) = cardinality(stress_level))
);

CREATE INDEX IF NOT EXISTS idx_sleep_streams_user_record
  ON public.sleep_streams (user_id, sleep_record_id);

DROP TRIGGER IF EXISTS trg_sleep_streams_updated_at ON public.sleep_streams;
CREATE TRIGGER trg_sleep_streams_updated_at
  BEFORE UPDATE ON public.sleep_streams
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sleep_streams TO authenticated;

ALTER TABLE public.sleep_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sleep_streams FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sleep_streams_select_own ON public.sleep_streams;
CREATE POLICY sleep_streams_select_own ON public.sleep_streams
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS sleep_streams_insert_own ON public.sleep_streams;
CREATE POLICY sleep_streams_insert_own ON public.sleep_streams
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS sleep_streams_update_own ON public.sleep_streams;
CREATE POLICY sleep_streams_update_own ON public.sleep_streams
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS sleep_streams_delete_own ON public.sleep_streams;
CREATE POLICY sleep_streams_delete_own ON public.sleep_streams
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);
