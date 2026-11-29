import { type CookieOptions, createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { assertNotServiceRoleKey } from "@/domain/auth/key-guard";
import { getRuntimeEnv } from "@/server/config/env";
import type { Database } from "@/server/db/database.types";

export type RlsServerClient = ReturnType<typeof createServerClient<Database>>;

/**
 * Creates a request-scoped Supabase Server Client bound to the caller's session cookies.
 * Enforces PostgreSQL RLS (`auth.uid() = user_id`) and hardened cookie attributes.
 * Returns `null` when Supabase credentials are not yet configured in local preview mode.
 */
export async function createRlsServerClient(): Promise<RlsServerClient | null> {
  const env = getRuntimeEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }

  assertNotServiceRoleKey(env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  const cookieStore = await cookies();
  const isProduction = env.NODE_ENV === "production";

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(
          cookiesToSet: {
            name: string;
            value: string;
            options: CookieOptions;
          }[],
        ) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, {
                ...options,
                httpOnly: true,
                secure: isProduction,
                sameSite: "lax",
                path: "/",
              });
            }
          } catch {
            // Server Components cannot mutate cookies during render; Route Handlers handle refresh writes.
          }
        },
      },
    },
  );
}
