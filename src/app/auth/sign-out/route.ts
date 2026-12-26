import { LOGIN_PATH } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

/**
 * Ends this session only: other devices signed in with the same account stay signed in.
 *
 * A plain form post rather than a Server Action, because an action changes page inside the running
 * app, and Next keeps the previous pages in memory. This loads a new page, so nothing is left behind.
 */
export async function POST() {
  const supabase = await createClient();
  // Clears the cookies even if Supabase cannot be reached to revoke the session.
  await supabase.auth.signOut({ scope: "local" });
  return new Response(null, { status: 303, headers: { Location: LOGIN_PATH, "Cache-Control": "private, no-store" } });
}
