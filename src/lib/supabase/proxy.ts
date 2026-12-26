import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, SESSION_ENDED_PATH } from "../auth/roles";
import { hasSessionCookie, sessionCookieOptions, supabaseConfig } from "./config";

/** Everything else needs a session, so a new route is protected unless it is added here. */
const PUBLIC_PATHS = [LOGIN_PATH];

/**
 * Runs before every page: renews the session if it is about to expire, and turns away visitors who
 * have none. This is a fast first check on the token's signature. The check that decides access is
 * requireRole(), which asks Supabase about the user.
 */
export async function updateSession(request: NextRequest) {
  const hadSession = hasSessionCookie(request.cookies.getAll());
  let response = NextResponse.next({ request });

  const { url, key } = supabaseConfig();
  const supabase = createServerClient(url, key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items, headers) {
        // Onto the request, so the page rendered next sees the new session...
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        // ...and onto the response, so the browser keeps it. The headers stop shared caches storing it.
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });
  const { data, error } = await supabase.auth.getClaims();

  // Supabase could not be reached, so this says nothing about the user. The page will decide.
  if (data || isAuthRetryableFetchError(error)) return response;

  // Server Actions are POSTs and check access themselves. Redirecting one would break its reply.
  const isPageLoad = request.method === "GET" || request.method === "HEAD";
  if (!isPageLoad || PUBLIC_PATHS.includes(request.nextUrl.pathname)) return response;

  const redirect = NextResponse.redirect(
    new URL(hadSession ? SESSION_ENDED_PATH : LOGIN_PATH, request.url),
  );
  // Carry over the instruction to delete the dead session.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}
