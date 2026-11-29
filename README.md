# garmin-fit-analytics

Production-grade, open-source, self-hosted multi-sport and biometric analytics platform for Garmin athletes balancing **endurance running**, **Olympic weightlifting**, **resistance training**, and **systemic recovery monitoring** (sleep stages, resting heart rate, overnight HRV, stress, and Body Battery).

## Core Capabilities

- **Multi-Format Garmin Ingestion:** Native decoding of Garmin `.fit`, `.tcx`, `.gpx`, `.zip` archives, and Garmin Connect wellness JSON/CSV exports with SHA-256 deduplication and truncated-file recovery.
- **Hybrid Training Analytics:** Unified tracking of running splits/pace/power/TRIMP alongside weightlifting sets, reps, load, e1RM, and session Volume Load ($\text{sets} \times \text{reps} \times \text{load}$).
- **Systemic Recovery & Readiness:** Daily tracking and rolling baselines for Sleep Score, sleep stages (Deep, Light, REM, Awake), Resting HR, overnight HRV (rMSSD), Stress, and Body Battery.
- **Privacy-First Multi-Tenancy:** Invite-gated authentication with strict PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) isolating every tenant's health and GPS history.
- **Mobile-First Zero-Cost Stack:** Installable PWA built with Next.js, TypeScript, Tailwind CSS, `@garmin/fitsdk`, and PostgreSQL/Supabase—engineered to run at **$0/month** on self-hosted Docker or standard cloud free tiers.

## Repository Documentation

- [AI Agent Engineering Contract (`agents.md`)](./agents.md) — Architectural boundaries, security mandates, coding standards, and verification gates.
- [Architecture & Technical Specification (`ARCHITECTURE.md`)](./ARCHITECTURE.md) — Stack evaluation, PostgreSQL DDL & RLS schema, ingestion pipeline design, physiological formulas, and milestone roadmap.

## License

Released under the [MIT License](./LICENSE).
