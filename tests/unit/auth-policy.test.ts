import { describe, expect, it } from "vitest";
import { assertNotServiceRoleKey } from "@/domain/auth/key-guard";
import {
  evaluateRegistrationGate,
  LoginCredentialsSchema,
  SignupPayloadSchema,
  sha256Hex,
  TenantProfileInputSchema,
} from "@/domain/auth/registration-policy";

function encodeFakeJwt(payload: unknown): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

describe("Registration Gate & SHA-256 Token Hashing", () => {
  it("blocks all signups when REGISTRATION_MODE is closed", () => {
    expect(evaluateRegistrationGate("closed", "valid-secret-token-123456")).toEqual({
      allowed: false,
      requiresTokenRedemption: false,
      reason: "REGISTRATION_CLOSED",
    });
  });

  it("allows open registration without requiring invitation redemption", () => {
    expect(evaluateRegistrationGate("open")).toEqual({
      allowed: true,
      requiresTokenRedemption: false,
      reason: "ALLOWED",
    });
  });

  it("enforces invitation presence and minimum entropy in invite_only mode", () => {
    expect(evaluateRegistrationGate("invite_only")).toEqual({
      allowed: false,
      requiresTokenRedemption: true,
      reason: "INVITATION_REQUIRED",
    });

    expect(evaluateRegistrationGate("invite_only", "   ")).toEqual({
      allowed: false,
      requiresTokenRedemption: true,
      reason: "INVITATION_REQUIRED",
    });

    expect(evaluateRegistrationGate("invite_only", "short-token")).toEqual({
      allowed: false,
      requiresTokenRedemption: true,
      reason: "INVITATION_TOO_SHORT",
    });

    expect(evaluateRegistrationGate("invite_only", "invite-secret-9876543210")).toEqual({
      allowed: true,
      requiresTokenRedemption: true,
      reason: "ALLOWED",
    });
  });

  it("produces deterministic 64-char hex SHA-256 digests", async () => {
    const hashA = await sha256Hex("  athlete-invite-token-2026  ");
    const hashB = await sha256Hex("athlete-invite-token-2026");
    expect(hashA).toHaveLength(64);
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("Auth & Tenant Profile Zod Schemas", () => {
  it("validates login and signup payloads and rejects unknown fields", () => {
    expect(
      LoginCredentialsSchema.safeParse({
        email: "runner@example.com",
        password: "strong-password-123",
      }).success,
    ).toBe(true);

    expect(
      LoginCredentialsSchema.safeParse({
        email: "runner@example.com",
        password: "strong-password-123",
        extraField: true,
      }).success,
    ).toBe(false);

    const signup = SignupPayloadSchema.parse({
      displayName: "Elena Conti",
      email: "elena@example.com",
      password: "correct-horse-battery-staple",
    });
    expect(signup.defaultTimezone).toBe("UTC");
    expect(signup.unitPreference).toBe("metric");
  });

  it("enforces resting_hr_bpm < max_hr_bpm on tenant profile updates", () => {
    const valid = TenantProfileInputSchema.safeParse({
      displayName: "Elena Conti",
      defaultTimezone: "Europe/Rome",
      unitPreference: "metric",
      sexBiological: "female",
      restingHrFallback_bpm: 48,
      maxHr_bpm: 192,
      lactateThresholdHr_bpm: 174,
      ftp_watts: 255,
      bodyMass_kg: 61.5,
    });
    expect(valid.success).toBe(true);

    const nullResting = TenantProfileInputSchema.safeParse({
      displayName: "Elena Conti",
      defaultTimezone: "Europe/Rome",
      unitPreference: "metric",
      sexBiological: "female",
      restingHrFallback_bpm: null,
      maxHr_bpm: 192,
      lactateThresholdHr_bpm: null,
      ftp_watts: null,
      bodyMass_kg: null,
    });
    expect(nullResting.success).toBe(true);

    const invertedHr = TenantProfileInputSchema.safeParse({
      displayName: "Elena Conti",
      defaultTimezone: "Europe/Rome",
      unitPreference: "metric",
      sexBiological: "female",
      restingHrFallback_bpm: 195,
      maxHr_bpm: 190,
      lactateThresholdHr_bpm: null,
      ftp_watts: null,
      bodyMass_kg: null,
    });
    expect(invertedHr.success).toBe(false);
  });
});

describe("assertNotServiceRoleKey", () => {
  it("allows anon JWTs, non-JWT publishable keys, empty-payload segments, and malformed base64", () => {
    expect(() => assertNotServiceRoleKey("sb_publishable_safe_anon_key")).not.toThrow();
    expect(() => assertNotServiceRoleKey("a..c")).not.toThrow();
    expect(() => assertNotServiceRoleKey("a.%%%invalid-json%%%.c")).not.toThrow();
    expect(() => assertNotServiceRoleKey(encodeFakeJwt({ role: "anon" }))).not.toThrow();
    expect(() => assertNotServiceRoleKey(encodeFakeJwt("primitive-payload"))).not.toThrow();
  });

  it("throws SECURITY_VIOLATION immediately if a service_role JWT is supplied", () => {
    const serviceJwt = encodeFakeJwt({ role: "service_role", iss: "supabase" });
    expect(() => assertNotServiceRoleKey(serviceJwt)).toThrow(/SECURITY_VIOLATION/);
  });
});
