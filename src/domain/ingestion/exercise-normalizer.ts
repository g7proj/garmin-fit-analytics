/**
 * Canonical Garmin FIT Exercise Category & Sport Category normalization.
 * Maps Garmin `Profile.types` camelCase exercise identifiers into deterministic `snake_case` slugs.
 */

import { Profile } from "@garmin/fitsdk";
import type { SportCategory } from "@/domain/types/common";

export interface NormalizedExercise {
  readonly exerciseSlug: string;
  readonly categoryId: number | null;
  readonly subcategoryId: number | null;
  readonly rawName: string | null;
  readonly isOlympicLift: boolean;
}

const REVERSE_CATEGORY_ID_BY_NAME: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>();
  const categoryTable = Profile.types["exerciseCategory"];
  if (categoryTable) {
    for (const [idStr, name] of Object.entries(categoryTable)) {
      map.set(name, Number(idStr));
    }
  }
  return map;
})();

export function camelToSnakeCase(value: string): string {
  return value
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

/**
 * Resolves a Garmin FIT `set` message's `category` and `categorySubtype` arrays
 * into a canonical `exercise_slug` (e.g., `clean_and_jerk`, `snatch`, `barbell_back_squat`).
 */
export function normalizeGarminExercise(
  rawCategory: string | number | undefined,
  rawSubtype: string | number | undefined,
): NormalizedExercise {
  if (rawCategory === undefined) {
    return {
      exerciseSlug: "unknown_exercise",
      categoryId: null,
      subcategoryId: null,
      rawName: null,
      isOlympicLift: false,
    };
  }

  const categoryTable = Profile.types["exerciseCategory"] ?? {};
  let categoryName: string | undefined;
  let categoryId: number | null = null;

  if (typeof rawCategory === "number") {
    categoryId = rawCategory;
    categoryName = categoryTable[rawCategory];
  } else {
    categoryName = rawCategory;
    categoryId = REVERSE_CATEGORY_ID_BY_NAME.get(rawCategory) ?? null;
  }

  const isOlympicLift = categoryName === "olympicLift";

  let subtypeName: string | undefined;
  let subcategoryId: number | null = null;

  if (typeof rawSubtype === "number") {
    subcategoryId = rawSubtype;
    if (categoryName) {
      const subtypeTable = Profile.types[`${categoryName}ExerciseName`];
      subtypeName = subtypeTable?.[rawSubtype];
    }
  } else if (typeof rawSubtype === "string" && rawSubtype.trim().length > 0) {
    subtypeName = rawSubtype;
  }

  const bestRawName = subtypeName ?? categoryName ?? null;
  const slugSource = bestRawName ? camelToSnakeCase(bestRawName) : "";

  return {
    exerciseSlug: slugSource.length > 0 ? slugSource : "unknown_exercise",
    categoryId,
    subcategoryId,
    rawName: bestRawName,
    isOlympicLift,
  };
}

/**
 * Maps Garmin raw `sport` and `subSport` identifiers (plus presence of Olympic lifts)
 * into our canonical `SportCategory` union.
 */
export function mapGarminSportToCategory(
  sportRaw: string | null | undefined,
  subSportRaw: string | null | undefined,
  hasOlympicLiftSets = false,
  hasStrengthSets = false,
): SportCategory {
  if (hasOlympicLiftSets) {
    return "olympic_lifting";
  }

  const sport = (sportRaw ?? "").toLowerCase();
  const sub = (subSportRaw ?? "").toLowerCase();

  if (sport.includes("walk") || sport.includes("hik") || sub.includes("walk") || sub.includes("hik")) {
    return "other";
  }

  if (sport.includes("run") || sub.includes("treadmill") || sub.includes("trail") || sub.includes("track")) {
    return "running";
  }
  if (
    sub.includes("strength") ||
    sub.includes("weight") ||
    sport === "strength_training" ||
    hasStrengthSets
  ) {
    return "strength";
  }
  if (sport.includes("cycl") || sport.includes("bik") || sub.includes("indoor_cycling") || sub.includes("spin")) {
    return "cycling";
  }
  if (sport.includes("swim")) {
    return "swimming";
  }
  if (sport.includes("row")) {
    return "rowing";
  }
  if (sub.includes("yoga") || sub.includes("pilates") || sub.includes("mobility") || sub.includes("stretch")) {
    return "mobility";
  }
  if (sport.includes("multisport") || sport.includes("transition") || sub.includes("hiit") || sub.includes("cross")) {
    return "hybrid";
  }
  if (sport.includes("fitness") || sport.includes("training") || sport.includes("cardio") || sub.includes("cardio")) {
    return "cardio";
  }

  return "other";
}
