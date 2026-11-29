import { describe, expect, it } from "vitest";
import {
  camelToSnakeCase,
  mapGarminSportToCategory,
  normalizeGarminExercise,
} from "@/domain/ingestion/exercise-normalizer";
import {
  computeHrZoneSecondsFromStream,
  decodeGooglePolyline,
  downsampleEvenly,
  encodeGooglePolyline,
  haversineDistanceMeters,
} from "@/domain/ingestion/polyline";
import {
  resolveLocalCalendarDate,
  sanitizeHeartRateBpm,
} from "@/domain/ingestion/workout-dto";
import { hasUnsafeArchivePath } from "@/domain/ingestion/zip-extractor";

describe("Google Polyline, Downsampling, Haversine & HR Zone Utilities", () => {
  it("matches the official Google Encoded Polyline specification test vector", () => {
    const encoded = encodeGooglePolyline([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
    expect(encoded).toBe("_p~iF~ps|U_ulLnnqC_mqNvxq`@");
    const decoded = decodeGooglePolyline(encoded ?? "");
    expect(decoded).toHaveLength(3);
    expect(decoded[0]?.[0]).toBeCloseTo(38.5, 4);
    expect(decoded[0]?.[1]).toBeCloseTo(-120.2, 4);
    expect(decodeGooglePolyline("")).toEqual([]);
  });

  it("returns null when fewer than 2 valid coordinates exist and downsamples large tracks", () => {
    expect(encodeGooglePolyline([[45.0, 9.0]])).toBeNull();
    expect(
      encodeGooglePolyline([
        [95.0, 9.0],
        [45.0, 190.0],
      ]),
    ).toBeNull();

    const many = Array.from({ length: 1200 }, (_, i) => i);
    const sampled = downsampleEvenly(many, 100);
    expect(sampled).toHaveLength(100);
    expect(sampled[0]).toBe(0);
    expect(sampled[99]).toBe(1199);
  });

  it("computes Haversine distance accurately (~111.19 km per degree of latitude)", () => {
    const dist = haversineDistanceMeters([0, 0], [1, 0]);
    expect(dist).toBeGreaterThan(111_000);
    expect(dist).toBeLessThan(111_400);
  });

  it("buckets 5-zone HR durations and caps timer pause gaps at 30 seconds", () => {
    const offsets = [0, 10, 20, 30, 40, 50, 250]; // 200s pause between 50 and 250!
    const hrs = [100, 105, 125, 145, 165, 185, 185]; // maxHr = 200 -> 52%, 62%, 72%, 82%, 92%
    const zones = computeHrZoneSecondsFromStream(offsets, hrs, 200);

    expect(zones).toEqual({
      z1: 10,
      z2: 10,
      z3: 10,
      z4: 10,
      z5: 40, // 10s + capped 30s (not 200s!)
    });

    expect(computeHrZoneSecondsFromStream([0], [140], 200)).toEqual({
      z1: 0,
      z2: 0,
      z3: 0,
      z4: 0,
      z5: 0,
    });
  });
});

describe("Exercise & Sport Category Normalization", () => {
  it("normalizes Garmin camelCase and numeric exercise categories/subtypes into snake_case slugs", () => {
    expect(camelToSnakeCase("barbellHangPowerClean")).toBe("barbell_hang_power_clean");

    const byNumeric = normalizeGarminExercise(18, 5); // 18 = olympicLift, 5 = cleanAndJerk
    expect(byNumeric.isOlympicLift).toBe(true);
    expect(byNumeric.exerciseSlug).toBe("clean_and_jerk");

    const byString = normalizeGarminExercise("squat", "barbellBackSquat");
    expect(byString.isOlympicLift).toBe(false);
    expect(byString.exerciseSlug).toBe("barbell_back_squat");
    expect(byString.categoryId).not.toBeNull();

    const unknown = normalizeGarminExercise(undefined, undefined);
    expect(unknown.exerciseSlug).toBe("unknown_exercise");
  });

  it("maps all hybrid sport categories deterministically", () => {
    expect(mapGarminSportToCategory("training", "strength_training", true, true)).toBe(
      "olympic_lifting",
    );
    expect(mapGarminSportToCategory("training", "strength_training", false, true)).toBe(
      "strength",
    );
    expect(mapGarminSportToCategory("running", "trail")).toBe("running");
    expect(mapGarminSportToCategory("cycling", "indoor_cycling")).toBe("cycling");
    expect(mapGarminSportToCategory("swimming", "lap_swimming")).toBe("swimming");
    expect(mapGarminSportToCategory("rowing", "indoor_rowing")).toBe("rowing");
    expect(mapGarminSportToCategory("training", "yoga")).toBe("mobility");
    expect(mapGarminSportToCategory("multisport", "hiit")).toBe("hybrid");
    expect(mapGarminSportToCategory("fitness_equipment", "cardio_training")).toBe("cardio");
    expect(mapGarminSportToCategory("mountaineering", "generic")).toBe("other");
  });
});

describe("Timezone Attribution, Heart Rate Sanitizer & Archive Path Guard", () => {
  it("resolves local calendar dates across timezones and falls back to UTC on invalid IANA strings", () => {
    // 2026-11-29T01:30:00Z is still 2026-11-28 in America/New_York (UTC-5)!
    const ny = resolveLocalCalendarDate("2026-11-29T01:30:00.000Z", "America/New_York");
    expect(ny).toEqual({
      localDate: "2026-11-28",
      resolvedTimezone: "America/New_York",
    });

    const fallback = resolveLocalCalendarDate("2026-11-29T01:30:00.000Z", "Invalid/Zone");
    expect(fallback).toEqual({
      localDate: "2026-11-29",
      resolvedTimezone: "UTC",
    });
  });

  it("rejects out-of-range heart rates and unsafe archive paths", () => {
    expect(sanitizeHeartRateBpm(undefined)).toBeNull();
    expect(sanitizeHeartRateBpm(12)).toBeNull();
    expect(sanitizeHeartRateBpm(250, 245)).toBeNull();
    expect(sanitizeHeartRateBpm(250, 255)).toBe(250);

    expect(hasUnsafeArchivePath("../secret.fit")).toBe(true);
    expect(hasUnsafeArchivePath("nested/../../etc/passwd")).toBe(true);
    expect(hasUnsafeArchivePath("/etc/passwd.fit")).toBe(true);
    expect(hasUnsafeArchivePath("\\windows\\system32.fit")).toBe(true);
    expect(hasUnsafeArchivePath("C:\\Users\\evil.fit")).toBe(true);
    expect(hasUnsafeArchivePath("GARMIN/Activity/2026-11-29-run.fit")).toBe(false);
  });
});
