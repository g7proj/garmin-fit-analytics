import { describe, expect, it } from "vitest";
import {
  extractIngestTokenFromHeaders,
  isHealthConnectTestPayload,
  MAX_HEALTH_CONNECT_ENTRIES,
  MAX_HEALTH_CONNECT_RAW_RECORDS,
  parseHealthConnectPayload,
} from "@/domain/ingestion/health-connect-parser";

describe("parseHealthConnectPayload", () => {
  it("decodes HC Webhook / Life Dashboard weight and body fat arrays and merges same-day entries", () => {
    const payload = {
      timestamp: "2026-12-06T08:00:00Z",
      weight: [
        { kg: 74.8, time: "2026-12-06T06:45:00Z" },
        { kg: 74.5, time: "2026-12-06T07:15:00Z" },
      ],
      body_fat: [{ percentage: 12.4, time: "2026-12-06T07:10:00Z" }],
    };

    const res = parseHealthConnectPayload(payload, "Europe/Rome");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0]).toEqual({
      calendar_date: null,
      measured_at: "2026-12-06T07:15:00.000Z",
      body_mass_kg: 74.5,
      body_fat_pct: 12.4,
      lean_body_mass_kg: null,
      bone_mass_kg: null,
      body_water_mass_kg: null,
      bmr_kcal: null,
    });
  });

  it("supports nested data wrappers and Android Health Connect SDK weight/percentage shapes", () => {
    const payload = {
      data: {
        weight: [
          {
            weight: { inKilograms: 75.15 },
            startTime: "2026-12-04T06:30:00Z",
          },
          {
            weight: { inGrams: 74_900 },
            time: "2026-12-05T06:30:00Z",
          },
          {
            weight: { inPounds: 165.35 },
            time: "2026-12-06T06:30:00Z",
          },
        ],
        bodyFat: [
          {
            percentage: { value: 13.1 },
            time: "2026-12-05T06:30:00Z",
          },
        ],
      },
    };

    const res = parseHealthConnectPayload(payload, "UTC");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entries).toHaveLength(3);
    expect(res.entries[0]?.body_mass_kg).toBe(75.15);
    expect(res.entries[1]?.body_mass_kg).toBe(74.9);
    expect(res.entries[1]?.body_fat_pct).toBe(13.1);
    expect(res.entries[2]?.body_mass_kg).toBe(75.0);
  });

  it("supports flat MacroDroid/Tasker payloads, lbs/grams conversion, and batch arrays", () => {
    const flatRes = parseHealthConnectPayload({
      calendar_date: "2026-12-06",
      weight_kg: "74.2",
      body_fat_pct: "12.2",
    });
    expect(flatRes.ok).toBe(true);
    if (flatRes.ok) {
      expect(flatRes.entries[0]).toEqual({
        calendar_date: "2026-12-06",
        measured_at: null,
        body_mass_kg: 74.2,
        body_fat_pct: 12.2,
        lean_body_mass_kg: null,
        bone_mass_kg: null,
        body_water_mass_kg: null,
        bmr_kcal: null,
      });
    }

    const batchRes = parseHealthConnectPayload({
      measurements: [
        { date: "2026-12-01", weightGrams: 74_600 },
        { date: "2026-12-02", lbs: 164.0, bodyFat: 12.5 },
        { date: "2026-12-03", weight: 74_300 },
      ],
    });
    expect(batchRes.ok).toBe(true);
    if (batchRes.ok) {
      expect(batchRes.entries).toHaveLength(3);
      expect(batchRes.entries[0]?.body_mass_kg).toBe(74.6);
      expect(batchRes.entries[1]?.body_mass_kg).toBe(74.39);
      expect(batchRes.entries[1]?.body_fat_pct).toBe(12.5);
      expect(batchRes.entries[2]?.body_mass_kg).toBe(74.3);
    }

    const topArrayRes = parseHealthConnectPayload([
      { weight: 74.0, time: 1_765_000_000 },
      { body_fat: 12.0, time: 1_765_000_600 },
    ]);
    expect(topArrayRes.ok).toBe(true);
    if (topArrayRes.ok) {
      expect(topArrayRes.entries).toHaveLength(1);
      expect(topArrayRes.entries[0]?.body_mass_kg).toBe(74.0);
      expect(topArrayRes.entries[0]?.body_fat_pct).toBe(12.0);
    }

    const dataArrayRes = parseHealthConnectPayload({
      timestamp: "2026-12-06T07:00:00Z",
      data: [{ kg: 73.8 }],
    });
    expect(dataArrayRes.ok).toBe(true);
    if (dataArrayRes.ok) {
      expect(dataArrayRes.entries[0]?.measured_at).toBe("2026-12-06T07:00:00.000Z");
      expect(dataArrayRes.entries[0]?.body_mass_kg).toBe(73.8);
    }
  });

  it("keeps latest timestamp values while preserving earlier fields on same day", () => {
    const res = parseHealthConnectPayload([
      { calendarDate: "2026-12-06", time: "2026-12-06T08:00:00Z", weight_kg: 74.1 },
      { calendarDate: "2026-12-06", time: "2026-12-06T07:00:00Z", body_fat: 12.1 },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0]?.body_mass_kg).toBe(74.1);
    expect(res.entries[0]?.body_fat_pct).toBe(12.1);
  });

  it("rejects empty payloads, implausible measurements, and oversized batches", () => {
    expect(parseHealthConnectPayload(null)).toMatchObject({
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
    });
    expect(parseHealthConnectPayload([])).toMatchObject({
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
    });
    expect(parseHealthConnectPayload({ weight_kg: 5, body_fat_pct: 95 })).toMatchObject({
      ok: false,
      errorCode: "NO_MEASUREMENTS_FOUND",
    });

    const oversizedDaily = Array.from({ length: MAX_HEALTH_CONNECT_ENTRIES + 1 }, (_, idx) => {
      const d = new Date(Date.UTC(2026, 0, 1 + idx));
      return {
        calendar_date: d.toISOString().slice(0, 10),
        weight_kg: 74.0,
      };
    });
    expect(parseHealthConnectPayload(oversizedDaily)).toMatchObject({
      ok: false,
      errorCode: "TOO_MANY_ENTRIES",
    });

    const oversizedRaw = Array.from({ length: MAX_HEALTH_CONNECT_RAW_RECORDS + 1 }, () => ({
      weight_kg: 74.0,
    }));
    expect(parseHealthConnectPayload(oversizedRaw)).toMatchObject({
      ok: false,
      errorCode: "TOO_MANY_ENTRIES",
    });
  });
});

describe("extractIngestTokenFromHeaders", () => {
  it("extracts valid Bearer or custom webhook tokens and rejects malformed ones", () => {
    const valid = "gfa_hc_0123456789abcdef0123456789abcdef";
    expect(extractIngestTokenFromHeaders(`Bearer ${valid}`, null)).toBe(valid);
    expect(extractIngestTokenFromHeaders(null, `  ${valid}  `)).toBe(valid);
    expect(extractIngestTokenFromHeaders("Bearer too-short", null)).toBeNull();
    expect(extractIngestTokenFromHeaders(null, "has spaces in token string")).toBeNull();
    expect(extractIngestTokenFromHeaders(null, null)).toBeNull();
  });
});

describe("isHealthConnectTestPayload and HC Webhook v1.9.34 compatibility", () => {
  it("identifies synthetic HC Webhook test payloads without misclassifying real syncs", () => {
    expect(
      isHealthConnectTestPayload({
        timestamp: "2026-12-06T13:11:03.081034+01:00",
        app_version: "1.9.34",
        test: true,
        weight: [{ kilograms: 75.5, time: "2026-12-05T08:30:00+01:00" }],
      }),
    ).toBe(true);

    expect(isHealthConnectTestPayload({ test: false, weight: [{ kilograms: 84.5 }] })).toBe(false);
    expect(isHealthConnectTestPayload({ weight: [{ kilograms: 84.5 }] })).toBe(false);
    expect(isHealthConnectTestPayload(null)).toBe(false);
    expect(isHealthConnectTestPayload([])).toBe(false);
  });

  it("decodes HC Webhook v1.9.34 real payload including lean mass, bone mass, water mass, and BMR", () => {
    const realV1934 = {
      timestamp: "2026-12-06T13:11:03.081034+01:00",
      app_version: "1.9.34",
      timezone: "Europe/Rome",
      weight: [{ kilograms: 84.3, time: "2026-12-06T07:45:00+01:00" }],
      body_fat: [{ percentage: 22.8, time: "2026-12-06T07:45:00+01:00" }],
      basal_metabolic_rate: [{ watts: 85.0, time: "2026-12-06T07:00:00+01:00" }],
      lean_body_mass: [{ kilograms: 65.1, time: "2026-12-06T07:45:00+01:00" }],
      body_water_mass: [{ kilograms: 44.0, time: "2026-12-06T07:45:00+01:00" }],
      bone_mass: [{ kilograms: 3.3, time: "2026-12-06T07:45:00+01:00" }],
    };

    expect(isHealthConnectTestPayload(realV1934)).toBe(false);
    const res = parseHealthConnectPayload(realV1934, "Europe/Rome");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entries).toEqual([
      {
        calendar_date: null,
        measured_at: "2026-12-06T06:45:00.000Z",
        body_mass_kg: 84.3,
        body_fat_pct: 22.8,
        lean_body_mass_kg: 65.1,
        bone_mass_kg: 3.3,
        body_water_mass_kg: 44.0,
        bmr_kcal: 1755,
      },
    ]);

    const directSdkRes = parseHealthConnectPayload({
      data: {
        leanBodyMass: [{ mass: { inKilograms: 62.5 }, time: "2026-12-06T06:30:00Z" }],
        boneMass: [{ mass: { inGrams: 3150 }, time: "2026-12-06T06:30:00Z" }],
        bodyWaterMass: [{ mass: { inPounds: 97.0 }, time: "2026-12-06T06:30:00Z" }],
        basalMetabolicRate: [
          { basalMetabolicRate: { inKilocaloriesPerDay: 1810 }, time: "2026-12-06T06:30:00Z" },
        ],
      },
    });
    expect(directSdkRes.ok).toBe(true);
    if (!directSdkRes.ok) return;
    expect(directSdkRes.entries[0]).toMatchObject({
      lean_body_mass_kg: 62.5,
      bone_mass_kg: 3.15,
      body_water_mass_kg: 44.0,
      bmr_kcal: 1810,
    });
  });
});
