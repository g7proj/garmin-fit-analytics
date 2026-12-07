# garmin-fit-analytics

Production-grade, open-source, self-hosted multi-sport and biometric analytics platform for Garmin athletes balancing **endurance running**, **Olympic weightlifting**, **resistance training**, and **systemic recovery monitoring** (sleep stages, resting heart rate, overnight HRV, stress, and Body Battery).

## Core Capabilities

- **Multi-Format Garmin Ingestion & Cloud Sync:** Native decoding of Garmin `.fit`, `.tcx`, `.gpx`, `.zip` archives, and Garmin Connect wellness JSON/CSV exports (including daily body weight and body composition weigh-ins) with SHA-256 deduplication, weather enrichment, an optional in-app Garmin Connect sync button (`workflow_dispatch`), and a token-authenticated Android Health Connect webhook (`/api/v1/ingest/health-connect`).
- **Hybrid Training Analytics & Personal Records Board:** Unified tracking of running splits/pace/power/TRIMP, heat- & humidity-normalized EF (`Heat-Adj Pace & EF`), unified **Splits & Intervals** view (Garmin/Kiprun structured program steps keeping intervals longer than 1 km merged intact across Auto-Laps, prescribed pace `min/km` and HR targets, duration per phase, workout name recovery, `HRR 60s`, 1Hz-derived 1 km splits with GAP, step-merged Garmin laps, and click-to-highlight telemetry sync), interactive intra-run `workout_streams` timelines, and dedicated Running & Lifting Personal Records Boards (`1K`/`5K`/`10K`/`HM`, Best EF, Longest Run, `e1RM`/`Max`/`3RM`/`5RM`/`DOTS`/`×LBM`, 30-day PR badges, and chronological progression curves) alongside weightlifting sets, reps, load, e1RM, and session Volume Load ($\text{sets} \times \text{reps} \times \text{load}$).
- **Sleep Architecture & Exploratory Respiratory Screening:** Daily tracking plus synchronized intra-night sleep streams (`SpO₂`, HR, respiration, actigraphy movement, HRV) overlaid onto the sleep hypnogram with toggleable layers, multi-night `eODI₃` trends, and multi-signal respiratory event screening (`eODI₃`/`eODI₄`, `T90`, `CVHR` — exploratory screening only, not a clinical diagnosis).
- **Systemic Recovery, Weekly Review, Race Goals & Body Composition:** Rolling baselines for Sleep Score, Resting HR, overnight HRV (rMSSD), Stress, Body Battery, VO2Max, and LTHR; Mon–Sun Weekly Review summaries with week-over-week deltas and active race/test goal coordination (e.g., Kiprun Pacer countdown, cycle phase, Riegel pace projection, and taper guardrails); plus a dedicated Wellness Body Composition view (weight EWMA 7d/14d, BIA-denoised lean vs. fat recomposition, estimated TDEE/energy balance, dynamic running `W/kg`, weight-to-EF/VO2Max correlations, and lifting relative strength/DOTS) with a consistent compact master-detail selector rail across Running, Sleep, and Daily Biometrics.
- **Privacy-First Multi-Tenancy & Account Controls:** Invite-gated authentication (`instance_admin` invitation token minting/revocation via `invitation_tokens`), strict PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) isolating every tenant's health and GPS history, zero external telemetry, full portable JSON data export (`/api/v1/account/export`), and atomic self-service Right to Erasure via `public.delete_own_account()` RPC (`/api/v1/account/delete`).
- **Mobile-First Zero-Cost Stack:** Installable PWA built with Next.js, TypeScript, Tailwind CSS, `@garmin/fitsdk`, and PostgreSQL/Supabase—engineered to run at **$0/month** on self-hosted Docker or standard cloud free tiers.

## Project Structure

```text
src/
  app/                 # Layer 4: Mobile-first PWA views, auth UI, and API routes
  components/
    dashboard/         # Modular tab views (Today, Running, Sleep, Wellness, Lifting) & SVG telemetry charts
    ui/                # Shared i18n dictionary, metric tooltips, theme controls, and unit formatters
  domain/
    auth/              # Invitation policy gate, Zod auth schemas, service_role guard
    ingestion/         # Layer 1: Stateless binary (.fit) & structured decoders
    analytics/         # Layer 2: Deterministic physiological & workload engines
    types/             # Shared strict Zod schemas & domain DTOs
  server/
    config/            # Validated runtime environment config
    db/                # Canonical PostgreSQL TypeScript types
    supabase/          # Request-scoped RLS Supabase clients (HttpOnly/SameSite cookies)
supabase/
  migrations/          # Immutable forward-only SQL schema & RLS policies
tests/
  unit/                # Vitest unit & edge-case fixture suites (>= 90% domain coverage)
  integration/         # Real PostgreSQL (PGlite) cross-tenant RLS isolation suite
  e2e/                 # Playwright mobile (360px) & desktop browser tests
```

## Quick Start (Local Development)

1. **Install dependencies** (Node.js `>= 20`):
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
3. **Run development server**:
   ```bash
   npm run dev
   ```
4. **Run verification gates** (TypeScript strict check, ESLint, Vitest coverage):
   ```bash
   npm run typecheck
   npm run lint
   npm run test:coverage
   npm run build
   ```

## API Endpoints (v1)

- `GET /api/health` — Liveness check (`200 OK`).
- `POST /api/v1/auth/login` · `POST /api/v1/auth/signup` · `POST /api/v1/auth/logout` — Session & invite-gated tenant registration.
- `GET / PUT /api/v1/profile` — Athlete physiological profile (HR zones, FTP, body mass, units, IANA timezone).
- `GET / POST /api/v1/goals` · `PATCH / DELETE /api/v1/goals/[goalId]` — Create, update, complete, and remove active race/test goals (`Kiprun Pacer`, `Garmin`, or custom) under RLS.
- `GET /api/v1/dashboard` — Authenticated tenant dashboard telemetry feed (workouts, laps, strength sets, sleep, daily biometrics).
- `GET /api/v1/sleep/[date]/streams` — Authenticated tenant intra-night sleep stream series (`hr_bpm`, `spo2_pct`, `resp_brpm`, `movement_level`, `hrv_ms`, `stress_level`, `breathing_disruption_events`).
- `GET /api/v1/workouts/[workoutId]/streams` — Authenticated tenant intra-run GPS/telemetry series (`offset_sec`, `hr_bpm`, `speed_mps`, `cadence_spm`, `power_watts`, `altitude_m`) under RLS.
- `PATCH /api/v1/workouts/[workoutId]` — Update workout title, RPE, notes, and weather metadata under RLS.
- `PATCH /api/v1/workouts/[workoutId]/sets` — Inline strength-set correction with automatic e1RM & Volume Load recalculation under RLS.
- `GET /api/v1/sync/status` · `POST /api/v1/sync/trigger` — Query status and dispatch the incremental Garmin Connect GitHub Actions sync workflow (requires optional `GITHUB_SYNC_TOKEN` & `GITHUB_SYNC_REPO`).
- `POST /api/v1/ingest/preflight` — Client-side SHA-256 batch deduplication check (`1..500` workout & sleep hashes).
- `POST /api/v1/ingest/workout` — Multipart `.fit`, `.tcx`, `.gpx`, and `.zip` workout ingestion with RLS persistence.
- `POST /api/v1/ingest/biometrics` — Multipart `.fit` monitoring/sleep, Garmin Connect `.json`/`.csv`, and `.zip` wellness ingestion with non-destructive `COALESCE` upserts.
- `POST /api/v1/ingest/health-connect` — Android Health Connect webhook ingestion (body mass, body fat %, lean mass, bone mass, and BMR) authenticated via revocable `Bearer` token (`SECURITY DEFINER` scoped RPC) or active RLS session.
- `GET / POST / DELETE /api/v1/ingest/health-connect/token` — Manage the caller's personal revocable Health Connect webhook token under RLS.
- `POST /api/v1/ingest/preview` — Stateless in-memory Garmin export inspector for local preview mode.

## Self-Hosted Docker Deployment

**Development:**
```bash
cp .env.example .env
docker compose up --build -d
```

**Production (Hardened `read_only` web container + Automated Backups):**
```bash
cp .env.example .env
docker compose -f docker-compose.prod.yml up --build -d
./scripts/backup-postgres.sh
```

## Repository Documentation

- [AI Agent Engineering Contract (`agents.md`)](./agents.md) — Architectural boundaries, security mandates, coding standards, and verification gates.
- [Architecture & Technical Specification (`ARCHITECTURE.md`)](./ARCHITECTURE.md) — Stack evaluation, PostgreSQL DDL & RLS schema, ingestion pipeline design, physiological formulas, and milestone roadmap.

## License

Released under the [MIT License](./LICENSE).
