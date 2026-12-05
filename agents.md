# AI Agent Engineering Contract (`agents.md`)

**Repository:** `garmin-fit-analytics`  
**Mission:** Production-grade, self-hosted, multi-tenant web platform for ingesting, parsing, analyzing, and visualizing Garmin workout exports (`.fit`, `.tcx`, `.gpx`) and systemic daily biometrics (sleep stages, resting heart rate, overnight HRV, stress, Body Battery) across hybrid training modalities (endurance running, Olympic weightlifting, resistance training).

All autonomous coding agents, copilots, and automated workflows operating within this repository **must** strictly adhere to the architectural boundaries, security mandates, coding disciplines, and operational procedures defined in this document.

---

## 1. Core Architectural Tenets

### 1.1 Modular Separation of Concerns
The system is partitioned into four strictly decoupled layers. Cross-layer shortcuts (e.g., UI components querying database tables directly without domain access policies, or parsers importing HTTP request objects) are forbidden:

1. **Ingestion & Parser Engine (`packages/parsers` or `src/domain/ingestion`):**
   - Pure, stateless binary and structured file decoders (`.fit`, `.tcx`, `.gpx`, Garmin Connect JSON/CSV archives, `.zip` bundles).
   - Accepts raw `Uint8Array` / `Buffer` / `bytes` streams and emits canonical, validated domain DTOs.
   - Zero dependency on database clients, HTTP frameworks, or authentication contexts.
2. **Core Biometrics & Analytics Domain (`src/domain/biometrics` & `src/domain/analytics`):**
   - Pure mathematical and physiological calculation engines: heart rate zone distribution, pace/power normalization, Weightlifting Volume Load ($\text{sets} \times \text{reps} \times \text{load}$), TRIMP, Acute:Chronic Workload Ratio (ACWR), and HRV/sleep readiness correlations.
   - Deterministic functions: identical inputs must always yield bit-identical outputs regardless of server timezone or runtime environment.
3. **API & Storage Layer (`src/server` / `supabase/migrations`):**
   - Handles authentication, tenant context resolution, transactional persistence, idempotent deduplication, and Row-Level Security (RLS) enforcement.
   - Exposes typed, schema-validated endpoints/RPCs to the client.
4. **Mobile-First Presentation Layer (`src/app` / `src/components`):**
   - Responsive, PWA-capable web interface optimized first for smartphone viewports (`360px`–`430px` touch targets, bottom navigation, offline-resilient read caching) and scaling cleanly to desktop analytical views.

### 1.2 Schema Immutability & Forward-Only Evolution
- **Never mutate historical migrations:** Once a SQL migration file is committed to `supabase/migrations/` (or `db/migrations/`), it is immutable. Schema modifications require a new, sequentially timestamped forward migration.
- **Raw Source Preservation (Logical or Checksummed):** Parsed relational metrics are derived from source files. Every ingested record must store a deterministic SHA-256 content hash (`source_file_hash`), parser version (`parser_version`), and canonical UTC timestamps so records can be safely deduplicated or re-derived without data loss.
- **Additive API Contracts:** Breaking changes to internal DTOs or public API schemas require explicit versioning or coordinated atomic updates across parser, storage, and UI types in the same commit.

### 1.3 Strict Zero-Cost Operational Profile
- Every architectural choice, library, background job mechanism, and storage pattern must operate within **$0/month** constraints on self-hosted Docker setups or standard free-tier cloud platforms (Supabase Free Tier, Cloudflare Pages/Workers, Vercel Hobby, Fly.io/Render free allowances).
- **No paid SaaS dependencies:** Do not introduce proprietary APM agents, paid auth providers (Auth0 paid tiers, Clerk paid add-ons), managed Redis/queue services with mandatory billing, or paid LLM APIs in core pipelines.
- **Resource Frugality:** Optimize storage footprint (compress or discard unneeded high-frequency 1Hz GPS points after extracting summary splits/polylines when configured, use PostgreSQL `BRIN` or composite `B-Tree` indexes judiciously, and stream binary uploads within memory bounds).

### 1.4 Language & Documentation Standard
- **100% Professional English:** All source code identifiers, types, database table/column names, SQL comments, inline code documentation, UI copy (default locale), commit messages, test descriptions, and Markdown specifications must be written in clear, idiomatic, professional English.

---

## 2. Security & Data Privacy

Biometric, health, sleep, and GPS location histories constitute highly sensitive personal data. Treat every endpoint, parser, and database table as a high-value security boundary.

### 2.1 Multi-Tenant Isolation & Row-Level Security (RLS)
- **Mandatory `tenant_id` / `user_id` Scoping:** Every domain table (`workouts`, `workout_laps`, `strength_sets`, `sleep_records`, `daily_biometrics`, `ingestion_jobs`) **must** include a `NOT NULL` foreign key referencing the owning tenant/user (`user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`).
- **Database-Enforced RLS:** PostgreSQL Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY; ALTER TABLE ... FORCE ROW LEVEL SECURITY;`) must be enabled on **every** table in the `public` schema without exception.
- **Zero Trust on Application Filters:** Application-level `WHERE user_id = ?` clauses are defense-in-depth conveniences, **never** the sole isolation mechanism. Queries must execute under an authenticated database role/JWT context where `auth.uid() = user_id` is enforced by PostgreSQL policies.
- **Service-Role Prohibition in Request Handlers:** Never instantiate or invoke a `service_role` / superuser database client inside user-facing API routes or server components. Reserve administrative bypass credentials strictly for isolated CLI maintenance scripts if ever required.
- **Invitation-Gated Registration:** Self-hosted deployments must support an invitation-only or admin-approved registration toggle (`REGISTRATION_MODE=invite_only|closed|open`, defaulting to `invite_only`) to prevent unauthorized public signups.

### 2.2 OWASP Top 10 & Binary Upload Hardening
- **Untrusted Binary Parsing (`.fit`, `.tcx`, `.gpx`, `.zip`):**
  - Enforce strict maximum payload limits before buffering (`MAX_UPLOAD_BYTES`, e.g., `25 MB` per workout file, `100 MB` per archive).
  - Verify magic bytes / file headers before invoking parsers:
    - `.fit`: Validate header size byte (`12` or `14`) and ASCII signature bytes `8..12 == ".FIT"`, plus CRC-16 integrity check.
    - `.zip`: Guard against **Zip Bombs** (enforce maximum compression ratio, max extracted entry count, and max cumulative uncompressed byte size) and **Zip Slip** path traversal (reject entry filenames containing `..`, leading `/`, or Windows drive prefixes).
    - `.tcx` / `.gpx`: Disable XML External Entity (`XXE`) resolution and DTD processing completely.
  - Never pass uploaded filenames to shell commands, filesystem paths, or `eval`-like constructs. Generate UUID storage keys if persisting blobs.
- **Input Validation at Every Boundary:**
  - All HTTP payloads, query parameters, environment variables, and parsed file outputs must be validated through strict schemas (**Zod** in TypeScript / **Pydantic v2** in Python) with unknown keys stripped or rejected.
- **Session & Token Hygiene:**
  - Use `HttpOnly`, `Secure`, `SameSite=Lax` (or `Strict`) cookies for browser sessions.
  - Enforce short-lived access tokens with rotating refresh tokens.
  - Configure strict Content Security Policy (`CSP`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy` headers.

### 2.3 Privacy-by-Design
- **Zero External Telemetry:** Do not embed Google Analytics, third-party tracking pixels, external font CDNs that leak client IPs (bundle fonts locally), or crash-reporting SaaS SDKs unless explicitly opt-in and anonymized.
- **PII & Biometric Redaction in Logs:** Structured application logs must **never** output raw heart rate series, GPS coordinates (`lat`/`lng`), health metrics, tokens, passwords, or email addresses. Log only opaque correlation IDs (`request_id`, `job_id`, `workout_id`).
- **GPS Privacy Controls:** Never expose raw starting/ending GPS coordinates in any shared or cached public payload; keep route polylines strictly bound to the authenticated owner's RLS context.
- **Right to Erasure:** Deleting a user account (`ON DELETE CASCADE`) or invoking the account-purge action must atomically and irreversibly erase all workouts, biometrics, sleep logs, and staged uploads belonging to that tenant.

---

## 3. Coding Standards & Quality Gates

### 3.1 Strict Static Typing
- **TypeScript Standards (if applicable to module):**
  - `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true` enabled in `tsconfig.json`.
  - Explicit `any`, `@ts-ignore`, and unsafe type assertions (`as unknown as T`) are prohibited. Use discriminated unions and runtime Zod refinements.
- **Python Standards (if applicable to module):**
  - Python `3.11+` with complete type annotations on all function signatures, class attributes, and return types.
  - `mypy --strict` (or `pyright` strict mode) and `ruff` must pass with zero warnings.
- **Physical Units Convention:**
  - Always encode units explicitly in field and variable names across database columns, DTOs, and domain functions to prevent unit-conversion bugs:
    - Distance: `_m` (meters, `NUMERIC` or `FLOAT8`)
    - Duration: `_sec` or `_ms` (seconds or milliseconds, `INTEGER`)
    - Weight / Load: `_kg` (kilograms, `NUMERIC(6,2)`)
    - Speed: `_mps` (meters per second) and Pace: `_sec_per_km`
    - Heart Rate: `_bpm` (`SMALLINT`)
    - HRV: `_ms` (rMSSD in milliseconds, `NUMERIC(6,2)`)
    - Elevation: `_m` (meters)
    - Timestamps: `_at` in UTC (`TIMESTAMPTZ`), paired with explicit `timezone_iana` (`TEXT`) or `local_date` (`DATE`) for local calendar day attribution.

### 3.2 Automated Testing Mandates
No feature, bugfix, or schema change is complete without automated tests:
1. **Binary & Health Parser Unit Tests:**
   - Golden-file fixture tests covering real/synthetic Garmin `.fit` files: outdoor running with GPS, indoor treadmill running, Olympic weightlifting / strength training sets, multisport transitions, and Garmin sleep/monitoring exports.
   - **Adversarial & Edge-Case Fixtures:** Truncated `.fit` files, invalid CRC checksums, zero-byte files, missing heart-rate channels, paused/resumed timer gaps, daylight-saving-time (DST) transitions, and duplicate re-uploads.
2. **Domain Algorithm Unit Tests:**
   - Deterministic mathematical verification for Volume Load, e1RM (Epley/Brzycki), Banister TRIMP, exponentially weighted ACWR (7-day acute / 28-day chronic EWMA), and HRV 7-day rolling baseline vs. 60-day normal band.
3. **Multi-Tenant RLS Isolation Tests:**
   - Integration tests proving that `Tenant A` cannot `SELECT`, `INSERT`, `UPDATE`, or `DELETE` any row owned by `Tenant B` across `workouts`, `strength_sets`, `sleep_records`, and `daily_biometrics`.
4. **Coverage Threshold:** Maintain $\ge 90\%$ line and branch coverage in `parsers` and `domain/analytics` packages.

### 3.3 Git Hygiene & Conventional Commits
- Follow the **Conventional Commits 1.0.0** specification strictly:
  - `feat(parser): decode garmin fit strength_set messages and active rest durations`
  - `feat(biometrics): compute 7d/28d ewma acwr and sleep readiness score`
  - `fix(security): enforce crc16 header check and max uncompressed size on zip uploads`
  - `db(schema): add rls policies and unique file hash index on workouts`
  - `test(rls): verify cross-tenant isolation on sleep_records and daily_biometrics`
  - `docs(arch): document utc-to-local-date attribution rules for overnight sleep`
- Keep commits atomic, focused on a single logical concern, and never commit `.env` secrets, real personal `.fit` files containing home GPS coordinates (scrubbed/synthetic test fixtures only!), or build artifacts.

---

## 4. Agent Operating Contract

Autonomous coding agents working in `garmin-fit-analytics` must execute the following operational loop on **every** task:

### Step 1: Context & Codebase Inspection (Read Before Write)
1. Inspect directory structure, existing domain types, database schema migrations, and parser interfaces before proposing or writing code.
2. Check existing utility functions and unit conventions (`_kg`, `_m`, `_sec`, `_bpm`, `_ms`) to avoid duplicating logic or introducing conflicting abstractions.
3. Verify dependency manifests (`package.json` / `pyproject.toml`) before importing external packages; never add heavy dependencies when standard library or existing packages suffice.

### Step 2: Database & Migration Discipline
1. When adding or modifying tables, write a new idempotent/forward SQL migration file.
2. **Checklist for every new table in a migration:**
   - [ ] Primary key (`UUID DEFAULT gen_random_uuid()`).
   - [ ] Tenant owner key (`user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`).
   - [ ] `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` and `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
   - [ ] Explicit `CHECK` constraints for physiological plausibility (e.g., `resting_hr_bpm BETWEEN 20 AND 220`, `rpe BETWEEN 1.0 AND 10.0`, `weight_kg >= 0`).
   - [ ] Composite indexes starting with `(user_id, ...)` matching query access patterns (e.g., `(user_id, started_at DESC)` or `(user_id, calendar_date DESC)`).
   - [ ] `ALTER TABLE <name> ENABLE ROW LEVEL SECURITY;` and `ALTER TABLE <name> FORCE ROW LEVEL SECURITY;`.
   - [ ] Explicit `SELECT`, `INSERT`, `UPDATE`, `DELETE` RLS policies checking `(SELECT auth.uid()) = user_id`.
3. Regenerate/sync TypeScript or Pydantic database types immediately after any schema change.

### Step 3: Implementation & Self-Audit
1. Implement pure domain/parser logic first, followed by persistence adapters, API routes, and responsive UI views.
2. Verify mobile ergonomics on all UI work: minimum `44x44px` touch targets, zero horizontal viewport overflow at `360px` width, accessible contrast ratios (WCAG AA), and skeleton/loading states.
3. Audit error handling: ensure corrupt files or malformed records return structured, actionable user-facing validation errors without crashing the worker or leaking stack traces.

### Step 4: Verification & Definition of Done
Before reporting a task complete, the agent **must** run and pass all automated checks in the terminal:
1. **Static Analysis & Typecheck:** `typecheck` (`tsc --noEmit` / `mypy --strict`) -> **0 errors**.
2. **Linter & Formatter:** `lint` (`eslint` / `biome` / `ruff`) -> **0 errors**.
3. **Unit & Integration Tests:** Full test suite including parser edge cases and RLS policy checks -> **100% passing**.
4. **Documentation Sync (Mandatory Every Commit):** Keep documentation strictly synchronized **in the same commit** whenever API endpoints, database schemas, environment variables, sync workflows, domain algorithms, or UI navigation/tabs change (`README.md`, `.env.example`, `ARCHITECTURE.md`, and relevant `docs/`), written in clear professional English.

> **Hard Stop Rule:** An agent must **never** disable a failing security test, weaken an RLS policy to `USING (true)`, cast types to `any` to silence compiler errors, bypass binary upload validation to make a feature "work quickly," or mark a task complete while documentation drifts from shipped code. Fix the root cause or escalate clearly to the human engineer.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
