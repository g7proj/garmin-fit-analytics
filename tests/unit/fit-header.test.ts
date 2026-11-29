import { describe, expect, it } from "vitest";
import {
  computeFitCrc16,
  fitTimestampToUtcIso,
  inspectFitHeader,
  semicirclesToDegrees,
} from "@/domain/ingestion/fit-header";

function buildValid14ByteFitHeader(dataSize = 1024, includeCrc = true): Uint8Array {
  const header = new Uint8Array(14);
  const view = new DataView(header.buffer);
  view.setUint8(0, 14); // header size
  view.setUint8(1, 0x20); // protocol 2.0
  view.setUint16(2, 2115, true); // profile version
  view.setUint32(4, dataSize, true);
  header.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT"
  if (includeCrc) {
    const crc = computeFitCrc16(header, 0, 12);
    view.setUint16(12, crc, true);
  }
  return header;
}

describe("inspectFitHeader", () => {
  it("accepts a valid 14-byte FIT header with matching CRC-16", () => {
    const header = buildValid14ByteFitHeader(4096, true);
    expect(computeFitCrc16(header)).toBe(0);
    const result = inspectFitHeader(header);

    expect(result).toEqual({
      isValid: true,
      headerSize: 14,
      protocolVersion: 0x20,
      profileVersion: 2115,
      dataSizeBytes: 4096,
      errorCode: null,
    });
  });

  it("accepts a 14-byte FIT header when optional header CRC is zeroed", () => {
    const header = buildValid14ByteFitHeader(512, false);
    const result = inspectFitHeader(header);

    expect(result.isValid).toBe(true);
    expect(result.headerSize).toBe(14);
  });

  it("accepts a valid legacy 12-byte FIT header", () => {
    const header14 = buildValid14ByteFitHeader(256, false);
    const header12 = header14.slice(0, 12);
    header12[0] = 12;

    const result = inspectFitHeader(header12);
    expect(result.isValid).toBe(true);
    expect(result.headerSize).toBe(12);
    expect(result.dataSizeBytes).toBe(256);
  });

  it("rejects empty payloads, truncated buffers, bad sizes, bad magic bytes, and corrupt CRCs", () => {
    expect(inspectFitHeader(new Uint8Array(0)).errorCode).toBe("EMPTY_PAYLOAD");
    expect(inspectFitHeader(new Uint8Array(6)).errorCode).toBe("PAYLOAD_TOO_SHORT");

    const truncated14 = new Uint8Array(13);
    truncated14[0] = 14;
    expect(inspectFitHeader(truncated14).errorCode).toBe("PAYLOAD_TOO_SHORT");

    const invalidSize = buildValid14ByteFitHeader();
    invalidSize[0] = 16;
    expect(inspectFitHeader(invalidSize).errorCode).toBe("INVALID_HEADER_SIZE");

    const invalidSig = buildValid14ByteFitHeader();
    invalidSig[8] = 0x58; // "XFIT"
    expect(inspectFitHeader(invalidSig).errorCode).toBe("INVALID_FIT_SIGNATURE");

    const corruptCrc = buildValid14ByteFitHeader(1024, true);
    corruptCrc[12] = (corruptCrc[12] ?? 0) ^ 0xff;
    expect(inspectFitHeader(corruptCrc).errorCode).toBe("HEADER_CRC_MISMATCH");
  });
});

describe("FIT coordinate and epoch conversions", () => {
  it("converts Garmin FIT epoch 0 to 1989-12-31T00:00:00.000Z", () => {
    expect(fitTimestampToUtcIso(0)).toBe("1989-12-31T00:00:00.000Z");
  });

  it("converts Garmin semicircles deterministically to WGS84 degrees", () => {
    // 2^30 semicircles = +90.0 degrees
    expect(semicirclesToDegrees(1_073_741_824)).toBe(90);
    expect(semicirclesToDegrees(-1_073_741_824)).toBe(-90);
  });
});
