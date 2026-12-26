"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { readNewTransaction, readTerms, seenTerms, type SeenTerms, type TermsValues, type Values } from "./new-transaction";

export type NewTransactionState = {
  /** Kept across attempts, so sending the form again can never create a second transaction. */
  id: string;
  values: Values;
  errors: Partial<Values>;
  message?: string;
} | null;

export type TermsState = {
  values: TermsValues;
  errors: Partial<TermsValues>;
  /** The figures these values were decided on, which may no longer be the latest. */
  seen?: SeenTerms;
  message?: string;
  outdated?: boolean;
} | null;

const UNIQUE_VIOLATION = "23505";
const RULE_REFUSED = "P0001";

export async function createTransaction(_previous: NewTransactionState, form: FormData): Promise<NewTransactionState> {
  await requireRole("prudent");

  const sent = z.guid().safeParse(form.get("id"));
  const id = sent.success ? sent.data : randomUUID();
  const { values, transaction, errors } = readNewTransaction(form);
  if (!transaction) return { id, values, errors };
  const notSaved = {
    id, values, errors: {},
    message: "We couldn't confirm that this was saved. Please try again: it won't be created twice.",
  };

  const supabase = await createClient();
  const { data: parties, error: partiesError } = await supabase
    .from("organizations").select("id, type").in("id", [transaction.investee, transaction.investor]);
  if (partiesError) return notSaved;
  // The database refuses the wrong type too. Checking here says which field to fix.
  const isA = (type: "investor" | "investee") => parties.some((p) => p.id === transaction[type] && p.type === type);
  if (!isA("investee")) return { id, values, errors: { investee: "Choose the investee." } };
  if (!isA("investor")) return { id, values, errors: { investor: "Choose the investor." } };

  const row = {
    investee_org_id: transaction.investee,
    investor_org_id: transaction.investor,
    commodity: transaction.commodity,
    capital_deployed: transaction.capital,
    expected_volume: transaction.expected,
    unit: transaction.unit,
    deviation_threshold_pct: transaction.threshold,
  };
  // Who created it, and the audit entry, are recorded by the database.
  let savedAs = id;
  let { error } = await supabase.from("transactions").insert({ id, ...row });
  if (error?.code === UNIQUE_VIOLATION) {
    const { data: existing, error: readError } = await supabase
      .from("transactions").select(Object.keys(row).join(", ")).eq("id", id).maybeSingle<Record<string, unknown>>();
    if (readError) return notSaved;
    const same = existing && Object.entries(row).every(([column, value]) =>
      typeof existing[column] === "number" ? existing[column] === Number(value) : existing[column] === value);
    error = null;
    if (!same) {
      // Not a repeat: the browser kept an old form open and it now describes something new.
      savedAs = randomUUID();
      ({ error } = await supabase.from("transactions").insert({ id: savedAs, ...row }));
    }
  }
  if (error) return notSaved;

  refresh(); // Pages the browser kept for the Back button would still show the old totals.
  redirect(`/prudent/transactions/${savedAs}`);
}

/** Changes what procurement is measured against. The database rechecks the alert in the same step. */
export async function updateTerms(_previous: TermsState, form: FormData): Promise<TermsState> {
  await requireRole("prudent");

  const { values, terms, errors } = readTerms(form);
  const id = z.guid().safeParse(form.get("id"));
  const sent = form.get("seen");
  const { data: seen } = z.string().transform((text, context) => {
    try { return JSON.parse(text) as unknown; } catch { context.addIssue({ code: "custom" }); return z.NEVER; }
  }).pipe(seenTerms).safeParse(sent);
  const state = { values, seen, errors: {} };
  if (!terms) return { ...state, errors };
  if (!id.success || !seen) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const supabase = await createClient();
  // Only over the figures that were on screen: this matches nothing if any of them has changed since.
  let change = supabase
    .from("transactions").update({ expected_volume: terms.expected, deviation_threshold_pct: terms.threshold }).eq("id", id.data);
  for (const [column, value] of Object.entries(seen)) change = value === null ? change.is(column, null) : change.eq(column, value);
  const { data, error } = await change.select("id");
  if (error?.code === RULE_REFUSED) {
    return { ...state, errors: { expected: "The expected volume can't be removed while a risk alert is open." } };
  }
  if (error) return { ...state, message: "We couldn't save your changes. Please try again." };
  if (data.length === 0) {
    return {
      ...state, outdated: true,
      message: "Nothing was saved, because the terms or the verified volume changed after you opened this page. Open the transaction to see how it stands.",
    };
  }

  refresh();
  redirect(`/prudent/transactions/${id.data}`);
}
