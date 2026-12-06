# Milestone M3: Cloud Deployment & Automated Garmin Connect Sync (Option A)

**Status:** Completed  
**Target Architecture:** Zero-Cost Cloud Stack (`Vercel Hobby` + `Supabase Free Tier` + `GitHub Actions Cron`)  
**Goal:** Enable mobile access to persisted workout and biometric analytics from anywhere while automatically syncing new Garmin Connect workouts (`.fit`) and daily wellness data (`UDS`, `sleep`, `hrv`) without requiring a local PC to stay powered on.

---

## 1. Prerequisites & Readiness Assessment

### Already Mature
- **Ingestion & Security Engine:** `.fit`, `.tcx`, `.gpx`, `.zip` (up to 15,000 entries, skipping non-workout metadata), `UDSFile`, `sleepData`, `hrvStatus`, CRC-16 checks, Zip-bomb/Zip-slip guards, Zod validation, and SHA-256 deduplication (`/api/v1/ingest/preflight`).
- **Phase 2 Analytics:** ACWR (EWMA 7d/28d), Banister TRIMP, Hybrid Readiness, Recovery vs. Output correlations (HRV, Sleep Score, Resting HR, Body Battery at wake), and 4–8 week OLS trajectory forecasts.
- **Database & Multi-Tenant Isolation:** Forward SQL schema (`supabase/migrations/20261129000100_initial_domain_schema.sql`) with `FORCE ROW LEVEL SECURITY`, invite-only registration policy, and PGlite cross-tenant RLS isolation tests.
- **v1 API Surface:** `/api/v1/auth/{login,signup,logout}`, `/api/v1/ingest/{preflight,workout,biometrics}`, `/api/v1/dashboard`, `/api/v1/analytics/hybrid`.

### Gaps Addressed by This Milestone
1. **Real Cloud Validation:** Verify production `next build`, Supabase Free Tier schema migration, and Vercel serverless deployment end-to-end.
2. **Serverless Payload Limits:** Vercel Hobby enforces a `4.5 MB` request body limit on API routes. Automated sync must upload individual workout/biometric files or small batches rather than monolithic historical `.zip` archives.
3. **Headless Worker Authentication:** Validate programmatic authentication (`HttpOnly` cookie session or scoped JWT) from a non-interactive CLI/CI worker while keeping `FORCE ROW LEVEL SECURITY` intact and avoiding `service_role` in web handlers.
4. **Mobile PWA & Large-Dataset Ergonomics:** Verify mobile viewport (`360px`) performance and dashboard query latency against real persisted Supabase rows (`100+` workouts).

---

## 2. Phase M3.1 — Cloud Deploy & Real Persistence ($0/month)

**Objective:** Deploy the web platform to Vercel Hobby + Supabase Free Tier and verify real database persistence from a mobile device before introducing automated sync.

### Tasks
1. **Production Build & Serverless Audit**
   - Run `npm run build` locally and resolve any production bundling or SSR/CSR issues.
   - Verify `.env.example` documents all required production environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `REGISTRATION_MODE=invite_only`, etc.).
   - Confirm `/api/v1/ingest/workout` and `/api/v1/ingest/biometrics` gracefully handle single-file / small-batch uploads within Vercel's `4.5 MB` body limit.
2. **Supabase Free Tier Provisioning**
   - Create Supabase project (Free Tier) and apply `supabase/migrations/20261129000100_initial_domain_schema.sql`.
   - Configure authentication settings and provision the initial user account under `invite_only` policy.
3. **Vercel Hobby Deployment**
   - Connect the GitHub repository to Vercel Hobby and configure environment variables.
   - Verify `/api/health`, login/logout flow, manual file upload, and persistent reload on mobile (`360px` viewport + PWA home-screen install).

### Exit Criteria (M3.1)
- [x] `npm run build` passes with zero errors.
- [x] App is reachable over HTTPS on Vercel Hobby and backed by Supabase Free Tier PostgreSQL with RLS active.
- [x] Manual workout + `UDSFile` upload persists across sessions and renders cleanly on mobile.

---

## 3. Phase M3.2 — `garth` Sync CLI & GitHub Actions Cron

**Objective:** Automate daily incremental ingestion from Garmin Connect using `garth` / `python-garminconnect` running on GitHub Actions, pushing deltas to the deployed v1 APIs.

### Tasks
1. **Local & CI Sync Script (`scripts/garmin_sync.py` + `scripts/requirements.txt`)**
   - `--login` mode (run once locally): interactive Garmin Connect login via `garth` (supporting MFA/2FA) exporting OAuth tokens to a local directory outside the repository.
   - `sync` mode (headless):
     - Resumes `garth` session from local token directory or `GARTH_TOKENS_B64` environment variable.
     - Fetches recent activities (e.g., last `7–14` days) and downloads original `.zip`/`.fit` payloads, plus per-activity weather (`get_activity_weather`) and structured Garmin/Kiprun workout splits & targets (`get_activity_typed_splits`, `get_activity_step_details`, `get_workout_by_id`), automatically backfilling weather and `structured_workout` onto previously synced workouts when re-run.
     - Fetches rolling `3–7` day wellness/biometrics JSON (`UDS` daily summary, `sleep`, and `hrv` when available) plus daily body weight and body composition (`get_body_composition` / `get_weigh_ins`) to capture delayed watch sync updates and third-party smart scales bridged into Garmin Connect.
     - Optionally pushes app-only body composition entries (weight, body fat %, lean mass, bone mass, and BMR ingested from Android Health Connect via `POST /api/v1/ingest/health-connect`) back to Garmin Connect when not already present on Garmin for that date (can be disabled with `--no-push-weight-to-garmin`).
     - Authenticates against `APP_BASE_URL` via `POST /api/v1/auth/login` (strictly user-scoped, no `service_role`).
     - Computes SHA-256 hashes and queries `POST /api/v1/ingest/preflight` to skip already-ingested files.
     - Uploads only new workouts to `POST /api/v1/ingest/workout` and updated biometrics to `POST /api/v1/ingest/biometrics` in `< 4 MB` batches.
2. **GitHub Actions Scheduled Workflow (`.github/workflows/garmin-sync.yml`)**
   - Triggers: `schedule` (cron, e.g., twice daily at `07:30` and `20:30` UTC) and `workflow_dispatch` for manual runs.
   - Secrets required in GitHub repository settings:
     - `GARTH_TOKENS_B64`: base64-encoded `garth` OAuth token directory.
     - `APP_BASE_URL`: deployed Vercel application URL.
     - `APP_USER_EMAIL` / `APP_USER_PASSWORD`: dedicated app account credentials.
   - Clear failure diagnostics if Garmin invalidates the `garth` session (prompting a manual `--login` token refresh).

### Security & Operational Notes
- **Never** commit `.garth` tokens, `.env` files, or personal `.fit` exports to the repository.
- Log only opaque correlation IDs, counts, and HTTP statuses in GitHub Actions output (zero biometric values, GPS coordinates, or credentials in CI logs).

### Exit Criteria (M3.2)
- [x] `scripts/garmin_sync.py` completes an incremental sync idempotently against the deployed Vercel app.
- [x] `.github/workflows/garmin-sync.yml` succeeds on manual `workflow_dispatch` and scheduled `cron` runs without duplicating records (plus optional in-app trigger via `/api/v1/sync/trigger`).
- [x] New Garmin runs and daily biometrics appear automatically on the mobile dashboard.
