import { z } from "zod";

export const SportCategorySchema = z.enum([
  "running",
  "strength",
  "olympic_lifting",
  "cycling",
  "swimming",
  "rowing",
  "cardio",
  "hybrid",
  "mobility",
  "other",
]);
export type SportCategory = z.infer<typeof SportCategorySchema>;

export const SourceFormatSchema = z.enum([
  "fit",
  "tcx",
  "gpx",
  "garmin_json",
  "manual",
]);
export type SourceFormat = z.infer<typeof SourceFormatSchema>;

export const SetTypeSchema = z.enum([
  "warmup",
  "working",
  "dropset",
  "amrap",
  "failure",
  "rest",
]);
export type SetType = z.infer<typeof SetTypeSchema>;

export const HrvStatusSchema = z.enum([
  "BALANCED",
  "UNBALANCED",
  "LOW",
  "POOR",
  "NONE",
]);
export type HrvStatus = z.infer<typeof HrvStatusSchema>;

export const SleepQualityQualifierSchema = z.enum([
  "EXCELLENT",
  "GOOD",
  "FAIR",
  "POOR",
]);
export type SleepQualityQualifier = z.infer<typeof SleepQualityQualifierSchema>;

export const HrZoneSecondsSchema = z
  .object({
    z1: z.number().int().nonnegative(),
    z2: z.number().int().nonnegative(),
    z3: z.number().int().nonnegative(),
    z4: z.number().int().nonnegative(),
    z5: z.number().int().nonnegative(),
  })
  .strict();
export type HrZoneSeconds = z.infer<typeof HrZoneSecondsSchema>;
