/**
 * Pure binary & archive header verification utilities (Layer 1: Ingestion Engine).
 * Zero dependency on HTTP frameworks, filesystem, or database clients.
 */

export const GARMIN_FIT_EPOCH_OFFSET_SEC = 631_065_600;
export const GARMIN_SEMICIRCLE_TO_DEG = 180 / 2_147_483_648;

export interface FitHeaderInspection {
  readonly isValid: boolean;
  readonly headerSize: 12 | 14 | null;
  readonly protocolVersion: number | null;
  readonly profileVersion: number | null;
  readonly dataSizeBytes: number | null;
  readonly errorCode:
    | "EMPTY_PAYLOAD"
    | "PAYLOAD_TOO_SHORT"
    | "INVALID_HEADER_SIZE"
    | "INVALID_FIT_SIGNATURE"
    | "HEADER_CRC_MISMATCH"
    | null;
}

const CRC_TABLE = new Uint16Array([
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
]);

/**
 * Computes the Garmin FIT CRC-16 checksum over a byte slice.
 */
export function computeFitCrc16(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0;
  const slice = bytes.subarray(start, end);
  for (const byte of slice) {
    let tmp = Number(CRC_TABLE[crc & 0x0f]);
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ Number(CRC_TABLE[byte & 0x0f]);

    tmp = Number(CRC_TABLE[crc & 0x0f]);
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ Number(CRC_TABLE[(byte >> 4) & 0x0f]);
  }
  return crc & 0xffff;
}

/**
 * Validates the magic header bytes and optional 14-byte header CRC-16 of an untrusted `.fit` payload
 * prior to invoking full message decoding (OWASP binary hardening rule).
 */
export function inspectFitHeader(bytes: Uint8Array): FitHeaderInspection {
  if (bytes.byteLength === 0) {
    return {
      isValid: false,
      headerSize: null,
      protocolVersion: null,
      profileVersion: null,
      dataSizeBytes: null,
      errorCode: "EMPTY_PAYLOAD",
    };
  }

  if (bytes.byteLength < 12) {
    return {
      isValid: false,
      headerSize: null,
      protocolVersion: null,
      profileVersion: null,
      dataSizeBytes: null,
      errorCode: "PAYLOAD_TOO_SHORT",
    };
  }

  const rawHeaderSize = bytes[0];
  if (rawHeaderSize !== 12 && rawHeaderSize !== 14) {
    return {
      isValid: false,
      headerSize: null,
      protocolVersion: null,
      profileVersion: null,
      dataSizeBytes: null,
      errorCode: "INVALID_HEADER_SIZE",
    };
  }

  if (bytes.byteLength < rawHeaderSize) {
    return {
      isValid: false,
      headerSize: rawHeaderSize,
      protocolVersion: null,
      profileVersion: null,
      dataSizeBytes: null,
      errorCode: "PAYLOAD_TOO_SHORT",
    };
  }

  const sig0 = bytes[8];
  const sig1 = bytes[9];
  const sig2 = bytes[10];
  const sig3 = bytes[11];
  const isDotFit = sig0 === 0x2e && sig1 === 0x46 && sig2 === 0x49 && sig3 === 0x54; // ".FIT"

  if (!isDotFit) {
    return {
      isValid: false,
      headerSize: rawHeaderSize,
      protocolVersion: null,
      profileVersion: null,
      dataSizeBytes: null,
      errorCode: "INVALID_FIT_SIGNATURE",
    };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const protocolVersion = view.getUint8(1);
  const profileVersion = view.getUint16(2, true);
  const dataSizeBytes = view.getUint32(4, true);

  if (rawHeaderSize === 14) {
    const expectedHeaderCrc = view.getUint16(12, true);
    if (expectedHeaderCrc !== 0x0000) {
      const computedHeaderCrc = computeFitCrc16(bytes, 0, 12);
      if (computedHeaderCrc !== expectedHeaderCrc) {
        return {
          isValid: false,
          headerSize: rawHeaderSize,
          protocolVersion,
          profileVersion,
          dataSizeBytes,
          errorCode: "HEADER_CRC_MISMATCH",
        };
      }
    }
  }

  return {
    isValid: true,
    headerSize: rawHeaderSize,
    protocolVersion,
    profileVersion,
    dataSizeBytes,
    errorCode: null,
  };
}

/**
 * Converts a Garmin FIT timestamp (seconds since 1989-12-31T00:00:00Z) into a UTC ISO-8601 string.
 */
export function fitTimestampToUtcIso(fitTimestampSec: number): string {
  const unixMs = (fitTimestampSec + GARMIN_FIT_EPOCH_OFFSET_SEC) * 1000;
  return new Date(unixMs).toISOString();
}

/**
 * Converts Garmin 32-bit signed semicircle coordinates into WGS84 decimal degrees.
 */
export function semicirclesToDegrees(semicircles: number): number {
  return Number((semicircles * GARMIN_SEMICIRCLE_TO_DEG).toFixed(7));
}
