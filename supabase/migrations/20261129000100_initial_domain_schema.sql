-- ============================================================================
-- Migration: 20261129000100_initial_domain_schema.sql
-- Repository: garmin-fit-analytics
-- Description: Immutable baseline multi-tenant schema, physiological CHECK
--              constraints, composite indexes, and strict Row-Level Security
--              (ENABLE + FORCE RLS) across all domain tables.
--              Uses native PostgreSQL 14+/16+ core `gen_random_uuid()`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Portable Auth Bootstrap (No-op on Supabase; enables vanilla Postgres 16)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
    END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;

CREATE TABLE IF NOT EXISTS auth.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'auth' AND p.proname = 'uid'
    ) THEN
        EXECUTE $fn$
            CREATE FUNCTION auth.uid()
            RETURNS UUID
            LANGUAGE sql
            STABLE
            AS $body$
                SELECT NULLIF(
                    COALESCE(
                        current_setting('request.jwt.claim.sub', true),
                        (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
                    ),
                    ''
                )::uuid;
            $body$;
        $fn$;
    END IF;
END $$;

GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. TENANT PROFILES
-- ----------------------------------------------------------------------------
CREATE TABLE public.tenant_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 80),
    default_timezone TEXT NOT NULL DEFAULT 'UTC' CHECK (char_length(btrim(default_timezone)) BETWEEN 1 AND 64),
    unit_preference TEXT NOT NULL DEFAULT 'metric' CHECK (unit_preference IN ('metric', 'imperial')),
    sex_biological TEXT NOT NULL DEFAULT 'unspecified' CHECK (sex_biological IN ('male', 'female', 'unspecified')),
    resting_hr_fallback_bpm SMALLINT CHECK (resting_hr_fallback_bpm BETWEEN 20 AND 140),
    max_hr_bpm SMALLINT NOT NULL DEFAULT 190 CHECK (max_hr_bpm BETWEEN 100 AND 240),
    lactate_threshold_hr_bpm SMALLINT CHECK (lactate_threshold_hr_bpm BETWEEN 80 AND 230),
    ftp_watts SMALLINT CHECK (ftp_watts BETWEEN 30 AND 700),
    body_mass_kg NUMERIC(5,2) CHECK (body_mass_kg BETWEEN 20.00 AND 300.00),
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'instance_admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_tenant_hr_order CHECK (
        resting_hr_fallback_bpm IS NULL OR resting_hr_fallback_bpm < max_hr_bpm
    )
);

CREATE INDEX idx_tenant_profiles_user_id ON public.tenant_profiles (user_id);

-- ----------------------------------------------------------------------------
-- 2. INVITATION TOKENS (Invite-Only Multi-Tenant Registration)
-- ----------------------------------------------------------------------------
CREATE TABLE public.invitation_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
    invited_email TEXT CHECK (invited_email IS NULL OR char_length(btrim(invited_email)) BETWEEN 3 AND 254),
    redeemed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    redeemed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_invitation_redemption_pair CHECK (
        (redeemed_at IS NULL AND redeemed_by_user_id IS NULL)
        OR (redeemed_at IS NOT NULL AND redeemed_by_user_id IS NOT NULL)
    )
);

CREATE INDEX idx_invitation_tokens_user_created ON public.invitation_tokens (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. WORKOUTS (Running, Olympic Weightlifting, Strength, Cardio, Hybrid)
-- ----------------------------------------------------------------------------
CREATE TABLE public.workouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_file_hash CHAR(64) NOT NULL CHECK (char_length(source_file_hash) = 64),
    source_format TEXT NOT NULL CHECK (source_format IN ('fit', 'tcx', 'gpx', 'garmin_json', 'manual')),
    parser_version TEXT NOT NULL DEFAULT '1.0.0',
    external_garmin_id TEXT,
    title TEXT CHECK (title IS NULL OR char_length(title) <= 160),
    notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 4000),
    sport_category TEXT NOT NULL CHECK (
        sport_category IN (
            'running',
            'strength',
            'olympic_lifting',
            'cycling',
            'swimming',
            'rowing',
            'cardio',
            'hybrid',
            'mobility',
            'other'
        )
    ),
    garmin_sport_raw TEXT,
    garmin_sub_sport_raw TEXT,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL CHECK (ended_at >= started_at),
    local_date DATE NOT NULL,
    timezone_iana TEXT NOT NULL DEFAULT 'UTC',
    elapsed_duration_sec INTEGER NOT NULL CHECK (elapsed_duration_sec >= 0),
    moving_duration_sec INTEGER NOT NULL CHECK (moving_duration_sec >= 0),
    distance_m NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (distance_m >= 0),
    elevation_gain_m NUMERIC(7,2) CHECK (elevation_gain_m >= 0),
    elevation_loss_m NUMERIC(7,2) CHECK (elevation_loss_m >= 0),
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 20 AND 245),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 20 AND 255),
    avg_speed_mps NUMERIC(6,3) CHECK (avg_speed_mps >= 0),
    max_speed_mps NUMERIC(6,3) CHECK (max_speed_mps >= 0),
    avg_cadence_spm SMALLINT CHECK (avg_cadence_spm >= 0),
    avg_stride_length_m NUMERIC(4,2) CHECK (avg_stride_length_m >= 0),
    avg_vertical_oscillation_mm NUMERIC(5,2) CHECK (avg_vertical_oscillation_mm >= 0),
    avg_ground_contact_time_ms SMALLINT CHECK (avg_ground_contact_time_ms >= 0),
    avg_power_watts SMALLINT CHECK (avg_power_watts >= 0),
    normalized_power_watts SMALLINT CHECK (normalized_power_watts >= 0),
    kilocalories INTEGER CHECK (kilocalories >= 0),
    training_effect_aerobic NUMERIC(3,1) CHECK (training_effect_aerobic BETWEEN 0.0 AND 5.0),
    training_effect_anaerobic NUMERIC(3,1) CHECK (training_effect_anaerobic BETWEEN 0.0 AND 5.0),
    trimp_banister NUMERIC(7,2) CHECK (trimp_banister >= 0),
    total_volume_load_kg NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (total_volume_load_kg >= 0),
    total_sets SMALLINT NOT NULL DEFAULT 0 CHECK (total_sets >= 0),
    total_reps INTEGER NOT NULL DEFAULT 0 CHECK (total_reps >= 0),
    session_rpe NUMERIC(3,1) CHECK (session_rpe BETWEEN 1.0 AND 10.0),
    hr_zone_seconds JSONB NOT NULL DEFAULT '{"z1":0,"z2":0,"z3":0,"z4":0,"z5":0}'::jsonb,
    route_polyline TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_workouts_id_user UNIQUE (id, user_id),
    CONSTRAINT uq_workouts_user_file_hash UNIQUE (user_id, source_file_hash),
    CONSTRAINT uq_workouts_user_start_sport UNIQUE (user_id, started_at, sport_category)
);

CREATE INDEX idx_workouts_user_started ON public.workouts (user_id, started_at DESC);
CREATE INDEX idx_workouts_user_local_date ON public.workouts (user_id, local_date DESC);
CREATE INDEX idx_workouts_user_sport_date ON public.workouts (user_id, sport_category, local_date DESC);

-- ----------------------------------------------------------------------------
-- 4. WORKOUT LAPS / SPLITS
-- ----------------------------------------------------------------------------
CREATE TABLE public.workout_laps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    lap_index SMALLINT NOT NULL CHECK (lap_index >= 0),
    started_at TIMESTAMPTZ NOT NULL,
    duration_sec NUMERIC(8,2) NOT NULL CHECK (duration_sec >= 0),
    distance_m NUMERIC(9,2) NOT NULL DEFAULT 0 CHECK (distance_m >= 0),
    avg_speed_mps NUMERIC(6,3) CHECK (avg_speed_mps >= 0),
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 20 AND 245),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 20 AND 255),
    avg_cadence_spm SMALLINT CHECK (avg_cadence_spm >= 0),
    avg_power_watts SMALLINT CHECK (avg_power_watts >= 0),
    elevation_gain_m NUMERIC(6,2) CHECK (elevation_gain_m >= 0),
    intensity_type TEXT NOT NULL DEFAULT 'active' CHECK (
        intensity_type IN ('warmup', 'active', 'rest', 'recovery', 'cooldown', 'other')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_workout_laps_owner FOREIGN KEY (workout_id, user_id)
        REFERENCES public.workouts(id, user_id) ON DELETE CASCADE,
    CONSTRAINT uq_workout_laps_order UNIQUE (workout_id, lap_index)
);

CREATE INDEX idx_workout_laps_user_workout ON public.workout_laps (user_id, workout_id, lap_index);

-- ----------------------------------------------------------------------------
-- 5. COMPACT WORKOUT TIME-SERIES STREAMS
-- ----------------------------------------------------------------------------
CREATE TABLE public.workout_streams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id UUID NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    sample_count INTEGER NOT NULL CHECK (sample_count >= 0),
    offset_sec INTEGER[] NOT NULL DEFAULT '{}',
    hr_bpm SMALLINT[],
    speed_mps REAL[],
    cadence_spm SMALLINT[],
    power_watts SMALLINT[],
    altitude_m REAL[],
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_workout_streams_owner FOREIGN KEY (workout_id, user_id)
        REFERENCES public.workouts(id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_workout_streams_user_workout ON public.workout_streams (user_id, workout_id);

-- ----------------------------------------------------------------------------
-- 6. STRENGTH & OLYMPIC WEIGHTLIFTING SETS
-- ----------------------------------------------------------------------------
CREATE TABLE public.strength_sets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    set_order SMALLINT NOT NULL CHECK (set_order >= 1),
    set_type TEXT NOT NULL DEFAULT 'working' CHECK (
        set_type IN ('warmup', 'working', 'dropset', 'amrap', 'failure', 'rest')
    ),
    exercise_slug TEXT NOT NULL CHECK (char_length(btrim(exercise_slug)) BETWEEN 1 AND 120),
    garmin_category_id SMALLINT,
    garmin_subcategory_id SMALLINT,
    garmin_exercise_name_raw TEXT,
    repetitions SMALLINT NOT NULL DEFAULT 0 CHECK (repetitions BETWEEN 0 AND 1000),
    weight_kg NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (weight_kg BETWEEN 0 AND 1500),
    is_bodyweight_plus_load BOOLEAN NOT NULL DEFAULT false,
    active_duration_sec NUMERIC(7,2) CHECK (active_duration_sec >= 0),
    rest_duration_sec NUMERIC(7,2) CHECK (rest_duration_sec >= 0),
    rpe NUMERIC(3,1) CHECK (rpe BETWEEN 1.0 AND 10.0),
    is_to_failure BOOLEAN NOT NULL DEFAULT false,
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 20 AND 245),
    peak_hr_bpm SMALLINT CHECK (peak_hr_bpm BETWEEN 20 AND 255),
    estimated_1rm_kg NUMERIC(6,2) CHECK (estimated_1rm_kg >= 0),
    set_volume_load_kg NUMERIC(9,2) GENERATED ALWAYS AS (
        CASE
            WHEN set_type IN ('working', 'dropset', 'amrap', 'failure')
            THEN ROUND(repetitions * weight_kg, 2)
            ELSE 0
        END
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_strength_sets_owner FOREIGN KEY (workout_id, user_id)
        REFERENCES public.workouts(id, user_id) ON DELETE CASCADE,
    CONSTRAINT uq_strength_sets_order UNIQUE (workout_id, set_order)
);

CREATE INDEX idx_strength_sets_user_exercise ON public.strength_sets (user_id, exercise_slug, created_at DESC);
CREATE INDEX idx_strength_sets_user_workout ON public.strength_sets (user_id, workout_id, set_order);

-- ----------------------------------------------------------------------------
-- 7. SLEEP RECORDS (Attributed to Wake-Up Local Calendar Date)
-- ----------------------------------------------------------------------------
CREATE TABLE public.sleep_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    calendar_date DATE NOT NULL,
    sleep_start_at TIMESTAMPTZ NOT NULL,
    sleep_end_at TIMESTAMPTZ NOT NULL CHECK (sleep_end_at > sleep_start_at),
    timezone_iana TEXT NOT NULL DEFAULT 'UTC',
    total_sleep_sec INTEGER NOT NULL CHECK (total_sleep_sec BETWEEN 0 AND 86400),
    deep_sleep_sec INTEGER NOT NULL DEFAULT 0 CHECK (deep_sleep_sec >= 0),
    light_sleep_sec INTEGER NOT NULL DEFAULT 0 CHECK (light_sleep_sec >= 0),
    rem_sleep_sec INTEGER NOT NULL DEFAULT 0 CHECK (rem_sleep_sec >= 0),
    awake_sec INTEGER NOT NULL DEFAULT 0 CHECK (awake_sec >= 0),
    nap_total_sec INTEGER NOT NULL DEFAULT 0 CHECK (nap_total_sec >= 0),
    sleep_score SMALLINT CHECK (sleep_score BETWEEN 0 AND 100),
    sleep_quality_qualifier TEXT CHECK (sleep_quality_qualifier IN ('EXCELLENT', 'GOOD', 'FAIR', 'POOR')),
    avg_overnight_hr_bpm NUMERIC(5,2) CHECK (avg_overnight_hr_bpm BETWEEN 20 AND 220),
    lowest_overnight_hr_bpm SMALLINT CHECK (lowest_overnight_hr_bpm BETWEEN 20 AND 220),
    avg_overnight_hrv_ms NUMERIC(6,2) CHECK (avg_overnight_hrv_ms BETWEEN 1 AND 350),
    avg_respiration_brpm NUMERIC(4,1) CHECK (avg_respiration_brpm BETWEEN 4.0 AND 50.0),
    avg_spo2_pct NUMERIC(4,1) CHECK (avg_spo2_pct BETWEEN 50.0 AND 100.0),
    restless_moments_count SMALLINT CHECK (restless_moments_count >= 0),
    hypnogram_stages JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_payload_hash CHAR(64) NOT NULL CHECK (char_length(source_payload_hash) = 64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_sleep_records_user_date UNIQUE (user_id, calendar_date)
);

CREATE INDEX idx_sleep_records_user_date ON public.sleep_records (user_id, calendar_date DESC);

-- ----------------------------------------------------------------------------
-- 8. DAILY BIOMETRICS (Resting HR, Overnight HRV, Stress, Body Battery)
-- ----------------------------------------------------------------------------
CREATE TABLE public.daily_biometrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    calendar_date DATE NOT NULL,
    resting_hr_bpm SMALLINT CHECK (resting_hr_bpm BETWEEN 20 AND 220),
    seven_day_avg_rhr_bpm NUMERIC(5,2) CHECK (seven_day_avg_rhr_bpm BETWEEN 20 AND 220),
    min_hr_bpm SMALLINT CHECK (min_hr_bpm BETWEEN 20 AND 220),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 25 AND 255),
    hrv_overnight_avg_ms NUMERIC(6,2) CHECK (hrv_overnight_avg_ms BETWEEN 1 AND 350),
    hrv_5min_high_ms NUMERIC(6,2) CHECK (hrv_5min_high_ms BETWEEN 1 AND 400),
    hrv_7d_baseline_ms NUMERIC(6,2) CHECK (hrv_7d_baseline_ms BETWEEN 1 AND 350),
    hrv_baseline_low_ms NUMERIC(6,2) CHECK (hrv_baseline_low_ms >= 0),
    hrv_baseline_high_ms NUMERIC(6,2) CHECK (hrv_baseline_high_ms >= 0),
    hrv_status TEXT CHECK (hrv_status IN ('BALANCED', 'UNBALANCED', 'LOW', 'POOR', 'NONE')),
    stress_avg SMALLINT CHECK (stress_avg BETWEEN 0 AND 100),
    stress_max SMALLINT CHECK (stress_max BETWEEN 0 AND 100),
    stress_rest_sec INTEGER CHECK (stress_rest_sec >= 0),
    stress_low_sec INTEGER CHECK (stress_low_sec >= 0),
    stress_medium_sec INTEGER CHECK (stress_medium_sec >= 0),
    stress_high_sec INTEGER CHECK (stress_high_sec >= 0),
    body_battery_charged SMALLINT CHECK (body_battery_charged BETWEEN 0 AND 100),
    body_battery_drained SMALLINT CHECK (body_battery_drained BETWEEN 0 AND 100),
    body_battery_high SMALLINT CHECK (body_battery_high BETWEEN 0 AND 100),
    body_battery_low SMALLINT CHECK (body_battery_low BETWEEN 0 AND 100),
    body_battery_wake SMALLINT CHECK (body_battery_wake BETWEEN 0 AND 100),
    steps_count INTEGER CHECK (steps_count >= 0),
    floors_climbed NUMERIC(6,1) CHECK (floors_climbed >= 0),
    active_kilocalories INTEGER CHECK (active_kilocalories >= 0),
    total_kilocalories INTEGER CHECK (total_kilocalories >= 0),
    moderate_intensity_min SMALLINT CHECK (moderate_intensity_min >= 0),
    vigorous_intensity_min SMALLINT CHECK (vigorous_intensity_min >= 0),
    body_mass_kg NUMERIC(5,2) CHECK (body_mass_kg BETWEEN 20.00 AND 300.00),
    body_fat_pct NUMERIC(4,1) CHECK (body_fat_pct BETWEEN 1.0 AND 75.0),
    vo2max_running NUMERIC(4,1) CHECK (vo2max_running BETWEEN 10.0 AND 99.0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_daily_biometrics_user_date UNIQUE (user_id, calendar_date)
);

CREATE INDEX idx_daily_biometrics_user_date ON public.daily_biometrics (user_id, calendar_date DESC);

-- ----------------------------------------------------------------------------
-- 9. ATTACH UPDATED_AT TRIGGERS TO ALL PUBLIC TABLES
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenant_profiles',
        'invitation_tokens',
        'workouts',
        'workout_laps',
        'workout_streams',
        'strength_sets',
        'sleep_records',
        'daily_biometrics'
    ]
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at
             BEFORE UPDATE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 10. DATABASE-LEVEL ROW-LEVEL SECURITY (ENABLE + FORCE + EXPLICIT CRUD POLICIES)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenant_profiles',
        'invitation_tokens',
        'workouts',
        'workout_laps',
        'workout_streams',
        'strength_sets',
        'sleep_records',
        'daily_biometrics'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);

        EXECUTE format(
            'CREATE POLICY %I_select_own ON public.%I
             FOR SELECT TO authenticated
             USING ((SELECT auth.uid()) = user_id);',
            tbl, tbl
        );

        EXECUTE format(
            'CREATE POLICY %I_insert_own ON public.%I
             FOR INSERT TO authenticated
             WITH CHECK ((SELECT auth.uid()) = user_id);',
            tbl, tbl
        );

        EXECUTE format(
            'CREATE POLICY %I_update_own ON public.%I
             FOR UPDATE TO authenticated
             USING ((SELECT auth.uid()) = user_id)
             WITH CHECK ((SELECT auth.uid()) = user_id);',
            tbl, tbl
        );

        EXECUTE format(
            'CREATE POLICY %I_delete_own ON public.%I
             FOR DELETE TO authenticated
             USING ((SELECT auth.uid()) = user_id);',
            tbl, tbl
        );
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 11. SECURITY-DEFINER INVITATION REDEMPTION RPC (Zero Token Table Leakage)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation_token(
    raw_token_hash CHAR(64),
    claiming_email TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    caller_uid UUID;
    matched_id UUID;
BEGIN
    caller_uid := auth.uid();
    IF caller_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to redeem invitation token';
    END IF;

    UPDATE public.invitation_tokens
    SET redeemed_by_user_id = caller_uid,
        redeemed_at = now()
    WHERE token_hash = raw_token_hash
      AND redeemed_at IS NULL
      AND expires_at > now()
      AND (
          invited_email IS NULL
          OR (claiming_email IS NOT NULL AND lower(btrim(invited_email)) = lower(btrim(claiming_email)))
      )
    RETURNING id INTO matched_id;

    RETURN matched_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_invitation_token(CHAR(64), TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_invitation_token(CHAR(64), TEXT) TO authenticated;
