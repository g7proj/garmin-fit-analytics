/**
 * Pure, stateless parser for Android Health Connect webhook payloads
 * (HC Webhook, Life Dashboard Companion, MacroDroid, Tasker, and SDK JSON).
 */

import { CalendarDateSchema } from "@/domain/biometrics/biometric-dto";
import { resolveLocalCalendarDate } from "@/domain/ingestion/workout-dto";

export const MAX_HEALTH_CONNECT_ENTRIES = 200;
const LBS_TO_KG = 0.45359237;

export interface HealthConnectMeasurementEntry {
  readonly calendar_date: string | null;
  readonly measured_at: string | null;
  readonly body_mass_kg: number | null;
  readonly body_fat_pct: number | null;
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

function boundMassKg(kg: number | null): number | null {
  if (kg === null || kg < 20 || kg > 300) return null;
  return roundTo(kg, 2);
}

function boundBodyFatPct(pct: number | null): number | null {
  if (pct === null || pct < 1 || pct > 75) return null;
  return roundTo(pct, 1);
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

function extractMassKgFromRecord(obj: Record<string, unknown>): number | null {
  const nestedWeight = asRecord(obj["weight"]);
  if (nestedWeight) {
    const inKg = asFiniteNumber(nestedWeight["inKilograms"] ?? nestedWeight["kg"]);
    if (inKg !== null) return boundMassKg(inKg);
    const inGrams = asFiniteNumber(nestedWeight["inGrams"] ?? nestedWeight["grams"]);
    if (inGrams !== null) return boundMassKg(inGrams / 1000);
    const inPounds = asFiniteNumber(nestedWeight["inPounds"] ?? nestedWeight["lbs"]);
    if (inPounds !== null) return boundMassKg(inPounds * LBS_TO_KG);
  }

  const kgDirect = asFiniteNumber(
    obj["body_mass_kg"] ??
      obj["weight_kg"] ??
      obj["weightKg"] ??
      obj["kilograms"] ??
      obj["kg"] ??
      obj["inKilograms"],
  );
  if (kgDirect !== null) return boundMassKg(kgDirect);

  const gramsDirect = asFiniteNumber(obj["weight_grams"] ?? obj["weightGrams"] ?? obj["inGrams"]);
  if (gramsDirect !== null) return boundMassKg(gramsDirect / 1000);

  const lbsDirect = asFiniteNumber(obj["weight_lbs"] ?? obj["lbs"] ?? obj["inPounds"]);
  if (lbsDirect !== null) return boundMassKg(lbsDirect * LBS_TO_KG);

  const genericVal = asFiniteNumber(obj["weight"] ?? obj["value"]);
  if (genericVal !== null) {
    return boundMassKg(genericVal > 1000 ? genericVal / 1000 : genericVal);
  }
  return null;
}

function extractBodyFatPctFromRecord(obj: Record<string, unknown>): number | null {
  const nestedPct = asRecord(obj["percentage"]);
  if (nestedPct) {
    const pct = boundBodyFatPct(asFiniteNumber(nestedPct["value"]));
    if (pct !== null) return pct;
  }

  return boundBodyFatPct(
    asFiniteNumber(
      obj["body_fat_pct"] ??
        obj["body_fat_percentage"] ??
        obj["bodyFatPercentage"] ??
        obj["body_fat"] ??
        obj["bodyFat"] ??
        obj["percentage"] ??
        obj["percent"],
    ),
  );
}

function extractEntryFromRecord(
  obj: Record<string, unknown>,
  fallbackTimestamp: string | null,
  mode: "both" | "weight" | "body_fat",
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

  if (mode === "weight") {
    massKg = extractMassKgFromRecord(obj);
  } else if (mode === "body_fat") {
    fatPct =
      extractBodyFatPctFromRecord(obj) ?? boundBodyFatPct(asFiniteNumber(obj["value"]));
  } else {
    massKg = extractMassKgFromRecord(obj);
    fatPct = extractBodyFatPctFromRecord(obj);
  }

  if (massKg === null && fatPct === null) return null;

  return {
    calendar_date: explicitDate,
    measured_at: measuredAt,
    body_mass_kg: massKg,
    body_fat_pct: fatPct,
  };
}

interface CandidateItem {
  readonly record: Record<string, unknown>;
  readonly mode: "both" | "weight" | "body_fat";
  readonly fallbackTimestamp: string | null;
}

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

  for (const listKey of ["measurements", "records"] as const) {
    const list = container[listKey];
    if (Array.isArray(list)) {
      for (const item of list) {
        const rec = asRecord(item);
        if (rec) items.push({ record: rec, mode: "both", fallbackTimestamp: rootTs });
      }
    }
  }

  const weightList = container["weight"];
  if (Array.isArray(weightList)) {
    for (const item of weightList) {
      const rec = asRecord(item);
      if (rec) items.push({ record: rec, mode: "weight", fallbackTimestamp: rootTs });
    }
  }

  for (const fatKey of ["body_fat", "bodyFat", "body_fat_percentage"] as const) {
    const fatList = container[fatKey];
    if (Array.isArray(fatList)) {
      for (const item of fatList) {
        const rec = asRecord(item);
        if (rec) items.push({ record: rec, mode: "body_fat", fallbackTimestamp: rootTs });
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

/**
 * Parses and validates Android Health Connect webhook JSON payloads into normalized
 * weight and body fat measurements, deduplicating multiple same-day readings by
 * keeping the latest timestamp while merging weight + body fat for that day.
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

  if (candidates.length > MAX_HEALTH_CONNECT_ENTRIES) {
    return {
      ok: false,
      errorCode: "TOO_MANY_ENTRIES",
      message: `Payload exceeds maximum of ${MAX_HEALTH_CONNECT_ENTRIES} measurements per request.`,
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
        entry: {
          calendar_date: parsed.calendar_date ?? existing.entry.calendar_date,
          measured_at: parsed.measured_at ?? existing.entry.measured_at,
          body_mass_kg: parsed.body_mass_kg ?? existing.entry.body_mass_kg,
          body_fat_pct: parsed.body_fat_pct ?? existing.entry.body_fat_pct,
        },
      });
    } else {
      groupedByDay.set(dedupeKey, {
        tsMs: existing.tsMs,
        entry: {
          calendar_date: existing.entry.calendar_date ?? parsed.calendar_date,
          measured_at: existing.entry.measured_at ?? parsed.measured_at,
          body_mass_kg: existing.entry.body_mass_kg ?? parsed.body_mass_kg,
          body_fat_pct: existing.entry.body_fat_pct ?? parsed.body_fat_pct,
        },
      });
    }
  }

  const entries = [...groupedByDay.values()].map((g) => g.entry);
  if (entries.length === 0) {
    return {
      ok: false,
      errorCode: "NO_MEASUREMENTS_FOUND",
      message: "No plausible body mass (20-300 kg) or body fat (1-75%) measurements found.",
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
