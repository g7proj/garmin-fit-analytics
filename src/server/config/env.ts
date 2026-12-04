import { z } from "zod";

/**
 * Server-side validated runtime configuration (Layer 3: API & Storage Layer).
 * Never exposes service-role keys; enforces RLS-only anon key usage in request handlers.
 */
const RuntimeEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  REGISTRATION_MODE: z.enum(["invite_only", "closed", "open"]).default("invite_only"),
  MAX_WORKOUT_UPLOAD_BYTES: z.coerce.number().int().positive().default(26_214_400),
  MAX_ARCHIVE_UPLOAD_BYTES: z.coerce.number().int().positive().default(104_857_600),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  GITHUB_SYNC_TOKEN: z.string().min(1).optional(),
  GITHUB_SYNC_REPO: z
    .string()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
    .optional(),
  GITHUB_SYNC_WORKFLOW: z.string().min(1).default("garmin-sync.yml"),
  GITHUB_SYNC_REF: z.string().min(1).default("main"),
});

export type RuntimeEnv = z.infer<typeof RuntimeEnvSchema>;

export function getRuntimeEnv(rawEnv: Record<string, string | undefined> = process.env): RuntimeEnv {
  return RuntimeEnvSchema.parse(rawEnv);
}
