import { z } from "zod";

export const RegistrationModeSchema = z.enum(["invite_only", "closed", "open"]);
export type RegistrationMode = z.infer<typeof RegistrationModeSchema>;

export const LoginCredentialsSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
  })
  .strict();
export type LoginCredentials = z.infer<typeof LoginCredentialsSchema>;

export const SignupPayloadSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(254),
    password: z
      .string()
      .min(12, "Password must be at least 12 characters")
      .max(128),
    defaultTimezone: z.string().trim().min(1).max(64).default("UTC"),
    unitPreference: z.enum(["metric", "imperial"]).default("metric"),
    invitationToken: z.string().trim().optional(),
  })
  .strict();
export type SignupPayload = z.infer<typeof SignupPayloadSchema>;

export const TenantProfileInputSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    defaultTimezone: z.string().trim().min(1).max(64),
    unitPreference: z.enum(["metric", "imperial"]),
    sexBiological: z.enum(["male", "female", "unspecified"]),
    restingHrFallback_bpm: z.number().int().min(20).max(140).nullable(),
    maxHr_bpm: z.number().int().min(100).max(240),
    lactateThresholdHr_bpm: z.number().int().min(80).max(230).nullable(),
    ftp_watts: z.number().int().min(30).max(700).nullable(),
    bodyMass_kg: z.number().min(20).max(300).nullable(),
  })
  .strict()
  .refine(
    (data) =>
      data.restingHrFallback_bpm === null ||
      data.restingHrFallback_bpm < data.maxHr_bpm,
    {
      message: "Resting heart rate must be strictly lower than maximum heart rate",
      path: ["restingHrFallback_bpm"],
    },
  );
export type TenantProfileInput = z.infer<typeof TenantProfileInputSchema>;

export interface RegistrationGateDecision {
  readonly allowed: boolean;
  readonly requiresTokenRedemption: boolean;
  readonly reason:
    | "ALLOWED"
    | "REGISTRATION_CLOSED"
    | "INVITATION_REQUIRED"
    | "INVITATION_TOO_SHORT";
}

const MIN_INVITATION_SECRET_LENGTH = 16;

/**
 * Evaluates whether a registration attempt is permitted under the instance's
 * configured `REGISTRATION_MODE` (`invite_only` | `closed` | `open`).
 */
export function evaluateRegistrationGate(
  mode: RegistrationMode,
  invitationToken?: string,
): RegistrationGateDecision {
  if (mode === "closed") {
    return {
      allowed: false,
      requiresTokenRedemption: false,
      reason: "REGISTRATION_CLOSED",
    };
  }

  if (mode === "open") {
    return {
      allowed: true,
      requiresTokenRedemption: false,
      reason: "ALLOWED",
    };
  }

  const normalized = invitationToken?.trim() ?? "";
  if (normalized.length === 0) {
    return {
      allowed: false,
      requiresTokenRedemption: true,
      reason: "INVITATION_REQUIRED",
    };
  }

  if (normalized.length < MIN_INVITATION_SECRET_LENGTH) {
    return {
      allowed: false,
      requiresTokenRedemption: true,
      reason: "INVITATION_TOO_SHORT",
    };
  }

  return {
    allowed: true,
    requiresTokenRedemption: true,
    reason: "ALLOWED",
  };
}

/**
 * Computes a deterministic lowercase hex SHA-256 digest (64 chars) of an invitation token
 * so raw invitation secrets are never stored in `public.invitation_tokens`.
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hashArray = Array.from(new Uint8Array(digest));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
