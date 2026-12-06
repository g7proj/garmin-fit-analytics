import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256Hex } from "@/domain/auth/registration-policy";

const TENANT_A_ID = "11111111-1111-4111-8111-111111111111";
const TENANT_B_ID = "22222222-2222-4222-8222-222222222222";
const TENANT_C_ID = "33333333-3333-4333-8333-333333333333";

const EXPECTED_PUBLIC_TABLES = [
  "daily_biometrics",
  "ingest_tokens",
  "invitation_tokens",
  "sleep_records",
  "sleep_streams",
  "strength_sets",
  "tenant_profiles",
  "training_goals",
  "workout_laps",
  "workout_streams",
  "workouts",
] as const;

describe("PostgreSQL Multi-Tenant Row-Level Security (RLS) Isolation Suite", () => {
  let db: PGlite;
  let tenantAWorkoutId = "";
  let tenantASleepRecordId = "";

  /**
   * Executes parameterized SQL inside an isolated PostgreSQL transaction scoped to a tenant's
   * `authenticated` JWT claim (`auth.uid()`), mirroring Supabase PostgREST request execution.
   */
  async function runAsAuthenticatedTenant<T extends Record<string, unknown> = Record<string, unknown>>(
    userId: string,
    sql: string,
    params: unknown[] = [],
  ) {
    return db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE authenticated;`);
      await tx.exec(`SELECT set_config('request.jwt.claim.sub', '${userId}', true);`);
      return tx.query<T>(sql, params);
    });
  }

  beforeAll(async () => {
    db = new PGlite();
    const migrationsDir = resolve(process.cwd(), "supabase/migrations");
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    for (const file of migrationFiles) {
      const sql = readFileSync(resolve(migrationsDir, file), "utf8");
      await db.exec(sql);
    }

    // Seed three distinct tenant identities in auth.users
    await db.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, $2), ($3, $4), ($5, $6);`,
      [
        TENANT_A_ID,
        "tenant-a@example.com",
        TENANT_B_ID,
        "tenant-b@example.com",
        TENANT_C_ID,
        "tenant-c@example.com",
      ],
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("enforces ENABLE ROW LEVEL SECURITY and FORCE ROW LEVEL SECURITY on every public table", async () => {
    const result = await db.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname;
    `);

    expect(result.rows.map((r) => r.relname)).toEqual([...EXPECTED_PUBLIC_TABLES]);
    for (const row of result.rows) {
      expect(row.relrowsecurity, `${row.relname} must enable RLS`).toBe(true);
      expect(row.relforcerowsecurity, `${row.relname} must force RLS`).toBe(true);
    }
  });

  it("denies unauthenticated anon role access to domain tables", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE anon;");
        return tx.query("SELECT * FROM public.workouts;");
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  it("allows Tenant A and Tenant B to insert their own complete hybrid & biometric records", async () => {
    const hashA = "a".repeat(64);
    const hashB = "b".repeat(64);

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.tenant_profiles (user_id, display_name, resting_hr_fallback_bpm, max_hr_bpm, role)
       VALUES ($1, 'Athlete Alpha', 46, 192, 'instance_admin');`,
      [TENANT_A_ID],
    );

    const workoutInsertA = await runAsAuthenticatedTenant<{ id: string }>(
      TENANT_A_ID,
      `INSERT INTO public.workouts (
         user_id, source_file_hash, source_format, sport_category,
         started_at, ended_at, local_date, elapsed_duration_sec, moving_duration_sec,
         distance_m, avg_hr_bpm, total_volume_load_kg, total_sets, total_reps
       ) VALUES (
         $1, $2, 'fit', 'olympic_lifting',
         '2026-11-29T08:00:00Z', '2026-11-29T09:15:00Z', '2026-11-29', 4500, 4200,
         0, 132, 990, 2, 6
       ) RETURNING id;`,
      [TENANT_A_ID, hashA],
    );

    tenantAWorkoutId = workoutInsertA.rows[0]?.id ?? "";
    expect(tenantAWorkoutId).toMatch(/^[0-9a-f-]{36}$/);

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.workout_laps (workout_id, user_id, lap_index, started_at, duration_sec, distance_m)
       VALUES ($1, $2, 0, '2026-11-29T08:00:00Z', 600, 0);`,
      [tenantAWorkoutId, TENANT_A_ID],
    );

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.workout_streams (workout_id, user_id, sample_count, offset_sec, hr_bpm)
       VALUES ($1, $2, 3, ARRAY[0, 5, 10], ARRAY[110, 128, 142]::smallint[]);`,
      [tenantAWorkoutId, TENANT_A_ID],
    );

    const setRes = await runAsAuthenticatedTenant<{ set_volume_load_kg: string }>(
      TENANT_A_ID,
      `INSERT INTO public.strength_sets (
         workout_id, user_id, set_order, set_type, exercise_slug, repetitions, weight_kg, rpe
       ) VALUES ($1, $2, 1, 'working', 'clean_and_jerk', 3, 110.00, 8.5)
       RETURNING set_volume_load_kg;`,
      [tenantAWorkoutId, TENANT_A_ID],
    );
    expect(Number(setRes.rows[0]?.set_volume_load_kg)).toBe(330);

    const sleepInsertA = await runAsAuthenticatedTenant<{ id: string }>(
      TENANT_A_ID,
      `INSERT INTO public.sleep_records (
         user_id, calendar_date, sleep_start_at, sleep_end_at,
         total_sleep_sec, deep_sleep_sec, light_sleep_sec, rem_sleep_sec, awake_sec,
         sleep_score, avg_overnight_hrv_ms, source_payload_hash
       ) VALUES (
         $1, '2026-11-29', '2026-11-28T22:30:00Z', '2026-11-29T06:30:00Z',
         27600, 6000, 15000, 6600, 1200, 88, 72.5, $2
       ) RETURNING id;`,
      [TENANT_A_ID, hashA],
    );
    tenantASleepRecordId = sleepInsertA.rows[0]?.id ?? "";
    expect(tenantASleepRecordId).toMatch(/^[0-9a-f-]{36}$/);

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.sleep_streams (
         sleep_record_id, user_id, hr_offset_sec, hr_bpm,
         spo2_offset_sec, spo2_pct, spo2_confidence
       ) VALUES (
         $1, $2, ARRAY[0, 120], ARRAY[54, 52]::smallint[],
         ARRAY[0, 60], ARRAY[97, 96]::smallint[], ARRAY[4, 4]::smallint[]
       );`,
      [tenantASleepRecordId, TENANT_A_ID],
    );

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.daily_biometrics (
         user_id, calendar_date, resting_hr_bpm, hrv_overnight_avg_ms, hrv_status, stress_avg, body_battery_wake
       ) VALUES ($1, '2026-11-29', 45, 72.5, 'BALANCED', 24, 89);`,
      [TENANT_A_ID],
    );

    // Seed Tenant B independent data
    await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `INSERT INTO public.workouts (
         user_id, source_file_hash, source_format, sport_category,
         started_at, ended_at, local_date, elapsed_duration_sec, moving_duration_sec, distance_m
       ) VALUES (
         $1, $2, 'fit', 'running',
         '2026-11-29T07:00:00Z', '2026-11-29T07:50:00Z', '2026-11-29', 3000, 2980, 10000
       );`,
      [TENANT_B_ID, hashB],
    );
  });

  it("completely isolates Tenant A rows from Tenant B SELECT, INSERT, UPDATE, and DELETE", async () => {
    for (const table of EXPECTED_PUBLIC_TABLES) {
      const selectFromB = await runAsAuthenticatedTenant<{ user_id: string }>(
        TENANT_B_ID,
        `SELECT user_id FROM public.${table} WHERE user_id = $1;`,
        [TENANT_A_ID],
      );
      expect(selectFromB.rows, `Tenant B must see 0 Tenant A rows in ${table}`).toHaveLength(0);
    }

    // Tenant B cannot INSERT a row spoofing Tenant A's user_id
    await expect(
      runAsAuthenticatedTenant(
        TENANT_B_ID,
        `INSERT INTO public.daily_biometrics (user_id, calendar_date, resting_hr_bpm)
         VALUES ($1, '2026-11-28', 52);`,
        [TENANT_A_ID],
      ),
    ).rejects.toThrow(/row-level security policy/i);

    // Tenant B cannot attach a strength_set to Tenant A's workout_id even using Tenant B's user_id
    await expect(
      runAsAuthenticatedTenant(
        TENANT_B_ID,
        `INSERT INTO public.strength_sets (workout_id, user_id, set_order, exercise_slug, repetitions, weight_kg)
         VALUES ($1, $2, 2, 'barbell_back_squat', 5, 140);`,
        [tenantAWorkoutId, TENANT_B_ID],
      ),
    ).rejects.toThrow();

    // Tenant B cannot attach a sleep_streams row to Tenant A's sleep_record_id
    await expect(
      runAsAuthenticatedTenant(
        TENANT_B_ID,
        `INSERT INTO public.sleep_streams (sleep_record_id, user_id, hr_offset_sec, hr_bpm)
         VALUES ($1, $2, ARRAY[0], ARRAY[55]::smallint[]);`,
        [tenantASleepRecordId, TENANT_B_ID],
      ),
    ).rejects.toThrow();

    // Tenant B attempting UPDATE or DELETE on Tenant A's sleep_records affects 0 rows
    const updateAttempt = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `UPDATE public.sleep_records SET sleep_score = 10 WHERE user_id = $1 RETURNING id;`,
      [TENANT_A_ID],
    );
    expect(updateAttempt.rows).toHaveLength(0);

    const deleteAttempt = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `DELETE FROM public.workouts WHERE id = $1 RETURNING id;`,
      [tenantAWorkoutId],
    );
    expect(deleteAttempt.rows).toHaveLength(0);

    // Verify Tenant A's sleep_score is still 88
    const verifyA = await runAsAuthenticatedTenant<{ sleep_score: number }>(
      TENANT_A_ID,
      `SELECT sleep_score FROM public.sleep_records WHERE calendar_date = '2026-11-29';`,
    );
    expect(verifyA.rows[0]?.sleep_score).toBe(88);
  });

  it("enforces physiological plausibility CHECK constraints at the database boundary", async () => {
    // Implausible resting HR (< 20 bpm)
    await expect(
      runAsAuthenticatedTenant(
        TENANT_B_ID,
        `INSERT INTO public.daily_biometrics (user_id, calendar_date, resting_hr_bpm)
         VALUES ($1, '2026-11-20', 12);`,
        [TENANT_B_ID],
      ),
    ).rejects.toThrow(/check constraint/i);

    // Implausible RPE (> 10.0)
    await expect(
      runAsAuthenticatedTenant(
        TENANT_A_ID,
        `INSERT INTO public.strength_sets (workout_id, user_id, set_order, exercise_slug, repetitions, weight_kg, rpe)
         VALUES ($1, $2, 99, 'snatch', 1, 90, 11.5);`,
        [tenantAWorkoutId, TENANT_A_ID],
      ),
    ).rejects.toThrow(/check constraint/i);
  });

  it("redeems single-use invitation tokens atomically via SECURITY DEFINER RPC without exposing token table", async () => {
    const rawSecret = "invite-secret-tenant-c-single-use-2026";
    const tokenHash = await sha256Hex(rawSecret);

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.invitation_tokens (user_id, token_hash, invited_email, expires_at)
       VALUES ($1, $2, 'tenant-c@example.com', now() + interval '7 days');`,
      [TENANT_A_ID, tokenHash],
    );

    // Tenant C cannot list Tenant A's invitation_tokens directly
    const directRead = await runAsAuthenticatedTenant(
      TENANT_C_ID,
      `SELECT * FROM public.invitation_tokens;`,
    );
    expect(directRead.rows).toHaveLength(0);

    // Wrong email fails redemption
    const wrongEmailRedeem = await runAsAuthenticatedTenant<{ redeem_invitation_token: boolean }>(
      TENANT_C_ID,
      `SELECT public.redeem_invitation_token($1, 'wrong@example.com');`,
      [tokenHash],
    );
    expect(wrongEmailRedeem.rows[0]?.redeem_invitation_token).toBe(false);

    // Matching email succeeds once
    const firstRedeem = await runAsAuthenticatedTenant<{ redeem_invitation_token: boolean }>(
      TENANT_C_ID,
      `SELECT public.redeem_invitation_token($1, 'Tenant-C@example.com');`,
      [tokenHash],
    );
    expect(firstRedeem.rows[0]?.redeem_invitation_token).toBe(true);

    // Replay of already-redeemed token fails
    const replayRedeem = await runAsAuthenticatedTenant<{ redeem_invitation_token: boolean }>(
      TENANT_C_ID,
      `SELECT public.redeem_invitation_token($1, 'tenant-c@example.com');`,
      [tokenHash],
    );
    expect(replayRedeem.rows[0]?.redeem_invitation_token).toBe(false);
  });

  it("isolates ingest_tokens per tenant and scopes Health Connect RPC writes to token owner", async () => {
    const rawSecret = "gfa_hc_tenant_a_secret_0123456789abcdef";
    const tokenHash = await sha256Hex(rawSecret);

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.ingest_tokens (user_id, provider, label, token_hash, token_prefix)
       VALUES ($1, 'health_connect', 'Pixel Phone', $2, 'gfa_hc_tenant_');`,
      [TENANT_A_ID, tokenHash],
    );

    // Anon cannot query ingest_tokens directly
    await expect(
      db.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE anon;");
        return tx.query("SELECT * FROM public.ingest_tokens;");
      }),
    ).rejects.toThrow(/permission denied/i);

    // Tenant B cannot read or revoke Tenant A's ingest_tokens
    const tenantBRead = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `SELECT * FROM public.ingest_tokens;`,
    );
    expect(tenantBRead.rows).toHaveLength(0);

    const tenantBRevoke = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `UPDATE public.ingest_tokens SET revoked_at = now() WHERE token_hash = $1 RETURNING id;`,
      [tokenHash],
    );
    expect(tenantBRevoke.rows).toHaveLength(0);

    // Seed an existing daily_biometrics row with resting_hr_bpm for Tenant A
    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `INSERT INTO public.daily_biometrics (user_id, calendar_date, resting_hr_bpm)
       VALUES ($1, '2026-12-06', 47)
       ON CONFLICT (user_id, calendar_date) DO UPDATE SET resting_hr_bpm = 47;`,
      [TENANT_A_ID],
    );

    // Valid token via anon role writes only to Tenant A and preserves resting_hr_bpm
    const validRpc = await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE anon;");
      return tx.query<{
        ingest_health_connect_measurements: { authorized: boolean; upserted: number };
      }>(`SELECT public.ingest_health_connect_measurements($1, $2::jsonb);`, [
        tokenHash,
        JSON.stringify([
          {
            calendar_date: "2026-12-06",
            measured_at: "2026-12-06T07:15:00Z",
            body_mass_kg: 74.35,
            body_fat_pct: 12.4,
            lean_body_mass_kg: 62.1,
            bone_mass_kg: 3.25,
            bmr_kcal: 1755,
          },
        ]),
      ]);
    });
    expect(validRpc.rows[0]?.ingest_health_connect_measurements).toEqual({
      authorized: true,
      upserted: 1,
    });

    const tenantABio = await runAsAuthenticatedTenant<{
      resting_hr_bpm: number;
      body_mass_kg: string;
      body_fat_pct: string;
      lean_body_mass_kg: string;
      bone_mass_kg: string;
      bmr_kcal: number;
    }>(
      TENANT_A_ID,
      `SELECT resting_hr_bpm, body_mass_kg, body_fat_pct, lean_body_mass_kg, bone_mass_kg, bmr_kcal FROM public.daily_biometrics WHERE calendar_date = '2026-12-06';`,
    );
    expect(tenantABio.rows[0]?.resting_hr_bpm).toBe(47);
    expect(Number(tenantABio.rows[0]?.body_mass_kg)).toBe(74.35);
    expect(Number(tenantABio.rows[0]?.body_fat_pct)).toBe(12.4);
    expect(Number(tenantABio.rows[0]?.lean_body_mass_kg)).toBe(62.1);
    expect(Number(tenantABio.rows[0]?.bone_mass_kg)).toBe(3.25);
    expect(tenantABio.rows[0]?.bmr_kcal).toBe(1755);

    const tenantAProfile = await runAsAuthenticatedTenant<{ body_mass_kg: string }>(
      TENANT_A_ID,
      `SELECT body_mass_kg FROM public.tenant_profiles WHERE user_id = $1;`,
      [TENANT_A_ID],
    );
    expect(Number(tenantAProfile.rows[0]?.body_mass_kg)).toBe(74.35);

    const tenantBBio = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `SELECT * FROM public.daily_biometrics WHERE calendar_date = '2026-12-06';`,
    );
    expect(tenantBBio.rows).toHaveLength(0);

    // Invalid token and revoked token are rejected cleanly
    const invalidRpc = await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE anon;");
      return tx.query<{
        ingest_health_connect_measurements: { authorized: boolean; upserted: number };
      }>(`SELECT public.ingest_health_connect_measurements($1, $2::jsonb);`, [
        "0".repeat(64),
        JSON.stringify([{ calendar_date: "2026-12-06", body_mass_kg: 70 }]),
      ]);
    });
    expect(invalidRpc.rows[0]?.ingest_health_connect_measurements).toEqual({
      authorized: false,
      upserted: 0,
    });

    await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `UPDATE public.ingest_tokens SET revoked_at = now() WHERE token_hash = $1;`,
      [tokenHash],
    );

    const revokedRpc = await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE anon;");
      return tx.query<{
        ingest_health_connect_measurements: { authorized: boolean; upserted: number };
      }>(`SELECT public.ingest_health_connect_measurements($1, $2::jsonb);`, [
        tokenHash,
        JSON.stringify([{ calendar_date: "2026-12-06", body_mass_kg: 71 }]),
      ]);
    });
    expect(revokedRpc.rows[0]?.ingest_health_connect_measurements).toEqual({
      authorized: false,
      upserted: 0,
    });
  });

  it("isolates training_goals strictly per tenant under RLS", async () => {
    const insertA = await runAsAuthenticatedTenant<{ id: string }>(
      TENANT_A_ID,
      `INSERT INTO public.training_goals (user_id, title, plan_source, goal_type, distance_m, target_time_sec, target_date)
       VALUES ($1, '10K Kiprun Target', 'kiprun', 'race', 10000, 2700, '2026-12-20')
       RETURNING id;`,
      [TENANT_A_ID],
    );
    const goalAId = insertA.rows[0]?.id;
    expect(goalAId).toBeTruthy();

    await expect(
      runAsAuthenticatedTenant(
        TENANT_B_ID,
        `INSERT INTO public.training_goals (user_id, title, distance_m, target_date)
         VALUES ($1, 'Spoofed Goal', 5000, '2026-12-20');`,
        [TENANT_A_ID],
      ),
    ).rejects.toThrow();

    const tenantBRead = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `SELECT id FROM public.training_goals;`,
    );
    expect(tenantBRead.rows).toHaveLength(0);

    const tenantBUpdate = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `UPDATE public.training_goals SET status = 'archived' WHERE id = $1 RETURNING id;`,
      [goalAId],
    );
    expect(tenantBUpdate.rows).toHaveLength(0);

    const tenantBDelete = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `DELETE FROM public.training_goals WHERE id = $1 RETURNING id;`,
      [goalAId],
    );
    expect(tenantBDelete.rows).toHaveLength(0);
  });

  it("erases the authenticated caller via public.delete_own_account() RPC while preserving other tenants", async () => {
    // Seed Tenant C profile, workout, and goal
    await runAsAuthenticatedTenant(
      TENANT_C_ID,
      `INSERT INTO public.tenant_profiles (user_id, display_name) VALUES ($1, 'Tenant C') ON CONFLICT (user_id) DO NOTHING;`,
      [TENANT_C_ID],
    );
    await runAsAuthenticatedTenant(
      TENANT_C_ID,
      `INSERT INTO public.workouts (user_id, source_file_hash, source_format, sport_category, started_at, ended_at, local_date, elapsed_duration_sec, moving_duration_sec, distance_m)
       VALUES ($1, $2, 'fit', 'running', '2026-12-01T07:00:00Z', '2026-12-01T07:30:00Z', '2026-12-01', 1800, 1800, 5000);`,
      [TENANT_C_ID, "c".repeat(64)],
    );
    await runAsAuthenticatedTenant(
      TENANT_C_ID,
      `INSERT INTO public.training_goals (user_id, title, distance_m, target_date)
       VALUES ($1, 'Tenant C 5K', 5000, '2026-12-20');`,
      [TENANT_C_ID],
    );

    // Anonymous caller without JWT must be rejected
    await expect(
      db.transaction(async (tx) => {
        await tx.exec(`SET LOCAL ROLE anon;`);
        return tx.query(`SELECT public.delete_own_account();`);
      }),
    ).rejects.toThrow();

    // Authenticated Tenant C (who redeemed Tenant A's invite earlier) invokes delete_own_account()
    const rpcRes = await runAsAuthenticatedTenant<{ delete_own_account: boolean }>(
      TENANT_C_ID,
      `SELECT public.delete_own_account();`,
    );
    expect(rpcRes.rows[0]?.delete_own_account).toBe(true);

    const userRowC = await db.query(`SELECT id FROM auth.users WHERE id = $1;`, [TENANT_C_ID]);
    expect(userRowC.rows).toHaveLength(0);

    for (const table of EXPECTED_PUBLIC_TABLES) {
      const remainingC = await db.query(
        `SELECT 1 FROM public.${table} WHERE user_id = $1;`,
        [TENANT_C_ID],
      );
      expect(remainingC.rows, `${table} must purge Tenant C on delete_own_account`).toHaveLength(0);
    }

    // Tenant A's workout and invitation neutrality remain intact
    const remainingAWorkout = await runAsAuthenticatedTenant(
      TENANT_A_ID,
      `SELECT id FROM public.workouts;`,
    );
    expect(remainingAWorkout.rows).toHaveLength(1);
  });

  it("cascades account erasure atomically across all child tables while preserving other tenants", async () => {
    await db.query(`DELETE FROM auth.users WHERE id = $1;`, [TENANT_A_ID]);

    for (const table of EXPECTED_PUBLIC_TABLES) {
      const remainingA = await db.query(
        `SELECT 1 FROM public.${table} WHERE user_id = $1;`,
        [TENANT_A_ID],
      );
      expect(remainingA.rows, `${table} must purge all Tenant A rows on cascade`).toHaveLength(0);
    }

    // Tenant B's workout remains intact
    const remainingB = await runAsAuthenticatedTenant(
      TENANT_B_ID,
      `SELECT id FROM public.workouts;`,
    );
    expect(remainingB.rows).toHaveLength(1);
  });
});
