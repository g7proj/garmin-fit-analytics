/**
 * Pure, stateless parser for Android Health Connect webhook payloads
 * (HC Webhook, Life Dashboard Companion, MacroDroid, Tasker, and SDK JSON).
 */

import { CalendarDateSchema } from "@/domain/biometrics/biometric-dto";
import { resolveLocalCalendarDate } from "@/domain/ingestion/workout-dto";

export const MAX_HEALTH_CONNECT_RAW_RECORDS = 2000;
export const MAX_HEALTH_CONNECT_ENTRIES = 200;
const LBS_TO_KG = 0.45359237;
const WATTS_TO_KCAL_PER_DAY = 86_400 / 4184;

export interface HealthConnectMeasurementEntry {
  readonly calendar_date: string | null;
  readonly measured_at: string | null;
  readonly body_mass_kg: number | null;
  readonly body_fat_pct: number | null;
  readonly lean_body_mass_kg: number | null;
  readonly bone_mass_kg: number | null;
  readonly body_water_mass_kg: number | null;
  readonly bmr_kcal: number | null;
}

export type HealthConnectParseResult =
  | {
      readonly ok: true;
      readonly entries: HealthConnectMeasurementEntry[];
    }
  | {
      readonly ok: false;
      readonly errorCode: "EMPTY_PAYLOAD" | "TOO_MANY_ENTRIES" | "NO_MEASUREMENTS_FOUND";
      readonly message: string;
    };

type MeasurementMode =
  | "both"
  | "weight"
  | "body_fat"
  | "lean_body_mass"
  | "bone_mass"
  | "body_water_mass"
  | "bmr";

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed.length === 0) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function boundRange(val: number | null, min: number, max: number, decimals: number): number | null {
  if (val === null || val < min || val > max) return null;
  return roundTo(val, decimals);
}

function parseIsoTimestamp(val: unknown): string | null {
  if (typeof val === "number" && Number.isFinite(val) && val > 0) {
    const ms = val < 100_000_000_000 ? val * 1000 : val;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === "string" && val.trim().length > 0) {
    const d = new Date(val.trim());
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function parseCalendarDate(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return CalendarDateSchema.safeParse(trimmed).success ? trimmed : null;
}

function pickFirstNumber(obj: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const num = asFiniteNumber(obj[key]);
    if (num !== null) return num;
  }
  return null;
}

function extractNestedMassKg(
  obj: Record<string, unknown>,
  nestedKey: string,
  minKg: number,
  maxKg: number,
  allowGenericWeight = false,
): number | null {
  const nested = asRecord(obj[nestedKey]);
  if (nested) {
    const inKg = asFiniteNumber(nested["inKilograms"] ?? nested["kilograms"] ?? nested["kg"]);
    if (inKg !== null) return boundRange(inKg, minKg, maxKg, 2);
    const inGrams = asFiniteNumber(nested["inGrams"] ?? nested["grams"]);
    if (inGrams !== null) return boundRange(inGrams / 1000, minKg, maxKg, 2);
    const inPounds = asFiniteNumber(nested["inPounds"] ?? nested["lbs"]);
    if (inPounds !== null) return boundRange(inPounds * LBS_TO_KG, minKg, maxKg, 2);
  }

  const directKg = pickFirstNumber(obj, ["kilograms", "kg", "inKilograms"]);
  if (directKg !== null) return boundRange(directKg, minKg, maxKg, 2);

  const directGrams = pickFirstNumber(obj, ["grams", "inGrams"]);
  if (directGrams !== null) return boundRange(directGrams / 1000, minKg, maxKg, 2);

  const directLbs = pickFirstNumber(obj, ["lbs", "inPounds"]);
  if (directLbs !== null) return boundRange(directLbs * LBS_TO_KG, minKg, maxKg, 2);

  if (allowGenericWeight) {
    const genericVal = asFiniteNumber(obj["weight"] ?? obj["value"]);
    if (genericVal !== null) {
      return boundRange(genericVal > 1000 ? genericVal / 1000 : genericVal, minKg, maxKg, 2);
    }
  }
  return null;
}

function extractMassKg(obj: Record<string, unknown>): number | null {
  const explicitKg = pickFirstNumber(obj, ["body_mass_kg", "weight_kg", "weightKg"]);
  if (explicitKg !== null) return boundRange(explicitKg, 20, 300, 2);

  const explicitGrams = pickFirstNumber(obj, ["weight_grams", "weightGrams"]);
  if (explicitGrams !== null) return boundRange(explicitGrams / 1000, 20, 300, 2);

  const explicitLbs = asFiniteNumber(obj["weight_lbs"]);
  if (explicitLbs !== null) return boundRange(explicitLbs * LBS_TO_KG, 20, 300, 2);

  return extractNestedMassKg(obj, "weight", 20, 300, true);
}

function extractBodyFatPct(obj: Record<string, unknown>): number | null {
  const nestedPct = asRecord(obj["percentage"]);
  if (nestedPct) {
    const pct = boundRange(asFiniteNumber(nestedPct["value"]), 1, 75, 1);
    if (pct !== null) return pct;
  }

  return boundRange(
    pickFirstNumber(obj, [
      "body_fat_pct",
      "body_fat_percentage",
      "bodyFatPercentage",
      "body_fat",
      "bodyFat",
      "percentage",
      "percent",
    ]),
    1,
    75,
    1,
  );
}

function extractBmrKcal(obj: Record<string, unknown>, allowGenericFields: boolean): number | null {
  const nested = asRecord(obj["basalMetabolicRate"]);
  if (nested) {
    const inKcal = asFiniteNumber(nested["inKilocaloriesPerDay"] ?? nested["kilocaloriesPerDay"]);
    if (inKcal !== null) return boundRange(Math.round(inKcal), 500, 6000, 0);
    const inWatts = asFiniteNumber(nested["inWatts"] ?? nested["watts"]);
    if (inWatts !== null) {
      return boundRange(Math.round(inWatts * WATTS_TO_KCAL_PER_DAY), 500, 6000, 0);
    }
  }

  const flatKcal = pickFirstNumber(obj, [
    "bmr_kcal",
    "bmrKcal",
    ...(allowGenericFields
      ? ["kilocaloriesPerDay", "kcal_per_day", "kcal", "inKilocaloriesPerDay"]
      : []),
  ]);
  if (flatKcal !== null) return boundRange(Math.round(flatKcal), 500, 6000, 0);

  const flatWatts = pickFirstNumber(obj, [
    "bmr_watts",
    "bmrWatts",
    ...(allowGenericFields ? ["watts", "inWatts"] : []),
  ]);
  if (flatWatts !== null) {
    return boundRange(Math.round(flatWatts * WATTS_TO_KCAL_PER_DAY), 500, 6000, 0);
  }
  return null;
}

function extractEntryFromRecord(
  obj: Record<string, unknown>,
  fallbackTimestamp: string | null,
  mode: MeasurementMode,
): HealthConnectMeasurementEntry | null {
  const explicitDate = parseCalendarDate(
    obj["calendar_date"] ?? obj["calendarDate"] ?? obj["date"],
  );
  const measuredAt =
    parseIsoTimestamp(
      obj["time"] ?? obj["startTime"] ?? obj["measured_at"] ?? obj["timestamp"],
    ) ?? fallbackTimestamp;

  let massKg: number | null = null;
  let fatPct: number | null = null;
  let leanMassKg: number | null = null;
  let boneMassKg: number | null = null;
  let waterMassKg: number | null = null;
  let bmrKcal: number | null = null;

  if (mode === "weight") {
    massKg = extractMassKg(obj);
  } else if (mode === "body_fat") {
    fatPct = extractBodyFatPct(obj) ?? boundRange(asFiniteNumber(obj["value"]), 1, 75, 1);
  } else if (mode === "lean_body_mass") {
    leanMassKg =
      boundRange(pickFirstNumber(obj, ["lean_body_mass_kg", "leanBodyMassKg"]), 10, 250, 2) ??
      extractNestedMassKg(obj, "mass", 10, 250);
  } else if (mode === "bone_mass") {
    boneMassKg =
      boundRange(pickFirstNumber(obj, ["bone_mass_kg", "boneMassKg"]), 0.5, 20, 2) ??
      extractNestedMassKg(obj, "mass", 0.5, 20);
  } else if (mode === "body_water_mass") {
    waterMassKg =
      boundRange(pickFirstNumber(obj, ["body_water_mass_kg", "bodyWaterMassKg"]), 5, 200, 2) ??
      extractNestedMassKg(obj, "mass", 5, 200);
  } else if (mode === "bmr") {
    bmrKcal = extractBmrKcal(obj, true);
  } else {
    massKg = extractMassKg(obj);
    fatPct = extractBodyFatPct(obj);
    leanMassKg = boundRange(
      pickFirstNumber(obj, ["lean_body_mass_kg", "leanBodyMassKg"]),
      10,
      250,
      2,
    );
    boneMassKg = boundRange(
      pickFirstNumber(obj, ["bone_mass_kg", "boneMassKg"]),
      0.5,
      20,
      2,
    );
    waterMassKg = boundRange(
      pickFirstNumber(obj, ["body_water_mass_kg", "bodyWaterMassKg"]),
      5,
      200,
      2,
    );
    bmrKcal = extractBmrKcal(obj, false);
  }

  if (
    massKg === null &&
    fatPct === null &&
    leanMassKg === null &&
    boneMassKg === null &&
    waterMassKg === null &&
    bmrKcal === null
  ) {
    return null;
  }

  return {
    calendar_date: explicitDate,
    measured_at: measuredAt,
    body_mass_kg: massKg,
    body_fat_pct: fatPct,
    lean_body_mass_kg: leanMassKg,
    bone_mass_kg: boneMassKg,
    body_water_mass_kg: waterMassKg,
    bmr_kcal: bmrKcal,
  };
}

interface CandidateItem {
  readonly record: Record<string, unknown>;
  readonly mode: MeasurementMode;
  readonly fallbackTimestamp: string | null;
}

const ARRAY_MODE_MAP: readonly { keys: readonly string[]; mode: MeasurementMode }[] = [
  { keys: ["measurements", "records"], mode: "both" },
  { keys: ["weight"], mode: "weight" },
  { keys: ["body_fat", "bodyFat", "body_fat_percentage"], mode: "body_fat" },
  { keys: ["lean_body_mass", "leanBodyMass"], mode: "lean_body_mass" },
  { keys: ["bone_mass", "boneMass"], mode: "bone_mass" },
  { keys: ["body_water_mass", "bodyWaterMass"], mode: "body_water_mass" },
  { keys: ["basal_metabolic_rate", "basalMetabolicRate", "bmr"], mode: "bmr" },
];

function collectCandidateItems(payload: unknown): CandidateItem[] {
  if (Array.isArray(payload)) {
    return payload
      .map(asRecord)
      .filter((r): r is Record<string, unknown> => r !== null)
      .map((record) => ({ record, mode: "both", fallbackTimestamp: null }));
  }

  const root = asRecord(payload);
  if (!root) return [];

  const rootTs = parseIsoTimestamp(root["timestamp"] ?? root["time"]);
  const container = asRecord(root["data"]) ?? root;
  const items: CandidateItem[] = [];

  if (Array.isArray(root["data"])) {
    for (const item of root["data"]) {
      const rec = asRecord(item);
      if (rec) items.push({ record: rec, mode: "both", fallbackTimestamp: rootTs });
    }
  }

  for (const mapping of ARRAY_MODE_MAP) {
    for (const key of mapping.keys) {
      const list = container[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const rec = asRecord(item);
        if (rec) items.push({ record: rec, mode: mapping.mode, fallbackTimestamp: rootTs });
      }
    }
  }

  if (items.length === 0) {
    items.push({ record: container, mode: "both", fallbackTimestamp: rootTs });
  }

  return items;
}

/**
 * Returns true when an incoming webhook payload is a synthetic test ping
 * (e.g. HC Webhook `{"test": true, ...}`), so endpoints can verify auth
 * without persisting fake test measurements.
 */
export function isHealthConnectTestPayload(payload: unknown): boolean {
  return asRecord(payload)?.["test"] === true;
}

function mergeMeasurementEntries(
  primary: HealthConnectMeasurementEntry,
  secondary: HealthConnectMeasurementEntry,
): HealthConnectMeasurementEntry {
  return {
    calendar_date: primary.calendar_date ?? secondary.calendar_date,
    measured_at: primary.measured_at ?? secondary.measured_at,
    body_mass_kg: primary.body_mass_kg ?? secondary.body_mass_kg,
    body_fat_pct: primary.body_fat_pct ?? secondary.body_fat_pct,
    lean_body_mass_kg: primary.lean_body_mass_kg ?? secondary.lean_body_mass_kg,
    bone_mass_kg: primary.bone_mass_kg ?? secondary.bone_mass_kg,
    body_water_mass_kg: primary.body_water_mass_kg ?? secondary.body_water_mass_kg,
    bmr_kcal: primary.bmr_kcal ?? secondary.bmr_kcal,
  };
}

/**
 * Parses and validates Android Health Connect webhook JSON payloads into normalized
 * body composition measurements, deduplicating multiple same-day readings by
 * keeping the latest timestamp while merging distinct metrics for that day.
 */
export function parseHealthConnectPayload(
  payload: unknown,
  defaultTimezone = "UTC",
): HealthConnectParseResult {
  if (payload === null || payload === undefined) {
    return {
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
      message: "Health Connect payload is empty.",
    };
  }

  const candidates = collectCandidateItems(payload);
  if (candidates.length === 0) {
    return {
      ok: false,
      errorCode: "EMPTY_PAYLOAD",
      message: "Health Connect payload contains no measurement objects.",
    };
  }

  if (candidates.length > MAX_HEALTH_CONNECT_RAW_RECORDS) {
    return {
      ok: false,
      errorCode: "TOO_MANY_ENTRIES",
      message: `Payload exceeds maximum of ${MAX_HEALTH_CONNECT_RAW_RECORDS} raw records per request.`,
    };
  }

  interface GroupedEntry {
    entry: HealthConnectMeasurementEntry;
    tsMs: number;
  }

  const groupedByDay = new Map<string, GroupedEntry>();

  for (const candidate of candidates) {
    const parsed = extractEntryFromRecord(
      candidate.record,
      candidate.fallbackTimestamp,
      candidate.mode,
    );
    if (!parsed) continue;

    const dedupeKey =
      parsed.calendar_date ??
      (parsed.measured_at
        ? resolveLocalCalendarDate(parsed.measured_at, defaultTimezone).localDate
        : "__today__");
    const tsMs = parsed.measured_at ? Date.parse(parsed.measured_at) : 0;

    const existing = groupedByDay.get(dedupeKey);
    if (!existing) {
      groupedByDay.set(dedupeKey, { entry: parsed, tsMs });
      continue;
    }

    if (tsMs >= existing.tsMs) {
      groupedByDay.set(dedupeKey, {
        tsMs,
        entry: mergeMeasurementEntries(parsed, existing.entry),
      });
    } else {
      groupedByDay.set(dedupeKey, {
        tsMs: existing.tsMs,
        entry: mergeMeasurementEntries(existing.entry, parsed),
      });
    }
  }

  const entries = [...groupedByDay.values()].map((g) => g.entry);
  if (entries.length === 0) {
    return {
      ok: false,
      errorCode: "NO_MEASUREMENTS_FOUND",
      message: "No plausible body composition measurements found.",
    };
  }

  if (entries.length > MAX_HEALTH_CONNECT_ENTRIES) {
    return {
      ok: false,
      errorCode: "TOO_MANY_ENTRIES",
      message: `Payload exceeds maximum of ${MAX_HEALTH_CONNECT_ENTRIES} daily entries per request.`,
    };
  }

  return { ok: true, entries };
}

/**
 * Extracts a personal ingest token from `Authorization: Bearer <token>` or a custom
 * webhook token header, enforcing printable ASCII and length bounds (24-128 chars).
 */
export function extractIngestTokenFromHeaders(
  authHeader: string | null,
  customTokenHeader: string | null,
): string | null {
  let candidate: string | null = null;

  if (authHeader) {
    const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
    if (match?.[1]) {
      candidate = match[1].trim();
    }
  }

  if (!candidate && customTokenHeader) {
    candidate = customTokenHeader.trim();
  }

  if (!candidate || !/^[\x21-\x7E]{24,128}$/.test(candidate)) {
    return null;
  }
  return candidate;
}
