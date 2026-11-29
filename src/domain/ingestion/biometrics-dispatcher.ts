/**
 * Unified Biometric & Sleep Ingestion Dispatcher.
 * Decodes `.fit`, `.json`, `.csv`, and `.zip` wellness archives, coalescing sleep
 * and daily biometric records non-destructively per `calendar_date`.
 */

import {
  mergeDailyBiometricDtos,
  mergeSleepRecordDtos,
  type ParsedDailyBiometricDto,
  type ParsedSleepRecordDto,
} from "@/domain/biometrics/biometric-dto";
import {
  type BiometricParseResult,
  type BiometricParserOptions,
  parseFitBiometricsBytes,
} from "@/domain/ingestion/fit-biometrics-parser";
import {
  parseGarminWellnessCsvBytes,
  parseGarminWellnessJsonBytes,
} from "@/domain/ingestion/garmin-wellness-parser";
import type { RawUploadFile } from "@/domain/ingestion/workout-dispatcher";
import {
  computeBytesSha256Hex,
  type IngestionWarningCode,
} from "@/domain/ingestion/workout-dto";
import { extractSafeZipEntries } from "@/domain/ingestion/zip-extractor";

export async function parseSingleBiometricFile(
  file: RawUploadFile,
  options: BiometricParserOptions = {},
): Promise<BiometricParseResult> {
  const lower = file.filename.trim().toLowerCase();

  if (lower.endsWith(".fit")) {
    return parseFitBiometricsBytes(file.bytes, options);
  }
  if (lower.endsWith(".json")) {
    return parseGarminWellnessJsonBytes(file.bytes, options);
  }
  if (lower.endsWith(".csv")) {
    return parseGarminWellnessCsvBytes(file.bytes, options);
  }

  return {
    ok: false,
    errorCode: "UNSUPPORTED_FORMAT",
    message: "Unsupported biometric file format. Accepted formats: .fit, .json, .csv, .zip.",
  };
}

export async function ingestBiometricsUpload(
  file: RawUploadFile,
  options: BiometricParserOptions = {},
): Promise<BiometricParseResult> {
  const lower = file.filename.trim().toLowerCase();
  if (!lower.endsWith(".zip")) {
    return parseSingleBiometricFile(file, options);
  }

  const extracted = extractSafeZipEntries(file.bytes, ["fit", "json", "csv"], {
    ...(options.maxArchiveBytes !== undefined
      ? { maxArchiveBytes: options.maxArchiveBytes }
      : {}),
  });

  if (!extracted.ok) {
    return extracted;
  }

  const warnings: IngestionWarningCode[] = [...extracted.warnings];
  const seenFileHashes = new Set<string>();
  const sleepByDate = new Map<string, ParsedSleepRecordDto>();
  const dailyByDate = new Map<string, ParsedDailyBiometricDto>();

  for (const entry of extracted.entries) {
    const entryHash = await computeBytesSha256Hex(entry.bytes);
    if (seenFileHashes.has(entryHash)) {
      if (!warnings.includes("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED")) {
        warnings.push("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED");
      }
      continue;
    }
    seenFileHashes.add(entryHash);

    const parsed = await parseSingleBiometricFile(
      { filename: entry.entryName, bytes: entry.bytes },
      options,
    );

    if (!parsed.ok) {
      continue;
    }

    for (const w of parsed.warnings) {
      if (!warnings.includes(w)) {
        warnings.push(w);
      }
    }

    for (const sleep of parsed.sleepRecords) {
      const existing = sleepByDate.get(sleep.calendar_date);
      sleepByDate.set(
        sleep.calendar_date,
        existing ? mergeSleepRecordDtos(existing, sleep) : sleep,
      );
    }

    for (const daily of parsed.dailyBiometrics) {
      const existing = dailyByDate.get(daily.calendar_date);
      dailyByDate.set(
        daily.calendar_date,
        existing ? mergeDailyBiometricDtos(existing, daily) : daily,
      );
    }
  }

  if (sleepByDate.size === 0 && dailyByDate.size === 0) {
    return {
      ok: false,
      errorCode: "NO_WORKOUT_DATA_FOUND",
      message: "Archive contained no recognizable Garmin sleep, HRV, or daily biometric files.",
    };
  }

  return {
    ok: true,
    sleepRecords: [...sleepByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    dailyBiometrics: [...dailyByDate.values()].sort((a, b) =>
      a.calendar_date.localeCompare(b.calendar_date),
    ),
    warnings,
  };
}
