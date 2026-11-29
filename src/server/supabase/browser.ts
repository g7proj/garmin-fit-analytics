import { createBrowserClient } from "@supabase/ssr";
import { assertNotServiceRoleKey } from "@/domain/auth/key-guard";
import type { Database } from "@/server/db/database.types";

export type RlsBrowserClient = ReturnType<typeof createBrowserClient<Database>>;

export function createRlsBrowserClient(): RlsBrowserClient | null {
  const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
  const anonKey = process.env["NEXT_PUBLIC_SUPABASE_ANON_KEY"];
  if (!url || !anonKey) {
    return null;
  }

  assertNotServiceRoleKey(anonKey);
  return createBrowserClient<Database>(url, anonKey);
}
