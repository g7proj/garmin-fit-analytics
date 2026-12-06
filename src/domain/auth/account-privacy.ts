/**
 * Account & Privacy Domain Validation and Classification Rules
 * (Layer 2: Core Auth & Privacy Policy, zero DB or HTTP dependencies).
 */

import { z } from "zod";

export const DELETE_CONFIRMATION_PHRASE = "DELETE MY ACCOUNT";

export const CreateInvitationInputSchema = z
  .object({
    invitedEmail: z.string().trim().email().max(254).nullable().optional(),
    expiresInDays: z.number().int().min(1).max(90).default(7),
  })
  .strict();
export type CreateInvitationInput = z.infer<typeof CreateInvitationInputSchema>;

export const DeleteAccountInputSchema = z
  .object({
    confirmEmail: z.string().trim().email().max(254),
    confirmationPhrase: z.string().trim().min(1).max(64),
  })
  .strict();
export type DeleteAccountInput = z.infer<typeof DeleteAccountInputSchema>;

export type InvitationStatus = "active" | "redeemed" | "expired";

/**
 * Classifies an invitation token into `redeemed`, `expired`, or `active`.
 */
export function classifyInvitationStatus(
  invitation: { readonly redeemed_at: string | null; readonly expires_at: string },
  nowMs: number = Date.now(),
): InvitationStatus {
  if (invitation.redeemed_at !== null) {
    return "redeemed";
  }
  const expMs = Date.parse(invitation.expires_at);
  if (Number.isFinite(expMs) && expMs <= nowMs) {
    return "expired";
  }
  return "active";
}

/**
 * Verifies double confirmation (matching account email + exact confirmation phrase)
 * before allowing irreversible account deletion.
 */
export function validateAccountDeletionConfirmation(params: {
  readonly expectedEmail: string;
  readonly confirmEmail: string;
  readonly confirmationPhrase: string;
}):
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "EMAIL_MISMATCH" | "PHRASE_MISMATCH" } {
  const expected = params.expectedEmail.trim().toLowerCase();
  const provided = params.confirmEmail.trim().toLowerCase();
  if (!expected || expected !== provided) {
    return { ok: false, code: "EMAIL_MISMATCH" };
  }
  if (params.confirmationPhrase.trim() !== DELETE_CONFIRMATION_PHRASE) {
    return { ok: false, code: "PHRASE_MISMATCH" };
  }
  return { ok: true };
}

/**
 * Builds a deterministic JSON export filename for the tenant's personal data archive.
 */
export function buildPrivacyExportFilename(dateIso: string = new Date().toISOString()): string {
  const day = dateIso.slice(0, 10);
  return `garmin-fit-analytics-export-${day}.json`;
}
