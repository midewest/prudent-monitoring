"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { formatNaira, todayInLagos } from "@/lib/format";
import { insertOnce } from "@/lib/supabase/insert-once";
import { createClient } from "@/lib/supabase/server";
import { readCompletion, readMilestone, type CompletionValues, type MilestoneValues } from "./input";

export type NewMilestoneState = { id: string; values: MilestoneValues; errors: Partial<MilestoneValues>; message?: string } | null;
export type CompletionState = { values: CompletionValues; errors: Partial<CompletionValues>; message?: string; outdated?: boolean } | null;
export type MoveState = { message: string } | null;

const RULE_REFUSED = "P0001";
const guid = z.guid();

export async function addMilestone(_previous: NewMilestoneState, form: FormData): Promise<NewMilestoneState> {
  await requireRole("prudent");

  const sent = guid.safeParse(form.get("id"));
  const id = sent.success ? sent.data : randomUUID();
  const { values, milestone, errors } = readMilestone(form);
  if (!milestone) return { id, values, errors };
  const notSaved = { id, values, errors: {}, message: "We couldn't confirm that this was saved. Please try again: it won't be added twice." };
  const transaction = guid.safeParse(form.get("transaction"));
  if (!transaction.success) return notSaved;

  const supabase = await createClient();
  if (milestone.target_repaid !== null) {
    const { data, error } = await supabase.from("transactions").select("capital_deployed").eq("id", transaction.data).maybeSingle();
    if (error || !data) return notSaved;
    // The database refuses this too. Checking here says which field to fix.
    if (Number(milestone.target_repaid) > data.capital_deployed) {
      return { id, values, errors: { repaid: `This is more than the ${formatNaira(data.capital_deployed)} deployed.` } };
    }
  }
  const { error } = await insertOnce(supabase, "milestones", id, { transaction_id: transaction.data, ...milestone });
  if (error) return notSaved;

  refresh();
  redirect(`/prudent/transactions/${transaction.data}`);
}

/** Marks a milestone as completed, on the strength of a published report. */
export async function completeMilestone(_previous: CompletionState, form: FormData): Promise<CompletionState> {
  await requireRole("prudent");

  const { values, checked, errors } = readCompletion(form);
  if (!checked) return { values, errors };
  if (checked.completed > todayInLagos()) return { values, errors: { completed: "This can't be in the future." } };
  const [id, transaction] = [guid.safeParse(form.get("id")), guid.safeParse(form.get("transaction"))];
  const state = { values, errors: {} };
  if (!id.success || !transaction.success) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const supabase = await createClient();
  // The database checks that the report is published and about this transaction, and records who did this.
  const { data, error } = await supabase
    .from("milestones").update({ status: "completed", completed_on: checked.completed, report_id: checked.report })
    .eq("id", id.data).eq("transaction_id", transaction.data).eq("status", "pending").select("id");
  if (error?.code === RULE_REFUSED) return { ...state, errors: { report: "Choose a published report on this transaction." } };
  if (error) return { ...state, message: "We couldn't confirm that this was saved. Please try again." };
  if (data.length === 0) return { ...state, outdated: true, message: "Nothing was changed, because this milestone has already moved on. Open the transaction to see how it stands." };

  refresh();
  redirect(`/prudent/transactions/${transaction.data}`);
}

/** Withdraws a milestone that no longer applies, or reopens one that was completed by mistake. */
export async function moveMilestone(_previous: MoveState, form: FormData): Promise<MoveState> {
  await requireRole("prudent");
  const id = guid.safeParse(form.get("id"));
  const to = z.enum(["withdrawn", "pending"]).safeParse(form.get("to"));
  if (!id.success || !to.success) return { message: "We couldn't do that. Reload the page and try again." };

  const supabase = await createClient();
  // Only from the status that was on screen: this matches nothing if a colleague has moved it since.
  const { data, error } = await supabase
    .from("milestones").update({ status: to.data, completed_on: null, report_id: null })
    .eq("id", id.data).eq("status", to.data === "withdrawn" ? "pending" : "completed").select("id");
  if (error) return { message: "We couldn't confirm that change. Reload the page to see how this stands." };
  refresh(); // Show how it stands now, whether or not this changed it.
  return data.length === 0 ? { message: "Nothing was changed, because this had already moved on. This is how it stands now." } : null;
}
