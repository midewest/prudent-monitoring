import "server-only";
import { isAuthApiError, isAuthSessionMissingError, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { hasSessionCookie } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import {
  HOME_PATH, LOGIN_PATH, NO_ACCESS_PATH, SESSION_ENDED_PATH, toViewer, type Role, type Viewer,
} from "./roles";

export type Access =
  | { status: "signed-out"; ended: boolean }
  | { status: "no-access" }
  | { status: "ok"; viewer: Viewer };

/** The user's profile, read as that user. Throws if it could not be read at all. */
export async function loadViewer(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, full_name, organization:organizations(id, name, type)")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the profile: ${error.message}`);
  return toViewer(data);
}

/** Who is asking. getUser() checks with Supabase, so ended sessions and deleted users are caught. */
export const getAccess = cache(async (): Promise<Access> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    const rejected = isAuthSessionMissingError(error) || (isAuthApiError(error) && error.status < 500 && error.status !== 429);
    // An outage is not a sign-out: show an error instead of sending the user to the login page.
    if (!rejected) throw new Error(`Could not check the session: ${error.message}`);
    return { status: "signed-out", ended: hasSessionCookie((await cookies()).getAll()) };
  }
  const viewer = await loadViewer(supabase, data.user.id);
  return viewer ? { status: "ok", viewer } : { status: "no-access" };
});

/**
 * Call first in every protected page, Server Action and route handler. Returns the viewer only if
 * they hold the role; anyone else is redirected before anything is read or rendered.
 */
export async function requireRole(role: Role): Promise<Viewer> {
  const access = await getAccess();
  if (access.status === "signed-out") redirect(access.ended ? SESSION_ENDED_PATH : LOGIN_PATH);
  if (access.status === "no-access") redirect(NO_ACCESS_PATH);
  if (access.viewer.role !== role) redirect(HOME_PATH[access.viewer.role]);
  return access.viewer;
}
