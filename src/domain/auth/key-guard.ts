/**
 * Security guard verifying that an API key configured for user-facing clients
 * is never a privileged Supabase `service_role` JWT (Contract Section 2.1).
 */
export function assertNotServiceRoleKey(key: string): void {
  const parts = key.split(".");
  if (parts.length !== 3) {
    return;
  }

  const payloadSegment = parts[1];
  if (!payloadSegment) {
    return;
  }

  try {
    const normalizedBase64 = payloadSegment.replace(/-/g, "+").replace(/_/g, "/");
    const decodedJson = atob(normalizedBase64);
    const parsed: unknown = JSON.parse(decodedJson);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "role" in parsed &&
      parsed.role === "service_role"
    ) {
      throw new Error(
        "SECURITY_VIOLATION: service_role key is strictly prohibited in request-scoped clients.",
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("SECURITY_VIOLATION:")) {
      throw err;
    }
    // Non-JWT opaque publishable keys (`sb_publishable_...`) are safe anon keys.
  }
}
