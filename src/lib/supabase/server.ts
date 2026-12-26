import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { sessionCookieOptions, supabaseConfig } from "./config";

/**
 * Supabase as the signed-in user: every query carries their token, so row-level security applies.
 * Create one per request. This is the client for everything except saving market prices, which only the
 * server may do: see price-writer.ts.
 */
export async function createClient() {
  // Wait for a real request: nothing about a user may be prerendered, prefetched or cached.
  await connection();
  const cookieStore = await cookies();
  const { url, key } = supabaseConfig();
  return createServerClient(url, key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(items) {
        try {
          for (const { name, value, options } of items) cookieStore.set(name, value, options);
        } catch {
          // Pages cannot write cookies, only Server Actions can. The proxy has already saved any
          // refreshed session before a page renders.
        }
      },
    },
  });
}
