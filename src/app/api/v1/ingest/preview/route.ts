import { NextResponse } from "next/server";
import { computeBanisterTrimp } from "@/domain/analytics/workload";
import {
  mergeDailyBiometricDtos,
  mergeSleepRecordDtos,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import { parseFitBiometricsBytes } from "@/domain/ingestion/fit-biometrics-parser";
import { parseFitWorkoutBytes } from "@/domain/ingestion/fit-workout-parser";
import {
  parseGarminWellnessCsvBytes,
  parseGarminWellnessJsonBytes,
} from "@/domain/ingestion/garmin-wellness-parser";
import type { ParsedWorkoutDto } from "@/domain/ingestion/workout-dto";
import {
  parseGpxWorkoutBytes,
  parseTcxWorkoutBytes,
} from "@/domain/ingestion/xml-workout-parser";
import { extractSafeZipEntries } from "@/domain/ingestion/zip-extractor";
import { getRuntimeEnv } from "@/server/config/env";

export interface PreviewWorkoutItem extends ParsedWorkoutDto {
  readonly entryName: string;
  readonly trimp_banister: number | null;
  readonly warnings: readonly string[];
}

interface ProcessEntryContext {
  readonly workouts: PreviewWorkoutItem[];
  readonly seenWorkoutHashes: Set<string>;
  readonly sleepByDate: Map<string, ParsedSleepRecordDto>;
  readonly dailyByDate: Map<string, ParsedDailyBiometricDto>;
  readonly errors: { entryName: string; errorCode: string; message: string }[];
  skippedMetadataCount: number;
  readonly timezone: string;
  readonly maxWorkoutBytes: number;
}

async function processSinglePreviewFile(
  filename: string,
  bytes: Uint8Array,
  ctx: ProcessEntryContext,
): Promise<void> {
  const lower = filename.trim().toLowerCase();

  if (lower.endsWith(".tcx") || lower.endsWith(".gpx")) {
    const res = lower.endsWith(".tcx")
      ? await parseTcxWorkoutBytes(bytes, {
          defaultTimezone: ctx.timezone,
          maxWorkoutBytes: ctx.maxWorkoutBytes,
        })
      : await parseGpxWorkoutBytes(bytes, {
          defaultTimezone: ctx.timezone,
          maxWorkoutBytes: ctx.maxWorkoutBytes,
        });

    if (!res.ok) {
      ctx.errors.push({
        entryName: filename,
        errorCode: res.errorCode,
        message: res.message,
      });
      return;
    }

    if (!ctx.seenWorkoutHashes.has(res.workout.source_file_hash)) {
      ctx.seenWorkoutHashes.add(res.workout.source_file_hash);
      ctx.workouts.push({
        ...res.workout,
        entryName: filename,
        trimp_banister:
          res.workout.avg_hr_bpm !== null
            ? computeBanisterTrimp({
                duration_sec: res.workout.moving_duration_sec,
                avg_hr_bpm: res.workout.avg_hr_bpm,
                resting_hr_bpm: 55,
                max_hr_bpm: 190,
              })
            : null,
        warnings: res.warnings,
      });
    }
    return;
  }

  if (lower.endsWith(".json") || lower.endsWith(".csv")) {
    const bioRes = lower.endsWith(".json")
      ? await parseGarminWellnessJsonBytes(bytes, {
          defaultTimezone: ctx.timezone,
          maxPayloadBytes: ctx.maxWorkoutBytes,
        })
      : await parseGarminWellnessCsvBytes(bytes, {
          defaultTimezone: ctx.timezone,
          maxPayloadBytes: ctx.maxWorkoutBytes,
        });

    if (!bioRes.ok) {
      ctx.errors.push({
        entryName: filename,
        errorCode: bioRes.errorCode,
        message: bioRes.message,
      });
      return;
    }

    for (const s of bioRes.sleepRecords) {
      const prev = ctx.sleepByDate.get(s.calendar_date);
      ctx.sleepByDate.set(s.calendar_date, prev ? mergeSleepRecordDtos(prev, s) : s);
    }
    for (const d of bioRes.dailyBiometrics) {
      const prev = ctx.dailyByDate.get(d.calendar_date);
      ctx.dailyByDate.set(
        d.calendar_date,
        prev ? mergeDailyBiometricDtos(prev, d) : d,
      );
    }
    return;
  }

  if (lower.endsWith(".fit")) {
    const workoutRes = await parseFitWorkoutBytes(bytes, {
      defaultTimezone: ctx.timezone,
      maxWorkoutBytes: ctx.maxWorkoutBytes,
    });

    if (workoutRes.ok) {
      if (!ctx.seenWorkoutHashes.has(workoutRes.workout.source_file_hash)) {
        ctx.seenWorkoutHashes.add(workoutRes.workout.source_file_hash);
        ctx.workouts.push({
          ...workoutRes.workout,
          entryName: filename,
          trimp_banister:
            workoutRes.workout.avg_hr_bpm !== null
              ? computeBanisterTrimp({
                  duration_sec: workoutRes.workout.moving_duration_sec,
                  avg_hr_bpm: workoutRes.workout.avg_hr_bpm,
                  resting_hr_bpm: 55,
                  max_hr_bpm: 190,
                })
              : null,
          warnings: workoutRes.warnings,
        });
      }
      return;
    }

    // Fallback: FIT file may be a Garmin monitoring / sleep / HRV binary file
    const bioRes = await parseFitBiometricsBytes(bytes, {
      defaultTimezone: ctx.timezone,
      maxPayloadBytes: ctx.maxWorkoutBytes,
    });

    if (bioRes.ok) {
      for (const s of bioRes.sleepRecords) {
        const prev = ctx.sleepByDate.get(s.calendar_date);
        ctx.sleepByDate.set(s.calendar_date, prev ? mergeSleepRecordDtos(prev, s) : s);
      }
      for (const d of bioRes.dailyBiometrics) {
        const prev = ctx.dailyByDate.get(d.calendar_date);
        ctx.dailyByDate.set(
          d.calendar_date,
          prev ? mergeDailyBiometricDtos(prev, d) : d,
        );
      }
      return;
    }

    // Non-workout/non-biometric Garmin FIT metadata files (settings, device, totals, goals)
    if (
      workoutRes.errorCode === "NO_WORKOUT_DATA_FOUND" &&
      !bioRes.ok &&
      bioRes.errorCode === "NO_WORKOUT_DATA_FOUND"
    ) {
      ctx.skippedMetadataCount += 1;
      return;
    }

    ctx.errors.push({
      entryName: filename,
      errorCode: workoutRes.errorCode,
      message: workoutRes.message,
    });
    return;
  }

  ctx.errors.push({
    entryName: filename,
    errorCode: "UNSUPPORTED_FORMAT",
    message: "Accepted formats: .fit, .tcx, .gpx, .json, .csv, .zip.",
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_MULTIPART", message: "Expected multipart/form-data upload." } },
      { status: 400 },
    );
  }

  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  const single = formData.get("file");
  if (files.length === 0 && single instanceof File) {
    files.push(single);
  }

  if (files.length === 0) {
    return NextResponse.json(
      { error: { code: "MISSING_FILE", message: "Select at least one Garmin export file." } },
      { status: 400 },
    );
  }

  const rawTz = formData.get("timezone");
  const timezone = typeof rawTz === "string" && rawTz.trim().length > 0 ? rawTz.trim() : "UTC";
  const env = getRuntimeEnv();

  const ctx: ProcessEntryContext = {
    workouts: [],
    seenWorkoutHashes: new Set<string>(),
    sleepByDate: new Map<string, ParsedSleepRecordDto>(),
    dailyByDate: new Map<string, ParsedDailyBiometricDto>(),
    errors: [],
    skippedMetadataCount: 0,
    timezone,
    maxWorkoutBytes: env.MAX_WORKOUT_UPLOAD_BYTES,
  };

  for (const file of files) {
    const isZip = file.name.toLowerCase().endsWith(".zip");
    const cap = isZip ? env.MAX_ARCHIVE_UPLOAD_BYTES : env.MAX_WORKOUT_UPLOAD_BYTES;
    if (file.size > cap) {
      ctx.errors.push({
        entryName: file.name,
        errorCode: "PAYLOAD_TOO_LARGE",
        message: `File exceeds ${cap} bytes limit.`,
      });
      continue;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isZip) {
      await processSinglePreviewFile(file.name, bytes, ctx);
      continue;
    }

    const extracted = extractSafeZipEntries(
      bytes,
      ["fit", "tcx", "gpx", "json", "csv"],
      { maxArchiveBytes: env.MAX_ARCHIVE_UPLOAD_BYTES },
    );
    if (!extracted.ok) {
      ctx.errors.push({
        entryName: file.name,
        errorCode: extracted.errorCode,
        message: extracted.message,
      });
      continue;
    }

    for (const entry of extracted.entries) {
      await processSinglePreviewFile(entry.entryName, entry.bytes, ctx);
    }
  }

  return NextResponse.json(
    {
      workouts: ctx.workouts.sort((a, b) => b.started_at.localeCompare(a.started_at)),
      sleepRecords: [...ctx.sleepByDate.values()].sort((a, b) =>
        b.calendar_date.localeCompare(a.calendar_date),
      ),
      dailyBiometrics: [...ctx.dailyByDate.values()].sort((a, b) =>
        b.calendar_date.localeCompare(a.calendar_date),
      ),
      skippedMetadataCount: ctx.skippedMetadataCount,
      errors: ctx.errors,
    },
    { status: 200 },
  );
}
