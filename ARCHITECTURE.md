# High-Level Architecture & Technical Specification (`garmin-fit-analytics`)

**Version:** 1.0.0  
**Status:** Approved Baseline Specification  
**Target Profile:** Zero-Cost, Multi-Tenant, Mobile-First PWA for Hybrid Athletic & Biometric Analytics

---

## 1. Architecture Options & Definitive Tech Stack Selection

### 1.1 Candidate Stack Profiles

#### Stack A: Unified TypeScript Full-Stack (Next.js App Router + Supabase PostgreSQL + Tailwind CSS)
- **Frontend & PWA:** Next.js 15+ (React 19, App Router, Server Components), Tailwind CSS v4, shadcn/ui primitives, uPlot / Recharts for lightweight mobile time-series canvas/SVG rendering, `serwist` for PWA manifest & offline caching.
- **Ingestion & API Layer:** Next.js Route Handlers / Server Actions + `@garmin/fitsdk` (Official Garmin FIT JavaScript SDK) + `fast-xml-parser` (`.tcx`/`.gpx`) + `fflate` (streaming zero-dependency ZIP decompression) + `zod` validation.
- **Auth & Persistence:** Supabase (PostgreSQL 16+, GoTrue Auth with invite-only hooks, native PostgreSQL Row-Level Security), deployable either via **Supabase Free Cloud + Vercel/Cloudflare** or **100% self-hosted Docker Compose**.

#### Stack B: Decoupled Python Data Backend + SPA Frontend (FastAPI + PostgreSQL + Vue 3 / Vite + Tailwind CSS)
- **Frontend & PWA:** Vue 3 (Composition API, TypeScript, Vite), `vite-plugin-pwa`, Pinia, Tailwind CSS, Apache ECharts / uPlot.
- **Ingestion & Analytics Backend:** Python 3.12 + FastAPI + Pydantic v2 + SQLAlchemy 2.0 (async `asyncpg`) + `garmin-fit-sdk` / `fitdecode` + `numpy`/`scipy` (Phase 2 regression & physiological modeling).
- **Auth & Persistence:** PostgreSQL 16+ with custom JWT session middleware + `SET LOCAL app.current_user_id` transaction-scoped RLS policies (or Supabase Postgres), packaged as a two-service or single-container static-mounted **Docker Compose** stack (or Fly.io / Render + Cloudflare Pages).

### 1.2 Comparative Architectural Matrix

| Evaluation Dimension | Stack A: Next.js + `@garmin/fitsdk` + Supabase/Postgres | Stack B: FastAPI (Python) + Postgres + Vue 3 SPA |
| :--- | :--- | :--- |
| **1. FIT Binary Parsing Maturity** | **High.** Garmin maintains `@garmin/fitsdk` directly from the official FIT Profile (`Profile.xlsx`), giving Day-1 support for modern messages (`workout_step`, `set` for weightlifting exercises, `hrv_status`, `sleep_level`, `running_dynamics`). Runs in V8 with fast `Uint8Array` typed-array decoding (~15–40 ms per workout `.fit` file). | **Very High.** Garmin also maintains official Python `garmin-fit-sdk`, alongside battle-tested community `fitdecode`. Better ergonomics for batch scientific inspection, though pure-Python byte iteration is slightly slower per-file than V8 JIT unless batched in background workers. |
| **2. Sleep & Health JSON/Archive Ingestion** | **Very High.** Native JSON parsing in V8 is extraordinarily fast; `zod` discriminated unions validate heterogeneous Garmin Connect GDPR/DI-Connect JSON exports (`UDSFile`, `sleepData`, `hrvStatus`) and `.fit` monitoring files with end-to-end TypeScript type safety shared directly with the UI. | **Very High.** Pydantic v2 (Rust-backed `pydantic-core`) parses and validates multi-megabyte Garmin JSON/CSV dumps at near-native speed with rich coercion and custom validators for messy health exports. |
| **3. Mobile UI & PWA Rendering Performance** | **Excellent.** React Server Components keep heavy data aggregation and parser bundles (`@garmin/fitsdk`) **100% off the client bundle**, shipping minimal JS over cellular connections. Streaming SSR (`Suspense`) delivers sub-second First Contentful Paint (FCP) on mid-range smartphones. | **Excellent Runtime, Slower Cold Load.** Vue 3's fine-grained reactivity excels at interactive chart scrubbing, but pure client-side SPA architecture requires client hydration + API round-trips on mobile cold boot unless SSR (Nuxt) is added. |
| **4. Multi-Tenant RLS & Auth Ergonomics** | **Turnkey.** Supabase Auth + PostgREST/Server-Client JWT forwarding natively binds `auth.uid()` inside PostgreSQL RLS policies with zero custom session-variable plumbing. | **Moderate Boilerplate.** Requires custom FastAPI JWT auth, invitation token management, password reset flows, and explicit SQLAlchemy `SET LOCAL` session-context injection on every pooled DB transaction to enforce Postgres RLS safely. |
| **5. Zero-Cost Hosting & Ops Footprint** | **Best-in-Class.** Runs at **$0.00/mo** on Vercel Hobby / Cloudflare Workers + Supabase Free Tier (500 MB DB, 1 GB storage, 50k MAU) **OR** a single self-hosted Docker Compose stack. Single language (`TypeScript`) across DB types, parsers, analytics, and UI. | **Split Deployment on Cloud Free Tiers.** Hosting Python FastAPI on free cloud tiers (Render/Fly free limits) suffers from cold-start spin-downs (15–50s delay on mobile load), making self-hosted VPS/homelab Docker virtually mandatory for snappy UX. |
| **6. Phase 2 Physiological Modeling** | **Strong.** ACWR (EWMA), Banister TRIMP, e1RM, Volume Load, Pearson/Spearman correlations, and OLS linear trend forecasting are clean $O(N)$ algebraic operations trivially implemented in ~300 LOC of pure, typed TypeScript + SQL window functions. | **Superior only for Heavy ML.** Unmatched if training gradient-boosted trees (`scikit-learn`) or Bayesian state-space models (`PyMC`), which exceed Phase 2's transparent physiological formulas. |

### 1.3 Definitive Recommendation: **Stack A (Next.js + TypeScript + `@garmin/fitsdk` + PostgreSQL/Supabase + Tailwind CSS)**

**Architectural Rationale:**
1. **Zero Cold-Start Mobile Experience at $0 Cost:** Unlike free-tier Python containers that sleep and stall mobile PWA launches for 30+ seconds, Stack A runs serverless or self-hosted with instant edge/SSR responses and zero client-bundle bloat from binary parsers.
2. **Official Garmin FIT Parity:** `@garmin/fitsdk` is officially generated by Garmin from the exact same FIT Global Profile SDK as their C++/Java/Python libraries, natively decoding `set` messages (strength exercise category, repetitions, weight, active/rest set type), `record` streams, `lap` splits, `hrv` R-R intervals, and `monitoring` / `sleep` messages.
3. **End-to-End Type & Security Continuity:** A single strict TypeScript monorepo/codebase eliminates schema drift between FIT decoders, Zod validators, Supabase-generated PostgreSQL RLS types, and mobile dashboard components.
4. **Dual-Mode Portability:** By relying on standard PostgreSQL RLS, standard SQL migrations, and containerized Next.js (`output: 'standalone'`), the platform runs identically on a self-hosted Raspberry Pi / homelab Docker Compose stack or a zero-cost cloud deployment.

---

## 2. System Architecture Overview

```mermaid
flowchart TD
    subgraph Client["Mobile-First PWA Client (Browser / Smartphone)"]
        UI["Responsive Dashboard & Views (Tailwind + uPlot)"]
        UploadUI["Client File Pre-Check (Size, Extension, SHA-256)"]
        SW["Service Worker (App Shell & Read Cache)"]
    end

    subgraph AppServer["Application Server (Next.js Standalone / Edge-Ready)"]
        AuthMW["Auth & Tenant Guard (JWT + Invite Policy)"]
        IngestAPI["Ingestion Pipeline Controller"]
        
        subgraph Parsers["Pure Ingestion & Parser Engine"]
            FitDec["@garmin/fitsdk Binary Decoder (CRC16 + Header Check)"]
            XmlDec["TCX / GPX Safe XML Decoder (No XXE)"]
            JsonDec["Garmin Connect JSON/CSV Biometric Decoder"]
            Norm["UTC & Local-Date Normalizer + Zod Validator"]
        end

        subgraph Domain["Core Biometrics & Hybrid Analytics Engine"]
            LoadCalc["TRIMP, Volume Load, e1RM, Zone Aggregator"]
            FatigueCalc["EWMA ACWR (7d:28d) & Readiness Engine"]
        end
    end

    subgraph Database["PostgreSQL 16+ (Supabase / Self-Hosted Docker)"]
        RLS["Row-Level Security Gate (auth.uid() = user_id)"]
        Tables[("Tenants, Workouts, Laps, Strength Sets,\nSleep Records, Daily Biometrics, Rollups")]
    end

    UI --> AuthMW
    UploadUI --> IngestAPI
    IngestAPI --> AuthMW
    AuthMW --> FitDec & XmlDec & JsonDec
    FitDec & XmlDec & JsonDec --> Norm
    Norm --> LoadCalc
    LoadCalc --> RLS
    FatigueCalc --> RLS
    RLS --> Tables
```

---

## 3. Comprehensive Domain Data Model

All tables reside in the `public` schema, enforce `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, and scope every record via `user_id` (`tenant_id` in single-user-per-tenant mode, extensible to coach/team read grants via a `tenant_memberships` table in future releases without altering fact tables).

### 3.1 Entity-Relationship Diagram

```mermaid
erDiagram
    TENANT_PROFILES ||--o{ INVITATION_TOKENS : "creates (admin)"
    TENANT_PROFILES ||--o{ INGESTION_LOGS : "uploads"
    TENANT_PROFILES ||--o{ WORKOUTS : "owns"
    TENANT_PROFILES ||--o{ SLEEP_RECORDS : "owns"
    TENANT_PROFILES ||--o{ DAILY_BIOMETRICS : "owns"
    WORKOUTS ||--o{ WORKOUT_LAPS : "contains"
    WORKOUTS ||--o{ STRENGTH_SETS : "contains"
    WORKOUTS ||--o| WORKOUT_STREAMS : "stores compressed series"

    TENANT_PROFILES {
        uuid user_id PK "FK -> auth.users.id"
        text display_name
        text default_timezone "IANA e.g. Europe/Rome"
        text unit_preference "metric | imperial"
        smallint resting_hr_fallback_bpm
        smallint max_hr_bpm
        smallint lactate_threshold_hr_bpm
        numeric ftp_watts
        numeric body_mass_kg
        text role "member | instance_admin"
    }

    WORKOUTS {
        uuid id PK
        uuid user_id FK
        char_64 source_file_hash "SHA-256 deduplication key"
        text external_garmin_id "Optional Garmin activity ID"
        text sport_category "running | strength | olympic_lifting | cycling | cardio | hybrid | other"
        text garmin_sport_raw
        text garmin_sub_sport_raw
        timestamptz started_at "Canonical UTC start"
        timestamptz ended_at "Canonical UTC end"
        date local_date "Athlete local calendar date"
        text timezone_iana
        integer elapsed_duration_sec
        integer moving_duration_sec
        numeric distance_m
        numeric elevation_gain_m
        smallint avg_hr_bpm
        smallint max_hr_bpm
        numeric avg_speed_mps
        smallint avg_cadence_spm
        smallint avg_power_watts
        smallint normalized_power_watts
        numeric training_effect_aerobic
        numeric training_effect_anaerobic
        numeric trimp_banister
        numeric total_volume_load_kg "Sum(reps * weight_kg) for lifting"
        smallint total_sets
        smallint total_reps
        numeric session_rpe "1.0 - 10.0"
        jsonb hr_zone_seconds "Seconds in Z1..Z5"
        text route_polyline "Encoded Google Polyline (nullable)"
    }

    WORKOUT_LAPS {
        uuid id PK
        uuid workout_id FK
        uuid user_id FK
        smallint lap_index
        timestamptz started_at
        integer duration_sec
        numeric distance_m
        numeric avg_speed_mps
        smallint avg_hr_bpm
        smallint max_hr_bpm
        smallint avg_power_watts
        smallint avg_cadence_spm
        text intensity_type "warmup | active | rest | cooldown"
    }

    STRENGTH_SETS {
        uuid id PK
        uuid workout_id FK
        uuid user_id FK
        smallint set_order "1-based sequential order"
        text set_type "warmup | working | dropset | failure | rest"
        text exercise_slug "Canonical normalized slug e.g. barbell_back_squat"
        text garmin_category_raw "e.g. SQUAT, OLYMPIC_LIFT, BENCH_PRESS"
        text garmin_exercise_name_raw
        smallint repetitions
        numeric weight_kg "External load in kg (0 for bodyweight)"
        boolean is_bodyweight_plus_load
        integer active_duration_sec
        integer rest_duration_sec
        numeric rpe "Optional 1.0 - 10.0"
        boolean is_to_failure
        smallint avg_hr_bpm
        smallint peak_hr_bpm
        numeric estimated_1rm_kg "Computed Epley/Brzycki e1RM"
        numeric set_volume_load_kg "Generated: repetitions * weight_kg"
    }

    SLEEP_RECORDS {
        uuid id PK
        uuid user_id FK
        date calendar_date "Wake-up local date (Unique per user)"
        timestamptz sleep_start_at
        timestamptz sleep_end_at
        text timezone_iana
        integer total_sleep_sec "deep + light + rem"
        integer deep_sleep_sec
        integer light_sleep_sec
        integer rem_sleep_sec
        integer awake_sec
        smallint sleep_score "0 - 100 Garmin Sleep Score"
        text sleep_quality_qualifier "EXCELLENT | GOOD | FAIR | POOR"
        numeric avg_overnight_hr_bpm
        numeric lowest_overnight_hr_bpm
        numeric avg_overnight_hrv_ms "rMSSD in ms"
        numeric avg_respiration_brpm
        smallint restless_moments_count
        jsonb hypnogram_stages "Compact array of {start_offset_sec, stage}"
        char_64 source_payload_hash
    }

    DAILY_BIOMETRICS {
        uuid id PK
        uuid user_id FK
        date calendar_date "Local calendar date (Unique per user)"
        smallint resting_hr_bpm
        smallint min_hr_bpm
        smallint max_hr_bpm
        numeric hrv_overnight_avg_ms
        numeric hrv_5min_high_ms
        numeric hrv_7d_baseline_ms
        numeric hrv_baseline_low_ms
        numeric hrv_baseline_high_ms
        text hrv_status "BALANCED | UNBALANCED | LOW | POOR"
        smallint stress_avg "0 - 100"
        integer stress_rest_sec
        integer stress_low_sec
        integer stress_medium_sec
        integer stress_high_sec
        smallint body_battery_charged
        smallint body_battery_drained
        smallint body_battery_high
        smallint body_battery_low
        smallint body_battery_wake
        integer steps_count
        integer active_kilocalories
        numeric body_mass_kg
        numeric body_fat_pct
        numeric vo2max_running
    }
```

### 3.2 Production PostgreSQL DDL & RLS Specification

```sql
-- Enable cryptographic UUID generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. TENANT PROFILES & INVITATIONS
CREATE TABLE public.tenant_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
    default_timezone TEXT NOT NULL DEFAULT 'UTC',
    unit_preference TEXT NOT NULL DEFAULT 'metric' CHECK (unit_preference IN ('metric', 'imperial')),
    sex_biological TEXT CHECK (sex_biological IN ('male', 'female', 'unspecified')),
    resting_hr_fallback_bpm SMALLINT CHECK (resting_hr_fallback_bpm BETWEEN 25 AND 130),
    max_hr_bpm SMALLINT NOT NULL DEFAULT 190 CHECK (max_hr_bpm BETWEEN 100 AND 240),
    lactate_threshold_hr_bpm SMALLINT CHECK (lactate_threshold_hr_bpm BETWEEN 80 AND 230),
    ftp_watts SMALLINT CHECK (ftp_watts BETWEEN 30 AND 700),
    body_mass_kg NUMERIC(5,2) CHECK (body_mass_kg BETWEEN 20.0 AND 300.0),
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'instance_admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.invitation_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash CHAR(64) NOT NULL UNIQUE, -- SHA-256 of one-time invite secret
    invited_email TEXT,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    redeemed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    redeemed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. WORKOUTS (Running, Olympic Lifting, Strength, Hybrid, Cardio)
CREATE TABLE public.workouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_file_hash CHAR(64) NOT NULL,
    source_format TEXT NOT NULL CHECK (source_format IN ('fit', 'tcx', 'gpx', 'garmin_json', 'manual')),
    parser_version TEXT NOT NULL DEFAULT '1.0.0',
    external_garmin_id TEXT,
    title TEXT,
    notes TEXT,
    sport_category TEXT NOT NULL CHECK (
        sport_category IN ('running', 'strength', 'olympic_lifting', 'cycling', 'swimming', 'rowing', 'cardio', 'hybrid', 'mobility', 'other')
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
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 25 AND 245),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 25 AND 255),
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
    CONSTRAINT uq_workouts_user_file_hash UNIQUE (user_id, source_file_hash),
    CONSTRAINT uq_workouts_user_start_sport UNIQUE (user_id, started_at, sport_category)
);

CREATE INDEX idx_workouts_user_started ON public.workouts (user_id, started_at DESC);
CREATE INDEX idx_workouts_user_local_date ON public.workouts (user_id, local_date DESC);
CREATE INDEX idx_workouts_user_sport_date ON public.workouts (user_id, sport_category, local_date DESC);

-- 3. WORKOUT LAPS / SPLITS
CREATE TABLE public.workout_laps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id UUID NOT NULL REFERENCES public.workouts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    lap_index SMALLINT NOT NULL CHECK (lap_index >= 0),
    started_at TIMESTAMPTZ NOT NULL,
    duration_sec NUMERIC(8,2) NOT NULL CHECK (duration_sec >= 0),
    distance_m NUMERIC(9,2) NOT NULL DEFAULT 0 CHECK (distance_m >= 0),
    avg_speed_mps NUMERIC(6,3) CHECK (avg_speed_mps >= 0),
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 25 AND 245),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 25 AND 255),
    avg_cadence_spm SMALLINT CHECK (avg_cadence_spm >= 0),
    avg_power_watts SMALLINT CHECK (avg_power_watts >= 0),
    elevation_gain_m NUMERIC(6,2),
    intensity_type TEXT NOT NULL DEFAULT 'active' CHECK (intensity_type IN ('warmup', 'active', 'rest', 'recovery', 'cooldown', 'other')),
    UNIQUE (workout_id, lap_index)
);

CREATE INDEX idx_workout_laps_workout ON public.workout_laps (workout_id, lap_index);
CREATE INDEX idx_workout_laps_user ON public.workout_laps (user_id);

-- 4. COMPACT WORKOUT TIME-SERIES STREAMS (Downsampled 1-5s arrays for zero-bloat storage)
CREATE TABLE public.workout_streams (
    workout_id UUID PRIMARY KEY REFERENCES public.workouts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    sample_count INTEGER NOT NULL CHECK (sample_count >= 0),
    offset_sec INTEGER[] NOT NULL,
    hr_bpm SMALLINT[],
    speed_mps REAL[],
    cadence_spm SMALLINT[],
    power_watts SMALLINT[],
    altitude_m REAL[]
);

-- 5. STRENGTH & OLYMPIC WEIGHTLIFTING SETS
CREATE TABLE public.strength_sets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_id UUID NOT NULL REFERENCES public.workouts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    set_order SMALLINT NOT NULL CHECK (set_order >= 1),
    set_type TEXT NOT NULL DEFAULT 'working' CHECK (set_type IN ('warmup', 'working', 'dropset', 'amrap', 'failure', 'rest')),
    exercise_slug TEXT NOT NULL, -- Normalized e.g. 'clean_and_jerk', 'snatch', 'barbell_back_squat'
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
    avg_hr_bpm SMALLINT CHECK (avg_hr_bpm BETWEEN 25 AND 245),
    peak_hr_bpm SMALLINT CHECK (peak_hr_bpm BETWEEN 25 AND 255),
    estimated_1rm_kg NUMERIC(6,2) CHECK (estimated_1rm_kg >= 0),
    set_volume_load_kg NUMERIC(9,2) GENERATED ALWAYS AS (
        CASE WHEN set_type IN ('working', 'dropset', 'amrap', 'failure')
             THEN ROUND(repetitions * weight_kg, 2)
             ELSE 0
        END
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workout_id, set_order)
);

CREATE INDEX idx_strength_sets_user_exercise ON public.strength_sets (user_id, exercise_slug, created_at DESC);
CREATE INDEX idx_strength_sets_workout ON public.strength_sets (workout_id, set_order);

-- 6. SLEEP RECORDS (Attributed to Wake-Up Local Calendar Date, matching Garmin convention)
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
    avg_overnight_hr_bpm NUMERIC(5,2) CHECK (avg_overnight_hr_bpm BETWEEN 20 AND 200),
    lowest_overnight_hr_bpm SMALLINT CHECK (lowest_overnight_hr_bpm BETWEEN 20 AND 200),
    avg_overnight_hrv_ms NUMERIC(6,2) CHECK (avg_overnight_hrv_ms BETWEEN 1 AND 350),
    avg_respiration_brpm NUMERIC(4,1) CHECK (avg_respiration_brpm BETWEEN 4.0 AND 50.0),
    avg_spo2_pct NUMERIC(4,1) CHECK (avg_spo2_pct BETWEEN 50.0 AND 100.0),
    restless_moments_count SMALLINT CHECK (restless_moments_count >= 0),
    hypnogram_stages JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_payload_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, calendar_date)
);

CREATE INDEX idx_sleep_records_user_date ON public.sleep_records (user_id, calendar_date DESC);

-- 7. DAILY BIOMETRICS (Non-Workout Systemic Recovery & Health Summary)
CREATE TABLE public.daily_biometrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    calendar_date DATE NOT NULL,
    resting_hr_bpm SMALLINT CHECK (resting_hr_bpm BETWEEN 20 AND 180),
    seven_day_avg_rhr_bpm NUMERIC(5,2) CHECK (seven_day_avg_rhr_bpm BETWEEN 20 AND 180),
    min_hr_bpm SMALLINT CHECK (min_hr_bpm BETWEEN 20 AND 220),
    max_hr_bpm SMALLINT CHECK (max_hr_bpm BETWEEN 25 AND 255),
    hrv_overnight_avg_ms NUMERIC(6,2) CHECK (hrv_overnight_avg_ms BETWEEN 1 AND 350),
    hrv_5min_high_ms NUMERIC(6,2) CHECK (hrv_5min_high_ms BETWEEN 1 AND 400),
    hrv_7d_baseline_ms NUMERIC(6,2) CHECK (hrv_7d_baseline_ms BETWEEN 1 AND 350),
    hrv_baseline_low_ms NUMERIC(6,2),
    hrv_baseline_high_ms NUMERIC(6,2),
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
    body_mass_kg NUMERIC(5,2) CHECK (body_mass_kg BETWEEN 20.0 AND 300.0),
    body_fat_pct NUMERIC(4,1) CHECK (body_fat_pct BETWEEN 1.0 AND 75.0),
    vo2max_running NUMERIC(4,1) CHECK (vo2max_running BETWEEN 10.0 AND 99.0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, calendar_date)
);

CREATE INDEX idx_daily_biometrics_user_date ON public.daily_biometrics (user_id, calendar_date DESC);

-- 8. STRICT ROW-LEVEL SECURITY (RLS) ENFORCEMENT TEMPLATE
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'tenant_profiles', 'workouts', 'workout_laps', 'workout_streams',
        'strength_sets', 'sleep_records', 'daily_biometrics'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);
        EXECUTE format(
            'CREATE POLICY %I_tenant_isolation ON public.%I
             FOR ALL TO authenticated
             USING ((SELECT auth.uid()) = user_id)
             WITH CHECK ((SELECT auth.uid()) = user_id);',
            tbl, tbl
        );
    END LOOP;
END $$;
```

> **Performance Note on RLS:** Wrapping `auth.uid()` in a scalar subquery `(SELECT auth.uid()) = user_id` instructs PostgreSQL's planner to evaluate `auth.uid()` **once per statement** (`InitPlan`) rather than once per scanned row, yielding up to 10x faster query scans on large multi-year biometric histories.

---

## 4. Data Ingestion & Normalization Pipeline

### 4.1 Multi-Format Decoding Strategy
 Garmin exports arrive via three primary user workflows:
1. **Individual Activity Exports (`.fit`, `.tcx`, `.gpx`):** Downloaded from Garmin Connect Web, exported directly over USB MTP from a Garmin watch (`GARMIN/Activity/*.fit`), or shared from mobile Garmin Connect.
2. **Garmin Daily Monitoring Binary Files (`GARMIN/Monitor/*.fit`, `GARMIN/Sleep/*.fit`):** Direct USB device exports containing `monitoring` (RHR, steps, stress), `sleep_level`, and `hrv` messages.
3. **Garmin Account Bulk Archives (`.zip` / JSON / CSV):** GDPR/DI-Connect full exports (`DI_CONNECT/DI-Connect-Wellness/*_sleepData.json`, `UDSFile_*.json` for RHR/Stress/Body Battery, `*_hrvStatus.json`) or Garmin Connect CSV summaries.

```mermaid
sequenceDiagram
    participant U as Athlete Browser (PWA)
    participant API as Ingestion Controller
    participant V as Security & Format Gate
    participant P as Stateless Parser (@garmin/fitsdk / JSON / XML)
    participant TZ as Timezone & Dedupe Normalizer
    participant DB as PostgreSQL (RLS Context)

    U->>U: Compute client SHA-256 & batch check existing hashes
    U->>API: POST /api/v1/ingest (multipart stream <= 25MB/file)
    API->>V: Verify JWT session + check magic bytes + ZIP bomb limits
    alt Invalid Magic Bytes / CRC16 / Oversized Archive
        V-->>U: 422 Unprocessable Entity (Structured File Error)
    else Valid Stream
        V->>P: Dispatch to FIT / TCX / GPX / Garmin-JSON decoder
        P->>P: Decode messages, map Garmin enums, extract sets/laps/sleep
        P->>TZ: Normalize FIT Epoch (+631065600s) -> UTC + resolve local_date
        TZ->>TZ: Validate canonical DTO via strict Zod schema
        TZ->>DB: Single-transaction UPSERT (ON CONFLICT DO NOTHING / MERGE)
        DB-->>API: Ingestion summary (inserted, skipped_duplicate, warnings)
        API-->>U: 200 OK + Per-file ingestion report
    end
```

### 4.2 Binary Hardening & Corrupted File Resilience
1. **ZIP Archive Sandbox (`fflate` streaming):**
   - Reject archives with `> 500` entries, compression ratios `> 100:1`, or cumulative uncompressed byte size `> 150 MB`.
   - Strip directory paths and process entries strictly in-memory (`Uint8Array`), ignoring macOS metadata files (`__MACOSX/*`, `.DS_Store`).
2. **FIT Protocol Integrity & Partial-Recovery Mode:**
   - **Garmin Epoch Offset:** FIT timestamps count seconds since `1989-12-31T00:00:00Z`. Convert deterministically via `unix_ms = (fit_timestamp + 631065600) * 1000`.
   - **Semicircle-to-Degree GPS Conversion:** Convert Garmin 32-bit signed semicircle coordinates via $\text{degrees} = \text{semicircles} \times \frac{180}{2^{31}}$, then encode into a compact Google Encoded Polyline (reducing storage by ~92% vs. raw JSON coordinate arrays).
   - **Corrupt Tail Recovery:** Watch battery deaths mid-run often leave `.fit` files with an incomplete final record and mismatched trailing 2-byte CRC. The parser first runs `Stream.fromByteArray()` with strict CRC verification (`checkIntegrity()`); if only the trailing record is truncated while header CRC is valid, it falls back to bounded frame-by-frame decoding, salvages completed `record`/`lap`/`set` messages, flags `warnings: ['TRUNCATED_FIT_RECOVERED']` in the ingestion summary, and synthesizes `session` totals from valid records. Completely malformed headers are rejected cleanly without aborting sibling files in a multi-file batch upload.
3. **Weightlifting `set` Message Normalization:**
   - Garmin strength workouts emit `set` messages (`mesgNum = 225`) containing `set_type` (`0 = rest`, `1 = active`), `repetitions`, `weight` (in kg), `weight_display_unit`, `category` (array of exercise category IDs, e.g., `28 = SQUAT`, `19 = OLYMPIC_LIFT`, `0 = BENCH_PRESS`), and `category_subtype`.
   - Adjacent `active` + `rest` FIT messages are paired so each `strength_sets` row captures both `active_duration_sec` and subsequent `rest_duration_sec`, mapped via a curated dictionary of Garmin `(category, subtype) -> canonical exercise_slug` (with user post-upload inline editing support for misclassified watch auto-detections).

### 4.3 Deduplication Strategy (3-Tier Idempotency)
Athletes frequently re-upload overlapping date ranges or upload both a `.fit` file and a bulk `.zip` export:
1. **Tier 1 — Exact Binary Pre-Flight (`source_file_hash`):** Before uploading a 50-file folder on mobile, the client hashes files in WebCrypto (`crypto.subtle.digest('SHA-256')`) and queries `POST /api/v1/ingest/preflight`. Already-ingested hashes are skipped before transmitting bytes over cellular networks.
2. **Tier 2 — Semantic Workout Fingerprint:** Enforced by `UNIQUE (user_id, started_at, sport_category)`. If an identical workout is uploaded first as `.gpx` and later as richer `.fit`, a priority resolver upgrades the record only when `source_priority('fit') > source_priority('gpx')`, preserving any user-entered `notes`, `session_rpe`, or manual exercise overrides.
3. **Tier 3 — Daily Biometric Partial-Merge (`ON CONFLICT (user_id, calendar_date) DO UPDATE`):** Because sleep JSON, HRV JSON, and UDS daily summaries often arrive in separate files for the same calendar day, `daily_biometrics` upserts use `COALESCE(EXCLUDED.col, daily_biometrics.col)` so uploading a sleep export enriches that day's row without nullifying existing stress or Body Battery columns.

### 4.4 Timezone & Overnight Attribution Rules
Timezones are a classic failure mode when athletes travel across time zones or cross DST boundaries:
1. **Storage Canonicalization:** Every instant (`started_at`, `ended_at`, `sleep_start_at`, `sleep_end_at`) is persisted as UTC `TIMESTAMPTZ`.
2. **Timezone Resolution Order for Workouts:**
   - **Priority 1:** FIT `device_settings.time_offset` / `activity.local_timestamp` delta (`local_timestamp - utc_timestamp`) emitted by the watch at recording time.
   - **Priority 2:** Offline coarse timezone lookup from starting GPS `(lat, lng)` bounding polygons (using lightweight open-source `@photostructure/tz-lookup`, <80 KB bundle, zero external API calls).
   - **Priority 3:** User's `tenant_profiles.default_timezone` IANA setting.
3. **Calendar Date Attribution (`local_date` / `calendar_date`):**
   - **Workouts:** `local_date` is the calendar date of `started_at` in the resolved `timezone_iana`.
   - **Overnight Sleep & HRV:** Following Garmin physiological convention, an overnight sleep session starting at `2026-11-28 23:15` local time and ending at `2026-11-29 07:05` local time is attributed to **`calendar_date = 2026-11-29`** (the wake-up day whose training readiness it governs). Daytime naps (`< 3 hours` starting between `10:00` and `18:00` local) increment `nap_total_sec` on that same date rather than overwriting the primary overnight record.

---

## 5. Phase 2 Physiological & Cross-Domain Analytics Specification

To keep Phase 2 100% deterministic, auditable, and zero-cost, all hybrid modeling formulas are explicitly specified:

1. **Endurance Internal Load — Banister Sex-Specific TRIMP:**
   $$\text{TRIMP} = D_{\text{min}} \cdot \Delta \text{HR}_{\text{ratio}} \cdot a \cdot e^{b \cdot \Delta \text{HR}_{\text{ratio}}}, \quad \Delta \text{HR}_{\text{ratio}} = \frac{\text{HR}_{\text{avg}} - \text{HR}_{\text{rest}}}{\text{HR}_{\text{max}} - \text{HR}_{\text{rest}}}$$
   where $(a, b) = (0.64, 1.92)$ for males and $(0.86, 1.67)$ for females (computed second-by-second across stream samples when HR stream is present to capture high-intensity interval spikes accurately, falling back to lap/session averages).
2. **Strength & Olympic Lifting Mechanical + Systemic Load:**
   - **Session Volume Load ($\text{kg}$):** $\text{VL} = \sum_{i \in \text{working}} (\text{reps}_i \times \text{weight\_kg}_i)$
   - **Estimated 1RM (Epley / Brzycki hybrid):** $e1\text{RM} = w \cdot \left(1 + \frac{r}{30}\right)$ for $1 < r \le 10$ (flagged low-confidence for $r > 10$).
   - **Normalized Hybrid Strain Score (`0–200`):** Combines cardiovascular TRIMP with neuromuscular load (`session_rpe * moving_duration_min` or `relative_intensity_volume` scaled against the athlete's 42-day rolling strength volume baseline) so heavy 3-rep snatch/squat sessions with low average HR still register appropriate neuromuscular strain alongside 15 km threshold runs.
3. **EWMA Acute:Chronic Workload Ratio (ACWR):**
   - Uses Williams et al. (2017) **Exponentially Weighted Moving Averages** (superior to rolling averages for capturing recent spikes):
     $$\text{EWMA}_{\text{today}} = \text{Load}_{\text{today}} \cdot \lambda + (1 - \lambda) \cdot \text{EWMA}_{\text{yesterday}}, \quad \lambda_a = \frac{2}{7 + 1} = 0.25, \quad \lambda_c = \frac{2}{28 + 1} \approx 0.069$$
   - $\text{ACWR} = \frac{\text{EWMA}_{\text{acute}}}{\text{EWMA}_{\text{chronic}}}$ (computed once chronic history $\ge 21$ days; sweet spot `0.80–1.30`, caution `1.31–1.49`, high overload risk $\ge 1.50$).
4. **Daily Systemic Readiness Score (`0–100`):**
   - Weighted z-score composite of:
     - Overnight HRV deviation vs. athlete's 60-day rolling baseline (`35%`)
     - Garmin Sleep Score / sleep duration vs. target (`30%`)
     - Resting HR inverse deviation vs. 30-day rolling baseline (`20%`)
     - Prior-day Hybrid Strain / ACWR balance (`15%`)

---

## 6. Sequential Milestone Roadmap

### Phase 1: MVP — Foundation, Multi-Tenant Security, Ingestion & Mobile Dashboard

| Milestone | Scope & Technical Deliverables | Acceptance & Verification Criteria |
| :--- | :--- | :--- |
| **M1.1 — Repository & Tooling Bootstrap** | Initialize Next.js (TypeScript strict mode), Tailwind CSS, Vitest, Playwright, Biome/ESLint, Docker Compose (local Postgres/Supabase), and CI workflow running lint + typecheck + tests. | `npm run typecheck`, `npm run lint`, and `npm test` pass in <30s; standalone Docker image builds cleanly. |
| **M1.2 — Multi-Tenant Auth & RLS Schema** | Write immutable SQL migration `0001_initial_domain_schema.sql` (`tenant_profiles`, `invitation_tokens`, `workouts`, `workout_laps`, `workout_streams`, `strength_sets`, `sleep_records`, `daily_biometrics`). Implement invite-gated signup/login flows. | Automated RLS integration suite proves zero cross-tenant read/write leakage across all 7 domain tables. |
| **M1.3 — Workout Binary Parser Engine** | Build stateless `packages/parsers` decoding `.fit` (`@garmin/fitsdk`), `.tcx`, `.gpx`, and `.zip` archives. Extract endurance splits, HR zones, GPS polylines, and Garmin `set` weightlifting exercises (`exercise_slug`, reps, load, rest). | $\ge 90\%$ unit test coverage across running, Olympic lifting, strength, indoor cardio, corrupt-tail `.fit`, and zip-bomb fixtures. |
| **M1.4 — Biometric & Sleep Ingestion Pipeline** | Implement decoders for Garmin `.fit` monitoring/sleep files and Garmin Connect JSON/CSV exports (`sleepData`, `hrvStatus`, `UDSFile` RHR/Stress/Body Battery). Add SHA-256 preflight dedupe and partial-merge upserts. | Re-uploading identical archives produces `0` duplicate rows; overnight sleep attributes accurately across UTC/DST test cases. |
| **M1.5 — Mobile-First PWA Dashboard (MVP)** | Build smartphone-first bottom-tab PWA: **Today Overview** (Sleep stages bar, RHR, HRV, Body Battery, last workout), **Workouts Feed & Detail** (pace/HR splits, polyline map, editable strength set table), **Biometrics Trends** (7d/30d sleep, RHR, HRV charts), and **Drag/Tap Mobile Upload Drawer**. | Lighthouse Mobile Performance $\ge 90$, PWA installable on iOS Safari & Android Chrome, zero horizontal overflow at `360px` width. |

### Phase 2: Hybrid Load Modeling, Recovery Correlation & Forecasting

| Milestone | Scope & Technical Deliverables | Acceptance & Verification Criteria |
| :--- | :--- | :--- |
| **M2.1 — Hybrid Load & Strength Analytics** | Implement Banister TRIMP, e1RM progression curves per lift (`snatch`, `clean_and_jerk`, `squat`, `deadlift`, `press`), weekly Volume Load ($\text{sets} \times \text{reps} \times \text{load}$), and Normalized Hybrid Strain. | Deterministic unit tests match reference sport-science fixture calculations to $10^{-2}$ precision. |
| **M2.2 — EWMA ACWR & Overload Alerting** | Build daily materialized/cached rollup computing 7d:28d EWMA ACWR (endurance-only, strength-only, and combined hybrid strain) plus monotony/strain indices and overload risk banners (`ACWR >= 1.5` or concurrent HRV suppression). | Cold-start guard suppresses false ACWR spikes during first 21 days of tenant history; dashboard renders acute vs. chronic load bands smoothly on mobile. |
| **M2.3 — Recovery vs. Strain Correlation Engine** | Implement intra-individual lag correlation views: Overnight HRV / Sleep Score vs. next-day Aerobic Efficiency Factor ($\text{EF} = \frac{\text{Normalized Speed}}{\text{Avg HR}}$) and weightlifting e1RM / RPE drift. | Scatter/quadrant charts clearly distinguish "High Readiness / Peak Output" vs. "Sympathetic/Parasympathetic Overreaching" states with minimum sample-size guards ($n \ge 14$). |
| **M2.4 — Trajectory Forecasting & Open-Source Release** | Add 4–8 week e1RM & threshold-pace linear/exponential trend projections with confidence intervals, complete self-hosting `docker-compose.prod.yml` + backup scripts, full user/admin docs, and v1.0.0 release. | End-to-end Playwright suite green; full cold self-hosted deployment from `git clone` to first `.fit` upload verified in under 5 minutes. |
