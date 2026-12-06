import { NextResponse } from "next/server";
import { sha256Hex } from "@/domain/auth/registration-policy";
import {
  createEmptyDailyBiometricDto,
  mergeDailyBiometricDtos,
} from "@/domain/biometrics/biometric-dto";
import {
  extractIngestTokenFromHeaders,
  type HealthConnectMeasurementEntry,
  isHealthConnectTestPayload,
  parseHealthConnectPayload,
} from "@/domain/ingestion/health-connect-parser";
import { resolveLocalCalendarDate } from "@/domain/ingestion/workout-dto";
import type { Json } from "@/server/db/database.types";
import { createAnonRpcClient, createRlsServerClient } from "@/server/supabase/server";

const MAX_WEBHOOK_PAYLOAD_BYTES = 1_048_576;

function parseRpcResult(val: unknown): { authorized: boolean; upserted: number } | null {
  if (typeof val !== "object" || val === null || Array.isArray(val)) return null;
  const obj = val as Record<string, unknown>;
  const authorized = obj["authorized"] === true;
  const upserted = typeof obj["upserted"] === "number" ? obj["upserted"] : 0;
  return { authorized, upserted };
}

export async function POST(request: Request): Promise<NextResponse> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_PAYLOAD_BYTES) {
      return NextResponse.json(
        {
          error: {
            code: "PAYLOAD_TOO_LARGE",
            message: `Webhook payload exceeds maximum allowed size of ${MAX_WEBHOOK_PAYLOAD_BYTES} bytes.`,
          },
        },
        { status: 413 },
      );
    }
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, "utf8") > MAX_WEBHOOK_PAYLOAD_BYTES) {
    return NextResponse.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Webhook payload exceeds maximum allowed size of ${MAX_WEBHOOK_PAYLOAD_BYTES} bytes.`,
        },
      },
      { status: 413 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      { status: 400 },
    );
  }

  const isTestPayload = isHealthConnectTestPayload(rawBody);
  let entriesToPersist: HealthConnectMeasurementEntry[] = [];
  if (!isTestPayload) {
    const parsed = parseHealthConnectPayload(rawBody);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: { code: parsed.errorCode, message: parsed.message } },
        { status: 422 },
      );
    }
    entriesToPersist = parsed.entries;
  }

  const authHeader = request.headers.get("authorization");
  const customTokenHeader =
    request.headers.get("x-webhook-token") ?? request.headers.get("x-ingest-token");
  const hasTokenHeader = Boolean(authHeader || customTokenHeader);
  const rawToken = extractIngestTokenFromHeaders(authHeader, customTokenHeader);

  if (hasTokenHeader) {
    if (!rawToken) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Invalid webhook token format." } },
        { status: 401 },
      );
    }

    const anonClient = createAnonRpcClient();
    if (!anonClient) {
      return NextResponse.json(
        { error: { code: "AUTH_BACKEND_UNCONFIGURED", message: "Database client is not configured." } },
        { status: 503 },
      );
    }

    const tokenHash = await sha256Hex(rawToken);
    const rpcEntries: Json = entriesToPersist.map((entry) => ({
      calendar_date: entry.calendar_date,
      measured_at: entry.measured_at,
      body_mass_kg: entry.body_mass_kg,
      body_fat_pct: entry.body_fat_pct,
      lean_body_mass_kg: entry.lean_body_mass_kg,
      bone_mass_kg: entry.bone_mass_kg,
      body_water_mass_kg: entry.body_water_mass_kg,
      bmr_kcal: entry.bmr_kcal,
    }));

    const { data: rpcData, error: rpcErr } = await anonClient.rpc(
      "ingest_health_connect_measurements",
      {
        p_token_hash: tokenHash,
        p_entries: rpcEntries,
      },
    );

    if (rpcErr) {
      return NextResponse.json(
        { error: { code: "INGEST_FAILED", message: "Unable to persist Health Connect measurements." } },
        { status: 500 },
      );
    }

    const outcome = parseRpcResult(rpcData);
    if (!outcome || !outcome.authorized) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Invalid or revoked Health Connect token." } },
        { status: 401 },
      );
    }

    return NextResponse.json(
      isTestPayload
        ? { ok: true, test: true, upserted: 0 }
        : { ok: true, upserted: outcome.upserted },
      { status: 200 },
    );
  }

  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: { code: "AUTH_BACKEND_UNCONFIGURED", message: "Database client is not configured." } },
      { status: 503 },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
      { status: 401 },
    );
  }

  if (isTestPayload) {
    return NextResponse.json({ ok: true, test: true, upserted: 0 }, { status: 200 });
  }

  const { data: profile } = await supabase
    .from("tenant_profiles")
    .select("default_timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const defaultTimezone = profile?.default_timezone ?? "UTC";
  const nowIso = new Date().toISOString();

  const resolvedEntries = entriesToPersist.map((entry) => ({
    ...entry,
    calendar_date:
      entry.calendar_date ??
      resolveLocalCalendarDate(entry.measured_at ?? nowIso, defaultTimezone).localDate,
  }));

  const targetDates = [...new Set(resolvedEntries.map((e) => e.calendar_date))];
  const { data: existingRows } = await supabase
    .from("daily_biometrics")
    .select("*")
    .in("calendar_date", targetDates);

  const existingByDate = new Map(
    (existingRows ?? []).map((row) => [row.calendar_date, row]),
  );

  let upserted = 0;
  let newestDate: string | null = null;
  let newestMassKg: number | null = null;

  for (const entry of resolvedEntries) {
    const existing = existingByDate.get(entry.calendar_date);
    const merged = mergeDailyBiometricDtos(
      existing ?? createEmptyDailyBiometricDto(entry.calendar_date),
      {
        calendar_date: entry.calendar_date,
        body_mass_kg: entry.body_mass_kg,
        body_fat_pct: entry.body_fat_pct,
        lean_body_mass_kg: entry.lean_body_mass_kg,
        bone_mass_kg: entry.bone_mass_kg,
        body_water_mass_kg: entry.body_water_mass_kg,
        bmr_kcal: entry.bmr_kcal,
      },
    );

    const { error: upsertErr } = await supabase.from("daily_biometrics").upsert(
      {
        user_id: user.id,
        ...merged,
      },
      { onConflict: "user_id,calendar_date" },
    );

    if (upsertErr) {
      return NextResponse.json(
        { error: { code: "INGEST_FAILED", message: "Unable to persist Health Connect measurements." } },
        { status: 500 },
      );
    }

    upserted += 1;
    if (
      entry.body_mass_kg !== null &&
      (newestDate === null || entry.calendar_date >= newestDate)
    ) {
      newestDate = entry.calendar_date;
      newestMassKg = entry.body_mass_kg;
    }
  }

  if (newestMassKg !== null && newestDate !== null) {
    const { data: latestMassRow } = await supabase
      .from("daily_biometrics")
      .select("calendar_date")
      .not("body_mass_kg", "is", null)
      .order("calendar_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!latestMassRow || newestDate >= latestMassRow.calendar_date) {
      await supabase
        .from("tenant_profiles")
        .update({ body_mass_kg: newestMassKg })
        .eq("user_id", user.id);
    }
  }

  return NextResponse.json({ ok: true, upserted }, { status: 200 });
}
