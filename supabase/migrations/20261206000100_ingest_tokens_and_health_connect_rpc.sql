-- Forward-only migration: Personal Health Connect Ingest Tokens & Scoped RPC
-- Enforces strict PostgreSQL FORCE ROW LEVEL SECURITY with zero service_role usage.

CREATE TABLE IF NOT EXISTS public.ingest_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'health_connect' CHECK (provider IN ('health_connect')),
    label TEXT NOT NULL DEFAULT 'Android Health Connect' CHECK (char_length(label) BETWEEN 1 AND 80),
    token_hash CHAR(64) NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
    token_prefix TEXT NOT NULL CHECK (char_length(token_prefix) BETWEEN 4 AND 24),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ingest_tokens_user_provider
    ON public.ingest_tokens (user_id, provider, created_at DESC);

DROP TRIGGER IF EXISTS trg_ingest_tokens_updated_at ON public.ingest_tokens;
CREATE TRIGGER trg_ingest_tokens_updated_at
    BEFORE UPDATE ON public.ingest_tokens
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

REVOKE ALL ON public.ingest_tokens FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ingest_tokens TO authenticated;

ALTER TABLE public.ingest_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingest_tokens FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ingest_tokens_select_own ON public.ingest_tokens;
CREATE POLICY ingest_tokens_select_own ON public.ingest_tokens
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS ingest_tokens_insert_own ON public.ingest_tokens;
CREATE POLICY ingest_tokens_insert_own ON public.ingest_tokens
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS ingest_tokens_update_own ON public.ingest_tokens;
CREATE POLICY ingest_tokens_update_own ON public.ingest_tokens
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS ingest_tokens_delete_own ON public.ingest_tokens;
CREATE POLICY ingest_tokens_delete_own ON public.ingest_tokens
    FOR DELETE TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.ingest_health_connect_measurements(
    p_token_hash CHAR(64),
    p_entries JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_token_id UUID;
    v_user_id UUID;
    v_timezone TEXT;
    v_entry JSONB;
    v_raw_date TEXT;
    v_raw_ts TEXT;
    v_calendar_date DATE;
    v_mass_kg NUMERIC(5,2);
    v_fat_pct NUMERIC(4,1);
    v_upserted INTEGER := 0;
    v_latest_date DATE := NULL;
    v_latest_mass NUMERIC(5,2) := NULL;
    v_existing_max_date DATE := NULL;
BEGIN
    IF p_token_hash IS NULL OR char_length(btrim(p_token_hash)) <> 64 THEN
        RETURN jsonb_build_object('authorized', false, 'upserted', 0);
    END IF;

    SELECT id, user_id
    INTO v_token_id, v_user_id
    FROM public.ingest_tokens
    WHERE token_hash = p_token_hash
      AND provider = 'health_connect'
      AND revoked_at IS NULL
    LIMIT 1;

    IF v_token_id IS NULL OR v_user_id IS NULL THEN
        RETURN jsonb_build_object('authorized', false, 'upserted', 0);
    END IF;

    IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) > 200 THEN
        RETURN jsonb_build_object('authorized', true, 'upserted', 0);
    END IF;

    SELECT COALESCE(NULLIF(btrim(default_timezone), ''), 'UTC')
    INTO v_timezone
    FROM public.tenant_profiles
    WHERE user_id = v_user_id
    LIMIT 1;

    IF v_timezone IS NULL THEN
        v_timezone := 'UTC';
    END IF;

    FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries)
    LOOP
        IF jsonb_typeof(v_entry) <> 'object' THEN
            CONTINUE;
        END IF;

        v_raw_date := NULLIF(btrim(v_entry->>'calendar_date'), '');
        v_raw_ts := NULLIF(btrim(v_entry->>'measured_at'), '');
        v_calendar_date := NULL;

        IF v_raw_date IS NOT NULL AND v_raw_date ~ '^\d{4}-\d{2}-\d{2}$' THEN
            BEGIN
                v_calendar_date := v_raw_date::date;
            EXCEPTION WHEN others THEN
                v_calendar_date := NULL;
            END;
        END IF;

        IF v_calendar_date IS NULL AND v_raw_ts IS NOT NULL THEN
            BEGIN
                v_calendar_date := (v_raw_ts::timestamptz AT TIME ZONE v_timezone)::date;
            EXCEPTION WHEN others THEN
                BEGIN
                    v_calendar_date := (v_raw_ts::timestamptz AT TIME ZONE 'UTC')::date;
                EXCEPTION WHEN others THEN
                    v_calendar_date := NULL;
                END;
            END;
        END IF;

        IF v_calendar_date IS NULL THEN
            BEGIN
                v_calendar_date := (now() AT TIME ZONE v_timezone)::date;
            EXCEPTION WHEN others THEN
                v_calendar_date := (now() AT TIME ZONE 'UTC')::date;
            END;
        END IF;

        v_mass_kg := NULL;
        IF NULLIF(btrim(v_entry->>'body_mass_kg'), '') IS NOT NULL THEN
            BEGIN
                v_mass_kg := ROUND((v_entry->>'body_mass_kg')::numeric, 2);
                IF v_mass_kg < 20.00 OR v_mass_kg > 300.00 THEN
                    v_mass_kg := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_mass_kg := NULL;
            END;
        END IF;

        v_fat_pct := NULL;
        IF NULLIF(btrim(v_entry->>'body_fat_pct'), '') IS NOT NULL THEN
            BEGIN
                v_fat_pct := ROUND((v_entry->>'body_fat_pct')::numeric, 1);
                IF v_fat_pct < 1.0 OR v_fat_pct > 75.0 THEN
                    v_fat_pct := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_fat_pct := NULL;
            END;
        END IF;

        IF v_mass_kg IS NULL AND v_fat_pct IS NULL THEN
            CONTINUE;
        END IF;

        INSERT INTO public.daily_biometrics (
            user_id,
            calendar_date,
            body_mass_kg,
            body_fat_pct
        )
        VALUES (
            v_user_id,
            v_calendar_date,
            v_mass_kg,
            v_fat_pct
        )
        ON CONFLICT (user_id, calendar_date) DO UPDATE
        SET body_mass_kg = COALESCE(EXCLUDED.body_mass_kg, public.daily_biometrics.body_mass_kg),
            body_fat_pct = COALESCE(EXCLUDED.body_fat_pct, public.daily_biometrics.body_fat_pct);

        v_upserted := v_upserted + 1;

        IF v_mass_kg IS NOT NULL AND (v_latest_date IS NULL OR v_calendar_date >= v_latest_date) THEN
            v_latest_date := v_calendar_date;
            v_latest_mass := v_mass_kg;
        END IF;
    END LOOP;

    IF v_latest_mass IS NOT NULL THEN
        SELECT MAX(calendar_date)
        INTO v_existing_max_date
        FROM public.daily_biometrics
        WHERE user_id = v_user_id
          AND body_mass_kg IS NOT NULL;

        IF v_latest_date >= COALESCE(v_existing_max_date, v_latest_date) THEN
            UPDATE public.tenant_profiles
            SET body_mass_kg = v_latest_mass
            WHERE user_id = v_user_id;
        END IF;
    END IF;

    UPDATE public.ingest_tokens
    SET last_used_at = now()
    WHERE id = v_token_id;

    RETURN jsonb_build_object('authorized', true, 'upserted', v_upserted);
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_health_connect_measurements(CHAR(64), JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ingest_health_connect_measurements(CHAR(64), JSONB) TO anon, authenticated;
