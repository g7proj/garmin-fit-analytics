import { describe, expect, it } from "vitest";
import {
  buildPrivacyExportFilename,
  classifyInvitationStatus,
  CreateInvitationInputSchema,
  DELETE_CONFIRMATION_PHRASE,
  DeleteAccountInputSchema,
  validateAccountDeletionConfirmation,
} from "@/domain/auth/account-privacy";

describe("account-privacy domain", () => {
  it("validates invitation creation and account deletion Zod schemas", () => {
    const inviteDefault = CreateInvitationInputSchema.parse({});
    expect(inviteDefault.expiresInDays).toBe(7);

    const inviteCustom = CreateInvitationInputSchema.parse({
      invitedEmail: "athlete@example.com",
      expiresInDays: 14,
    });
    expect(inviteCustom.invitedEmail).toBe("athlete@example.com");
    expect(inviteCustom.expiresInDays).toBe(14);

    expect(
      CreateInvitationInputSchema.safeParse({ expiresInDays: 365 }).success,
    ).toBe(false);

    const validDelete = DeleteAccountInputSchema.safeParse({
      confirmEmail: "athlete@example.com",
      confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
    });
    expect(validDelete.success).toBe(true);
    expect(
      DeleteAccountInputSchema.safeParse({
        confirmEmail: "not-an-email",
        confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
      }).success,
    ).toBe(false);
  });

  it("classifies invitation token lifecycle statuses accurately", () => {
    const nowMs = Date.parse("2026-12-06T12:00:00.000Z");

    expect(
      classifyInvitationStatus(
        { redeemed_at: "2026-12-05T10:00:00.000Z", expires_at: "2026-12-10T00:00:00.000Z" },
        nowMs,
      ),
    ).toBe("redeemed");

    expect(
      classifyInvitationStatus(
        { redeemed_at: null, expires_at: "2026-12-06T11:59:59.000Z" },
        nowMs,
      ),
    ).toBe("expired");

    expect(
      classifyInvitationStatus(
        { redeemed_at: null, expires_at: "2026-12-12T12:00:00.000Z" },
        nowMs,
      ),
    ).toBe("active");

    // Default nowMs path
    expect(
      classifyInvitationStatus({
        redeemed_at: null,
        expires_at: "2099-01-01T00:00:00.000Z",
      }),
    ).toBe("active");
  });

  it("enforces double confirmation on account deletion and formats export filenames", () => {
    expect(
      validateAccountDeletionConfirmation({
        expectedEmail: "User@Example.com",
        confirmEmail: " user@example.com ",
        confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
      }),
    ).toEqual({ ok: true });

    expect(
      validateAccountDeletionConfirmation({
        expectedEmail: "user@example.com",
        confirmEmail: "other@example.com",
        confirmationPhrase: DELETE_CONFIRMATION_PHRASE,
      }),
    ).toEqual({ ok: false, code: "EMAIL_MISMATCH" });

    expect(
      validateAccountDeletionConfirmation({
        expectedEmail: "user@example.com",
        confirmEmail: "user@example.com",
        confirmationPhrase: "delete my account",
      }),
    ).toEqual({ ok: false, code: "PHRASE_MISMATCH" });

    expect(buildPrivacyExportFilename("2026-12-06T18:30:00.000Z")).toBe(
      "garmin-fit-analytics-export-2026-12-06.json",
    );
    expect(buildPrivacyExportFilename()).toMatch(
      /^garmin-fit-analytics-export-\d{4}-\d{2}-\d{2}\.json$/,
    );
  });
});
