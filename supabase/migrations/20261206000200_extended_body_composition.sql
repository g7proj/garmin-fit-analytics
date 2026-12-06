-- Forward-only migration: Extended Body Composition Columns & Health Connect RPC Update
-- Adds lean_body_mass_kg, bone_mass_kg, body_water_mass_kg, and bmr_kcal to daily_biometrics
-- with physiological CHECK constraints and non-destructive COALESCE upserts.

ALTER TABLE public.daily_biometrics
    ADD COLUMN IF NOT EXISTS lean_body_mass_kg NUMERIC(5,2)
        CHECK (lean_body_mass_kg IS NULL OR lean_body_mass_kg BETWEEN 10.00 AND 250.00),
    ADD COLUMN IF NOT EXISTS bone_mass_kg NUMERIC(4,2)
        CHECK (bone_mass_kg IS NULL OR bone_mass_kg BETWEEN 0.50 AND 20.00),
    ADD COLUMN IF NOT EXISTS body_water_mass_kg NUMERIC(5,2)
        CHECK (body_water_mass_kg IS NULL OR body_water_mass_kg BETWEEN 5.00 AND 200.00),
    ADD COLUMN IF NOT EXISTS bmr_kcal SMALLINT
        CHECK (bmr_kcal IS NULL OR bmr_kcal BETWEEN 500 AND 6000);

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
    v_lean_mass_kg NUMERIC(5,2);
    v_bone_mass_kg NUMERIC(4,2);
    v_water_mass_kg NUMERIC(5,2);
    v_bmr_kcal SMALLINT;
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

        v_lean_mass_kg := NULL;
        IF NULLIF(btrim(v_entry->>'lean_body_mass_kg'), '') IS NOT NULL THEN
            BEGIN
                v_lean_mass_kg := ROUND((v_entry->>'lean_body_mass_kg')::numeric, 2);
                IF v_lean_mass_kg < 10.00 OR v_lean_mass_kg > 250.00 THEN
                    v_lean_mass_kg := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_lean_mass_kg := NULL;
            END;
        END IF;

        v_bone_mass_kg := NULL;
        IF NULLIF(btrim(v_entry->>'bone_mass_kg'), '') IS NOT NULL THEN
            BEGIN
                v_bone_mass_kg := ROUND((v_entry->>'bone_mass_kg')::numeric, 2);
                IF v_bone_mass_kg < 0.50 OR v_bone_mass_kg > 20.00 THEN
                    v_bone_mass_kg := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_bone_mass_kg := NULL;
            END;
        END IF;

        v_water_mass_kg := NULL;
        IF NULLIF(btrim(v_entry->>'body_water_mass_kg'), '') IS NOT NULL THEN
            BEGIN
                v_water_mass_kg := ROUND((v_entry->>'body_water_mass_kg')::numeric, 2);
                IF v_water_mass_kg < 5.00 OR v_water_mass_kg > 200.00 THEN
                    v_water_mass_kg := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_water_mass_kg := NULL;
            END;
        END IF;

        v_bmr_kcal := NULL;
        IF NULLIF(btrim(v_entry->>'bmr_kcal'), '') IS NOT NULL THEN
            BEGIN
                v_bmr_kcal := ROUND((v_entry->>'bmr_kcal')::numeric)::smallint;
                IF v_bmr_kcal < 500 OR v_bmr_kcal > 6000 THEN
                    v_bmr_kcal := NULL;
                END IF;
            EXCEPTION WHEN others THEN
                v_bmr_kcal := NULL;
            END;
        END IF;

        IF v_mass_kg IS NULL
           AND v_fat_pct IS NULL
           AND v_lean_mass_kg IS NULL
           AND v_bone_mass_kg IS NULL
           AND v_water_mass_kg IS NULL
           AND v_bmr_kcal IS NULL THEN
            CONTINUE;
        END IF;

        INSERT INTO public.daily_biometrics (
            user_id,
            calendar_date,
            body_mass_kg,
            body_fat_pct,
            lean_body_mass_kg,
            bone_mass_kg,
            body_water_mass_kg,
            bmr_kcal
        )
        VALUES (
            v_user_id,
            v_calendar_date,
            v_mass_kg,
            v_fat_pct,
            v_lean_mass_kg,
            v_bone_mass_kg,
            v_water_mass_kg,
            v_bmr_kcal
        )
        ON CONFLICT (user_id, calendar_date) DO UPDATE
        SET body_mass_kg = COALESCE(EXCLUDED.body_mass_kg, public.daily_biometrics.body_mass_kg),
            body_fat_pct = COALESCE(EXCLUDED.body_fat_pct, public.daily_biometrics.body_fat_pct),
            lean_body_mass_kg = COALESCE(EXCLUDED.lean_body_mass_kg, public.daily_biometrics.lean_body_mass_kg),
            bone_mass_kg = COALESCE(EXCLUDED.bone_mass_kg, public.daily_biometrics.bone_mass_kg),
            body_water_mass_kg = COALESCE(EXCLUDED.body_water_mass_kg, public.daily_biometrics.body_water_mass_kg),
            bmr_kcal = COALESCE(EXCLUDED.bmr_kcal, public.daily_biometrics.bmr_kcal);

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
