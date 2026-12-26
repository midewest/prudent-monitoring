import type { CookieOptionsWithName } from "@supabase/ssr";

/** The public URL and publishable key. Row-level security is what protects the data, not this key. */
export function supabaseConfig() {
  // Next inlines NEXT_PUBLIC_ values only when they are written out in full like this.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.");
  }
  return { url, key };
}

/** httpOnly: no script in the page can read the session. Nothing in the browser needs it. */
export const sessionCookieOptions: CookieOptionsWithName = {
  path: "/",
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};

/** True if the browser is carrying a session cookie, valid or not. Large sessions are split: .0, .1 */
export function hasSessionCookie(cookies: { name: string }[]) {
  return cookies.some(({ name }) => /^sb-.+-auth-token(\.\d+)?$/.test(name));
}
