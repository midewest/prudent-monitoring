import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Answer } from "@/lib/prices/eurostat";

/*
 * The only file in the app that uses the service-role key. That key bypasses row-level security, so the
 * client never leaves this file: it offers three calls, and all go through database functions that check
 * the person, write the audit entry and accept nothing else. Call these only after requireRole("prudent"),
 * and only with figures the server fetched itself.
 */
/** Whether this server has the key. Without it prices can be read but not updated. */
export const canSavePrices = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Names the setting, never its value.
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}

export type Saved = { saved: { commodity: string; month: string; held?: boolean; unusual?: boolean; withdrawn?: boolean; previous?: number }[]; unchanged: number; problems: { commodity: string }[] };

/** Saves what is new in Eurostat's answer, or records that the attempt failed. `actor` is who asked for it. */
export async function recordPriceUpdate(actor: string, source: string, url: string, answer: Answer) {
  const { data, error } = await serviceClient().rpc("record_price_update", {
    p_actor: actor, p_source: source, p_source_url: url,
    p_published_at: answer.ok ? answer.publishedAt : null,
    p_observations: answer.ok ? answer.observations : [],
    p_problems: answer.ok ? answer.problems : [{ problem: answer.reason }],
    p_failure: answer.ok ? null : answer.failure,
  });
  return { result: data as Saved | null, error: error && { code: error.code } };
}

export async function recordPriceReview(actor: string, review: { id: string; from: string | null; decision: string; reason: string }) {
  const { error } = await serviceClient().rpc("review_price", {
    p_actor: actor, p_price: review.id, p_from: review.from, p_decision: review.decision, p_reason: review.reason,
  });
  return { error: error && { code: error.code } };
}

/** Takes a price off display, or puts it back. */
export async function recordPriceWithdrawal(actor: string, price: { id: string; withdraw: boolean; reason: string }) {
  const { error } = await serviceClient().rpc("set_price_withdrawn", {
    p_actor: actor, p_price: price.id, p_withdraw: price.withdraw, p_reason: price.reason,
  });
  return { error: error && { code: error.code } };
}
