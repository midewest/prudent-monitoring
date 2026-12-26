"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { parseDecimal } from "@/lib/decimal";
import { createClient } from "@/lib/supabase/server";
import { readRepayment } from "./repayment-input";

export type RepaymentState = {
  /** The form's key and the balance it showed. Both stay fixed across attempts, so a retry is recognised as one. */
  id: string;
  outstanding: string;
  amount: string;
  error?: string;
  message?: string;
  /** Trying again from here can't work, or might record something twice. */
  closed?: boolean;
} | null;

const BALANCE_CHANGED = "PT409";
const KEY_ALREADY_USED = "23505";
const RULE_REFUSED = "P0001";
const guid = z.guid();
const text = (value: FormDataEntryValue | null, limit = 200) => (typeof value === "string" ? value.slice(0, limit) : "");

/** The database records the repayment, and its audit entry, in one transaction or not at all. */
export async function recordRepayment(_previous: RepaymentState, form: FormData): Promise<RepaymentState> {
  await requireRole("prudent");

  const state = { id: text(form.get("id")), outstanding: text(form.get("outstanding")), amount: text(form.get("amount")) };
  const id = guid.safeParse(state.id);
  const transaction = guid.safeParse(form.get("transaction"));
  const outstanding = parseDecimal(state.outstanding, 2);
  // Never makes up a missing id: without the form's own one, a repeat could not be recognised.
  if (!id.success || !transaction.success || outstanding === null) {
    return { ...state, closed: true, message: "Nothing was recorded. Go back to the transaction and start again." };
  }
  const { amount, error: problem } = readRepayment(state.amount, Number(outstanding));
  if (problem) return { ...state, error: problem };

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_repayment", {
    p_transaction_id: transaction.data,
    p_amount: amount,
    p_currency: "NGN", // What the form asked for. The database refuses it if the transaction is in another currency.
    p_idempotency_key: id.data,
    p_seen_outstanding: outstanding,
  });
  if (error?.code === BALANCE_CHANGED) {
    return {
      ...state, closed: true,
      message: "Nothing was recorded, because the outstanding principal changed after you opened this form. Someone else may have recorded this repayment already. Check the repayments on the transaction first.",
    };
  }
  if (error?.code === KEY_ALREADY_USED) {
    return {
      ...state, closed: true,
      message: "Your earlier attempt went through with a different amount, so nothing more was recorded. Check the repayments on the transaction.",
    };
  }
  if (error?.code === RULE_REFUSED) {
    return { ...state, closed: true, message: "This repayment can't be recorded. Check the transaction, then start again." };
  }
  if (error) return { ...state, message: "We couldn't confirm that this was recorded. Please try again: it won't be recorded twice." };

  refresh(); // Every total the browser kept is now out of date.
  redirect(`/prudent/transactions/${transaction.data}`);
}

export type ReversalState = { id: string; reason: string; error?: string; message?: string; closed?: boolean } | null;

/** Takes a repayment back out. The original stays on the record, and the reversal says why. */
export async function reverseRepayment(_previous: ReversalState, form: FormData): Promise<ReversalState> {
  await requireRole("prudent");

  const state = { id: text(form.get("id")), reason: text(form.get("reason"), 2000).replaceAll("\r\n", "\n").trim() };
  if (state.reason.length < 1 || state.reason.length > 500) return { ...state, error: "Give a reason of up to 500 characters." };
  const id = guid.safeParse(state.id);
  const transaction = guid.safeParse(form.get("transaction"));
  const repayment = guid.safeParse(form.get("repayment"));
  if (!id.success || !transaction.success || !repayment.success) {
    return { ...state, closed: true, message: "Nothing was reversed. Go back to the transaction and start again." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reverse_repayment", {
    p_repayment_id: repayment.data, p_reason: state.reason, p_idempotency_key: id.data,
  });
  if (error?.code === KEY_ALREADY_USED) {
    return { ...state, closed: true, message: "This repayment has already been reversed, so nothing more was changed. The transaction shows by whom, and why." };
  }
  if (error?.code === RULE_REFUSED) return { ...state, closed: true, message: "This repayment can't be reversed. Check the repayments on the transaction." };
  if (error) return { ...state, message: "We couldn't confirm that this was reversed. Please try again: it won't be reversed twice." };

  refresh();
  redirect(`/prudent/transactions/${transaction.data}`);
}
