/**
 * Top-level stateless workout ingestion dispatcher.
 * Routes `.fit`, `.tcx`, `.gpx`, and `.zip` bundles to their respective hardened decoders
 * and deduplicates identical `source_file_hash` payloads within multi-file archives.
 */

import { parseFitWorkoutBytes } from "@/domain/ingestion/fit-workout-parser";
import type {
  BatchEntryOutcome,
  BatchWorkoutParseResult,
  IngestionWarningCode,
  SingleWorkoutParseResult,
  WorkoutParserOptions,
} from "@/domain/ingestion/workout-dto";
import {
  parseGpxWorkoutBytes,
  parseTcxWorkoutBytes,
} from "@/domain/ingestion/xml-workout-parser";
import { extractWorkoutZipEntries } from "@/domain/ingestion/zip-extractor";

export interface RawUploadFile {
  readonly filename: string;
  readonly bytes: Uint8Array;
}

/**
 * Decodes a single `.fit`, `.tcx`, or `.gpx` file by extension / header inspection.
 */
export async function parseSingleWorkoutFile(
  file: RawUploadFile,
  options: WorkoutParserOptions = {},
): Promise<SingleWorkoutParseResult> {
  const lower = file.filename.trim().toLowerCase();

  if (lower.endsWith(".fit")) {
    return parseFitWorkoutBytes(file.bytes, options);
  }
  if (lower.endsWith(".tcx")) {
    return parseTcxWorkoutBytes(file.bytes, options);
  }
  if (lower.endsWith(".gpx")) {
    return parseGpxWorkoutBytes(file.bytes, options);
  }

  return {
    ok: false,
    errorCode: "UNSUPPORTED_FORMAT",
    message: "Unsupported workout file extension. Accepted formats: .fit, .tcx, .gpx, .zip.",
  };
}

/**
 * Ingests either a single workout export (`.fit`, `.tcx`, `.gpx`) or a `.zip` archive bundle,
 * returning per-entry outcomes and batch-level deduplication warnings.
 */
export async function ingestWorkoutUpload(
  file: RawUploadFile,
  options: WorkoutParserOptions = {},
): Promise<BatchWorkoutParseResult> {
  const lower = file.filename.trim().toLowerCase();

  if (!lower.endsWith(".zip")) {
    const singleResult = await parseSingleWorkoutFile(file, options);
    const safeLabel = file.filename.split(/[\\/]/).pop() || "upload";
    return {
      ok: true,
      entries: [{ entryName: safeLabel, result: singleResult }],
      warnings: [],
    };
  }

  const extracted = extractWorkoutZipEntries(file.bytes, {
    ...(options.maxArchiveBytes !== undefined
      ? { maxArchiveBytes: options.maxArchiveBytes }
      : {}),
  });

  if (!extracted.ok) {
    return extracted;
  }

  const batchWarnings: IngestionWarningCode[] = [...extracted.warnings];
  const seenHashes = new Set<string>();
  const outcomes: BatchEntryOutcome[] = [];

  for (const entry of extracted.entries) {
    const parsed = await parseSingleWorkoutFile(
      { filename: entry.entryName, bytes: entry.bytes },
      options,
    );

    if (parsed.ok) {
      if (seenHashes.has(parsed.workout.source_file_hash)) {
        if (!batchWarnings.includes("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED")) {
          batchWarnings.push("DUPLICATE_HASH_IN_ARCHIVE_SKIPPED");
        }
        continue;
      }
      seenHashes.add(parsed.workout.source_file_hash);
    }

    outcomes.push({
      entryName: entry.entryName,
      result: parsed,
    });
  }

  return {
    ok: true,
    entries: outcomes,
    warnings: batchWarnings,
  };
}
