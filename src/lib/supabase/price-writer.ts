import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Answer } from "@/lib/prices/observation";
import type { Rates } from "@/lib/prices/rates";

/*
 * The only file in the app that uses the service-role key. That key bypasses row-level security, so the
 * client never leaves this file: it offers four calls, and all go through database functions that check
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

/** What kind of key the server holds, for its log. Never any part of the key. */
function keyKind() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (key.startsWith("sb_secret_")) return "secret";
  if (key.startsWith("sb_publishable_")) return "publishable";
  try {
    const { role, ref } = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    const project = process.env.NEXT_PUBLIC_SUPABASE_URL?.includes(ref) ? "this project" : "another project";
    return `JWT, ${["service_role", "anon"].includes(role) ? role : "unknown role"}, ${project}`;
  } catch {
    return "not recognised";
  }
}

/** `denied` means the key or its rights are wrong, so trying again can't help. The error's message can quote the key, so it stays here. */
function refusal({ error, status }: { error: { code?: string } | null; status: number }) {
  if (!error) return null;
  const code = error.code ?? "";
  if (!code.startsWith("PT")) console.error(`Price change refused: status ${status}, code ${code || "none"}, key: ${keyKind()}`);
  return { code, denied: status === 401 || status === 403 };
}

export type Saved = { saved: { commodity: string; month: string; held?: boolean; unusual?: boolean; withdrawn?: boolean; previous?: number }[]; unchanged: number; problems: { commodity: string }[] };

/** Saves what is new in a source's answer, or records that the attempt failed. `actor` is who asked for it. */
export async function recordPriceUpdate(actor: string, source: string, url: string, answer: Answer) {
  const answered = await serviceClient().rpc("record_price_update", {
    p_actor: actor, p_source: source, p_source_url: url,
    p_published_at: answer.ok ? answer.publishedAt : null,
    p_observations: answer.ok ? answer.observations : [],
    p_problems: answer.ok ? answer.problems : [{ problem: answer.reason }],
    p_failure: answer.ok ? null : answer.failure,
  });
  return { result: answered.data as Saved | null, error: refusal(answered) };
}

/** The same, for exchange rates. */
export async function recordRates(actor: string, source: string, url: string, answer: Rates) {
  const answered = await serviceClient().rpc("record_exchange_rates", {
    p_actor: actor, p_source: source, p_source_url: url,
    p_rates: answer.ok ? answer.rates : [],
    p_problems: answer.ok ? answer.problems : [{ problem: answer.reason }],
    p_failure: answer.ok ? null : answer.failure,
  });
  return { result: answered.data as { rates_saved: number; problems: { commodity: string }[] } | null, error: refusal(answered) };
}

export async function recordPriceReview(actor: string, review: { id: string; from: string | null; decision: string; reason: string }) {
  const answered = await serviceClient().rpc("review_price", {
    p_actor: actor, p_price: review.id, p_from: review.from, p_decision: review.decision, p_reason: review.reason,
  });
  return { error: refusal(answered) };
}

/** Takes a price off display, or puts it back. */
export async function recordPriceWithdrawal(actor: string, price: { id: string; withdraw: boolean; reason: string }) {
  const answered = await serviceClient().rpc("set_price_withdrawn", {
    p_actor: actor, p_price: price.id, p_withdraw: price.withdraw, p_reason: price.reason,
  });
  return { error: refusal(answered) };
}
