import { NextResponse } from "next/server";
import { CalendarDateSchema } from "@/domain/biometrics/biometric-dto";
import { createRlsServerClient } from "@/server/supabase/server";

export async function GET(
  _request: Request,
  context: { params: Promise<{ date: string }> },
): Promise<NextResponse> {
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

  const { date } = await context.params;
  if (!CalendarDateSchema.safeParse(date).success) {
    return NextResponse.json(
      { error: { code: "INVALID_DATE", message: "Date must use YYYY-MM-DD format." } },
      { status: 400 },
    );
  }

  const { data: sleepRow, error: sleepErr } = await supabase
    .from("sleep_records")
    .select("id")
    .eq("calendar_date", date)
    .maybeSingle();

  if (sleepErr) {
    return NextResponse.json(
      { error: { code: "SLEEP_QUERY_FAILED", message: "Unable to load sleep record." } },
      { status: 500 },
    );
  }

  if (!sleepRow) {
    return NextResponse.json({ streams: null }, { status: 200 });
  }

  const { data: streams, error: streamErr } = await supabase
    .from("sleep_streams")
    .select(
      "hr_offset_sec, hr_bpm, spo2_offset_sec, spo2_pct, spo2_confidence, resp_offset_sec, resp_brpm, movement_offset_sec, movement_level, hrv_offset_sec, hrv_ms, stress_offset_sec, stress_level, breathing_disruption_events, parser_version",
    )
    .eq("sleep_record_id", sleepRow.id)
    .maybeSingle();

  if (streamErr) {
    return NextResponse.json(
      { error: { code: "STREAMS_QUERY_FAILED", message: "Unable to load sleep streams." } },
      { status: 500 },
    );
  }

  return NextResponse.json({ streams: streams ?? null }, { status: 200 });
}
