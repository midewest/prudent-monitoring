"use server";

import { isAuthApiError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { loadViewer } from "./access";
import { HOME_PATH, type Viewer } from "./roles";

const credentials = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  password: z.string().min(1).max(200),
});

export type SignInState = { error: string; email: string } | null;

const TRY_AGAIN = "We couldn't sign you in just now. Please try again.";

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const typed = formData.get("email");
  const email = typeof typed === "string" ? typed.slice(0, 254) : "";
  const parsed = credentials.safeParse({ email: typed, password: formData.get("password") });
  if (!parsed.success) return { email, error: "Enter a valid email address and your password." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for a wrong password and an unknown email, so neither confirms an account exists.
    if (isAuthApiError(error) && error.code === "invalid_credentials") {
      return { email, error: "That email and password don't match. Please try again." };
    }
    if (error.status === 429) {
      return { email, error: "Too many attempts. Please wait a minute, then try again." };
    }
    return { email, error: TRY_AGAIN };
  }

  let viewer: Viewer | null;
  try {
    viewer = await loadViewer(supabase, data.user.id);
  } catch {
    await supabase.auth.signOut({ scope: "local" });
    return { email, error: TRY_AGAIN };
  }
  if (!viewer) {
    await supabase.auth.signOut({ scope: "local" });
    return { email, error: "Your account isn't set up yet. Please contact Prudent." };
  }
  redirect(HOME_PATH[viewer.role]);
}
