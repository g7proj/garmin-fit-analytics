import { NextResponse } from "next/server";
import {
  mergeDailyBiometricDtos,
  mergeSleepRecordDtos,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import { ingestBiometricsUpload } from "@/domain/ingestion/biometrics-dispatcher";
import { getRuntimeEnv } from "@/server/config/env";
import { createRlsServerClient } from "@/server/supabase/server";

export async function POST(request: Request): Promise<NextResponse> {
  const supabase = await createRlsServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: {
          code: "AUTH_BACKEND_UNCONFIGURED",
          message: "Database client is not configured.",
        },
      },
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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_MULTIPART", message: "Expected multipart/form-data upload." } },
      { status: 400 },
    );
  }

  const fileField = formData.get("file");
  if (!(fileField instanceof File)) {
    return NextResponse.json(
      { error: { code: "MISSING_FILE", message: "Multipart field 'file' is required." } },
      { status: 400 },
    );
  }

  const env = getRuntimeEnv();
  const isArchive = fileField.name.toLowerCase().endsWith(".zip");
  const sizeCap = isArchive
    ? env.MAX_ARCHIVE_UPLOAD_BYTES
    : env.MAX_WORKOUT_UPLOAD_BYTES;

  if (fileField.size > sizeCap) {
    return NextResponse.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Uploaded file exceeds maximum allowed size of ${sizeCap} bytes.`,
        },
      },
      { status: 413 },
    );
  }

  const { data: profile } = await supabase
    .from("tenant_profiles")
    .select("default_timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const rawBytes = new Uint8Array(await fileField.arrayBuffer());
  const parsed = await ingestBiometricsUpload(
    { filename: fileField.name, bytes: rawBytes },
    {
      defaultTimezone: profile?.default_timezone ?? "UTC",
      maxPayloadBytes: env.MAX_WORKOUT_UPLOAD_BYTES,
      maxArchiveBytes: env.MAX_ARCHIVE_UPLOAD_BYTES,
    },
  );

  if (!parsed.ok) {
    return NextResponse.json(
      { error: { code: parsed.errorCode, message: parsed.message } },
      { status: 422 },
    );
  }

  let sleepUpserted = 0;
  let sleepSkippedDuplicate = 0;
  let dailyBiometricsUpserted = 0;
  const dbErrors: string[] = [];

  if (parsed.sleepRecords.length > 0) {
    const sleepDates = parsed.sleepRecords.map((s) => s.calendar_date);
    const { data: existingSleepRows } = await supabase
      .from("sleep_records")
      .select("*")
      .in("calendar_date", sleepDates);

    const existingByDate = new Map(
      (existingSleepRows ?? []).map((row) => [row.calendar_date, row]),
    );

    for (const incoming of parsed.sleepRecords) {
      const existing = existingByDate.get(incoming.calendar_date);
      if (
        existing &&
        existing.source_payload_hash === incoming.source_payload_hash &&
        existing.respiratory_algorithm_version !== null
      ) {
        sleepSkippedDuplicate += 1;
        continue;
      }

      const merged: ParsedSleepRecordDto = existing
        ? mergeSleepRecordDtos(
            {
              calendar_date: existing.calendar_date,
              sleep_start_at: existing.sleep_start_at,
              sleep_end_at: existing.sleep_end_at,
              timezone_iana: existing.timezone_iana,
              total_sleep_sec: existing.total_sleep_sec,
              deep_sleep_sec: existing.deep_sleep_sec,
              light_sleep_sec: existing.light_sleep_sec,
              rem_sleep_sec: existing.rem_sleep_sec,
              awake_sec: existing.awake_sec,
              nap_total_sec: existing.nap_total_sec,
              sleep_score: existing.sleep_score,
              sleep_quality_qualifier: existing.sleep_quality_qualifier,
              avg_overnight_hr_bpm: existing.avg_overnight_hr_bpm,
              lowest_overnight_hr_bpm: existing.lowest_overnight_hr_bpm,
              avg_overnight_hrv_ms: existing.avg_overnight_hrv_ms,
              avg_respiration_brpm: existing.avg_respiration_brpm,
              avg_spo2_pct: existing.avg_spo2_pct,
              restless_moments_count: existing.restless_moments_count,
              hypnogram_stages: existing.hypnogram_stages.map((st) => ({
                start_offset_sec: st.start_offset_sec,
                stage: st.stage,
              })),
              source_payload_hash: existing.source_payload_hash,
              est_odi3_per_hour: existing.est_odi3_per_hour,
              est_odi4_per_hour: existing.est_odi4_per_hour,
              spo2_min_pct: existing.spo2_min_pct,
              spo2_t90_sec: existing.spo2_t90_sec,
              cvhr_index_per_hour: existing.cvhr_index_per_hour,
              valid_spo2_sec: existing.valid_spo2_sec,
              respiratory_algorithm_version: existing.respiratory_algorithm_version,
            },
            incoming,
          )
        : incoming;

      const { streams: sleepStreams, ...sleepRowFields } = merged;
      const { data: upsertedSleep, error: sleepErr } = await supabase
        .from("sleep_records")
        .upsert(
          {
            user_id: user.id,
            ...sleepRowFields,
            est_odi3_per_hour: sleepRowFields.est_odi3_per_hour ?? null,
            est_odi4_per_hour: sleepRowFields.est_odi4_per_hour ?? null,
            spo2_min_pct: sleepRowFields.spo2_min_pct ?? null,
            spo2_t90_sec: sleepRowFields.spo2_t90_sec ?? null,
            cvhr_index_per_hour: sleepRowFields.cvhr_index_per_hour ?? null,
            valid_spo2_sec: sleepRowFields.valid_spo2_sec ?? null,
            respiratory_algorithm_version: sleepRowFields.respiratory_algorithm_version ?? null,
          },
          { onConflict: "user_id,calendar_date" },
        )
        .select("id")
        .single();

      if (!sleepErr && upsertedSleep) {
        sleepUpserted += 1;
        if (sleepStreams) {
          const { error: streamErr } = await supabase.from("sleep_streams").upsert(
            {
              sleep_record_id: upsertedSleep.id,
              user_id: user.id,
              ...sleepStreams,
            },
            { onConflict: "sleep_record_id" },
          );
          if (streamErr) {
            dbErrors.push(`sleep_streams(${incoming.calendar_date}): ${streamErr.code ?? streamErr.message}`);
          }
        }
      } else if (sleepErr) {
        dbErrors.push(`sleep_records(${incoming.calendar_date}): ${sleepErr.code ?? sleepErr.message}`);
      }
    }
  }

  if (parsed.dailyBiometrics.length > 0) {
    const bioDates = parsed.dailyBiometrics.map((d) => d.calendar_date);
    const { data: existingBioRows } = await supabase
      .from("daily_biometrics")
      .select("*")
      .in("calendar_date", bioDates);

    const existingBioByDate = new Map(
      (existingBioRows ?? []).map((row) => [row.calendar_date, row]),
    );

    for (const incoming of parsed.dailyBiometrics) {
      const existing = existingBioByDate.get(incoming.calendar_date);
      const merged: ParsedDailyBiometricDto = existing
        ? mergeDailyBiometricDtos(existing, incoming)
        : incoming;

      const { error: bioErr } = await supabase.from("daily_biometrics").upsert(
        {
          user_id: user.id,
          ...merged,
        },
        { onConflict: "user_id,calendar_date" },
      );

      if (!bioErr) {
        dailyBiometricsUpserted += 1;
      } else {
        dbErrors.push(`daily_biometrics(${incoming.calendar_date}): ${bioErr.code ?? bioErr.message}`);
      }
    }
  }

  return NextResponse.json(
    {
      sleepUpserted,
      sleepSkippedDuplicate,
      dailyBiometricsUpserted,
      dbErrors,
      warnings: parsed.warnings,
    },
    { status: 200 },
  );
}
