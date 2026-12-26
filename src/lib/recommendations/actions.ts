"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { STATUSES } from "./status";

export type NewRecommendationState = { id: string; text: string; error?: string; message?: string } | null;
export type MoveState = { message: string } | null;

const UNIQUE_VIOLATION = "23505";
const RULE_REFUSED = "P0001";
const guid = z.guid();
const status = z.enum(STATUSES);

export async function addRecommendation(_previous: NewRecommendationState, form: FormData): Promise<NewRecommendationState> {
  await requireRole("prudent");

  const sent = guid.safeParse(form.get("id"));
  const id = sent.success ? sent.data : randomUUID();
  const typed = form.get("text");
  const text = typeof typed === "string" ? typed.replaceAll("\r\n", "\n").trim().slice(0, 2000) : "";
  if (text.length < 1 || text.length > 1000) return { id, text, error: "Enter a recommendation of up to 1,000 characters." };
  const notSaved = { id, text, message: "We couldn't confirm that this was saved. Please try again: it won't be added twice." };
  const transaction = guid.safeParse(form.get("transaction"));
  const report = guid.safeParse(form.get("report"));
  if (!transaction.success || !report.success) return notSaved;

  // The database checks that the report is published and about this transaction, and records who added it.
  const row = { transaction_id: transaction.data, report_id: report.data, text };
  const supabase = await createClient();
  let { error } = await supabase.from("recommendations").insert({ id, ...row });
  if (error?.code === UNIQUE_VIOLATION) {
    const { data: existing, error: readError } = await supabase
      .from("recommendations").select("transaction_id, report_id, text").eq("id", id).maybeSingle<Record<string, unknown>>();
    if (readError) return notSaved;
    error = null;
    // Not a repeat: an old form is still open and now says something new.
    if (!existing || Object.entries(row).some(([column, value]) => existing[column] !== value)) {
      ({ error } = await supabase.from("recommendations").insert({ id: randomUUID(), ...row }));
    }
  }
  if (error?.code === RULE_REFUSED) return { id, text, message: "Nothing was added. A recommendation can only follow from a published report." };
  if (error) return notSaved;

  refresh();
  return null;
}

export async function moveRecommendation(_previous: MoveState, form: FormData): Promise<MoveState> {
  await requireRole("prudent");
  const id = guid.safeParse(form.get("id"));
  const [from, to] = [status.safeParse(form.get("from")), status.safeParse(form.get("to"))];
  if (!id.success || !from.success || !to.success) return { message: "We couldn't do that. Reload the page and try again." };

  const supabase = await createClient();
  // Only from the status that was on screen: this matches nothing if a colleague has moved it since.
  const { data, error } = await supabase
    .from("recommendations").update({ status: to.data }).eq("id", id.data).eq("status", from.data).select("id");
  if (error && error.code !== RULE_REFUSED) return { message: "We couldn't confirm that change. Reload the page to see how this stands." };
  refresh(); // Show how it stands now, whether or not this changed it.
  if (error || data.length === 0) return { message: "Nothing was changed, because this had already moved on. This is how it stands now." };
  return null;
}
