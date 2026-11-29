/**
 * Hardened in-memory `.zip` archive sandbox (`fflate`).
 * Enforces OWASP defenses against Zip Slip path traversal, Zip Bombs (compression ratio
 * & cumulative uncompressed byte caps), and excessive entry counts BEFORE buffer inflation.
 */

import { unzipSync } from "fflate";
import type { IngestionErrorCode, IngestionWarningCode } from "@/domain/ingestion/workout-dto";

export interface ZipSandboxLimits {
  readonly maxArchiveBytes?: number;
  readonly maxEntries?: number;
  readonly maxCompressionRatio?: number;
  readonly maxTotalUncompressedBytes?: number;
}

export type SupportedArchiveExtension = "fit" | "tcx" | "gpx" | "json" | "csv";

export interface ExtractedArchiveEntry<
  TExt extends SupportedArchiveExtension = "fit" | "tcx" | "gpx",
> {
  readonly entryName: string;
  readonly extension: TExt;
  readonly bytes: Uint8Array;
}

export type ZipExtractionResult<
  TExt extends SupportedArchiveExtension = "fit" | "tcx" | "gpx",
> =
  | {
      readonly ok: true;
      readonly entries: readonly ExtractedArchiveEntry<TExt>[];
      readonly warnings: readonly IngestionWarningCode[];
    }
  | {
      readonly ok: false;
      readonly errorCode: IngestionErrorCode;
      readonly message: string;
    };

const DEFAULT_MAX_ARCHIVE_BYTES = 104_857_600; // 100 MB
const DEFAULT_MAX_ENTRIES = 15_000;
const DEFAULT_MAX_COMPRESSION_RATIO = 100;
const DEFAULT_MAX_TOTAL_UNCOMPRESSED_BYTES = 524_288_000; // 500 MB

/**
 * Checks whether an archive entry path attempts Zip-Slip directory traversal
 * (`..` segments, leading `/` or `\`, or Windows drive letters like `C:`).
 */
export function hasUnsafeArchivePath(entryName: string): boolean {
  if (
    entryName.startsWith("/") ||
    entryName.startsWith("\\") ||
    /^[a-zA-Z]:/.test(entryName) ||
    entryName.includes("\0")
  ) {
    return true;
  }

  const segments = entryName.split(/[\\/]+/);
  return segments.some((seg) => seg === "..");
}

function isIgnorableOsMetadata(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, "/");
  return (
    normalized.endsWith("/") ||
    normalized.startsWith("__MACOSX/") ||
    normalized.endsWith("/.DS_Store") ||
    normalized === ".DS_Store"
  );
}

function detectArchiveExtension<TExt extends SupportedArchiveExtension>(
  entryName: string,
  allowedExtensions: ReadonlySet<TExt>,
): TExt | null {
  const lower = entryName.toLowerCase();
  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx < 0) return null;
  const ext = lower.slice(dotIdx + 1) as TExt;
  return allowedExtensions.has(ext) ? ext : null;
}

/**
 * Safely inspects and decompresses entries matching `allowedExtensions` from a `.zip` archive buffer.
 */
export function extractSafeZipEntries<TExt extends SupportedArchiveExtension>(
  archiveBytes: Uint8Array,
  allowedExtensions: readonly TExt[],
  limits: ZipSandboxLimits = {},
): ZipExtractionResult<TExt> {
  if (archiveBytes.byteLength === 0) {
    return {
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
      message: "Uploaded ZIP archive is empty (0 bytes).",
    };
  }

  const maxArchiveBytes = limits.maxArchiveBytes ?? DEFAULT_MAX_ARCHIVE_BYTES;
  if (archiveBytes.byteLength > maxArchiveBytes) {
    return {
      ok: false,
      errorCode: "PAYLOAD_TOO_LARGE",
      message: `ZIP archive exceeds maximum allowed size of ${maxArchiveBytes} bytes.`,
    };
  }

  // Verify PK\x03\x04 or PK\x05\x06 (empty zip) magic signature
  if (
    archiveBytes.byteLength < 4 ||
    archiveBytes[0] !== 0x50 ||
    archiveBytes[1] !== 0x4b
  ) {
    return {
      ok: false,
      errorCode: "CORRUPT_ZIP_ARCHIVE",
      message: "File does not have a valid PKZIP header signature.",
    };
  }

  const allowedSet = new Set<TExt>(allowedExtensions);
  const maxEntries = limits.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxRatio = limits.maxCompressionRatio ?? DEFAULT_MAX_COMPRESSION_RATIO;
  const maxUncompressed =
    limits.maxTotalUncompressedBytes ?? DEFAULT_MAX_TOTAL_UNCOMPRESSED_BYTES;

  let seenEntries = 0;
  let declaredUncompressedTotal = 0;
  let securityAbort: { errorCode: IngestionErrorCode; message: string } | null = null;
  const warnings: IngestionWarningCode[] = [];

  let unzippedMap: Record<string, Uint8Array>;
  try {
    unzippedMap = unzipSync(archiveBytes, {
      filter(file) {
        if (securityAbort !== null) {
          return false;
        }

        if (hasUnsafeArchivePath(file.name)) {
          securityAbort = {
            errorCode: "ZIP_PATH_TRAVERSAL",
            message: "Archive contains an unsafe relative or absolute file path.",
          };
          return false;
        }

        seenEntries += 1;
        if (seenEntries > maxEntries) {
          securityAbort = {
            errorCode: "ZIP_TOO_MANY_ENTRIES",
            message: `Archive exceeds maximum allowed entry count of ${maxEntries}.`,
          };
          return false;
        }

        const compressedSize = Math.max(1, file.size);
        const origSize = file.originalSize;
        if (origSize > 1024 && origSize / compressedSize > maxRatio) {
          securityAbort = {
            errorCode: "ZIP_BOMB_RATIO_EXCEEDED",
            message: `Archive entry compression ratio exceeds ${maxRatio}:1 safety threshold.`,
          };
          return false;
        }

        declaredUncompressedTotal += origSize;
        if (declaredUncompressedTotal > maxUncompressed) {
          securityAbort = {
            errorCode: "ZIP_UNCOMPRESSED_LIMIT_EXCEEDED",
            message: `Archive uncompressed total exceeds ${maxUncompressed} bytes.`,
          };
          return false;
        }

        if (isIgnorableOsMetadata(file.name)) {
          return false;
        }

        const ext = detectArchiveExtension(file.name, allowedSet);
        if (!ext) {
          if (!warnings.includes("SKIPPED_UNSUPPORTED_ARCHIVE_ENTRY")) {
            warnings.push("SKIPPED_UNSUPPORTED_ARCHIVE_ENTRY");
          }
          return false;
        }

        return true;
      },
    });
  } catch {
    return {
      ok: false,
      errorCode: "CORRUPT_ZIP_ARCHIVE",
      message: "Failed to decompress ZIP archive due to corrupted deflate stream.",
    };
  }

  if (securityAbort !== null) {
    const abortReason: { errorCode: IngestionErrorCode; message: string } = securityAbort;
    return {
      ok: false,
      errorCode: abortReason.errorCode,
      message: abortReason.message,
    };
  }

  let actualUncompressedTotal = 0;
  const entries: ExtractedArchiveEntry<TExt>[] = [];

  for (const [name, content] of Object.entries(unzippedMap)) {
    actualUncompressedTotal += content.byteLength;
    if (actualUncompressedTotal > maxUncompressed) {
      return {
        ok: false,
        errorCode: "ZIP_UNCOMPRESSED_LIMIT_EXCEEDED",
        message: `Decompressed archive bytes exceeded ${maxUncompressed} byte limit.`,
      };
    }

    const ext = detectArchiveExtension(name, allowedSet);
    if (ext) {
      const safeBasename = name.split(/[\\/]/).pop() ?? "entry";
      entries.push({
        entryName: safeBasename,
        extension: ext,
        bytes: content,
      });
    }
  }

  return {
    ok: true,
    entries,
    warnings,
  };
}

/**
 * Safely inspects and decompresses supported workout files (`.fit`, `.tcx`, `.gpx`) from a `.zip` archive.
 */
export function extractWorkoutZipEntries(
  archiveBytes: Uint8Array,
  limits: ZipSandboxLimits = {},
): ZipExtractionResult<"fit" | "tcx" | "gpx"> {
  return extractSafeZipEntries(archiveBytes, ["fit", "tcx", "gpx"], limits);
}
