-- Forward-only migration: Training Goals (Kiprun Pacer / Garmin / Custom Race & Test Targets)
-- Enables multi-tenant race/test targets with strict PostgreSQL FORCE ROW LEVEL SECURITY.

CREATE TABLE IF NOT EXISTS public.training_goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
    plan_source TEXT NOT NULL DEFAULT 'kiprun'
        CHECK (plan_source IN ('kiprun', 'garmin', 'custom')),
    goal_type TEXT NOT NULL DEFAULT 'race'
        CHECK (goal_type IN ('race', 'time_trial', 'vma_test')),
    distance_m INTEGER NOT NULL CHECK (distance_m BETWEEN 400 AND 100000),
    target_time_sec INTEGER
        CHECK (target_time_sec IS NULL OR target_time_sec BETWEEN 60 AND 36000),
    target_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'completed', 'archived')),
    notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_training_goals_user_status_date
    ON public.training_goals (user_id, status, target_date ASC);

DROP TRIGGER IF EXISTS trg_training_goals_updated_at ON public.training_goals;
CREATE TRIGGER trg_training_goals_updated_at
    BEFORE UPDATE ON public.training_goals
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

REVOKE ALL ON public.training_goals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.training_goals TO authenticated;

ALTER TABLE public.training_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_goals FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS training_goals_select_own ON public.training_goals;
CREATE POLICY training_goals_select_own ON public.training_goals
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS training_goals_insert_own ON public.training_goals;
CREATE POLICY training_goals_insert_own ON public.training_goals
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS training_goals_update_own ON public.training_goals;
CREATE POLICY training_goals_update_own ON public.training_goals
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS training_goals_delete_own ON public.training_goals;
CREATE POLICY training_goals_delete_own ON public.training_goals
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);
