"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { readSeen } from "@/lib/form-values";
import { insertOnce } from "@/lib/supabase/insert-once";
import { createClient } from "@/lib/supabase/server";
import {
  readDetails, readNewTransaction, readPrices, readTerms, seenDetails, seenPrices, seenTerms,
  type DetailsValues, type PricesValues, type SeenDetails, type SeenPrices, type SeenTerms, type TermsValues, type Values,
} from "./new-transaction";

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

export type PricesState = { values: PricesValues; errors: Partial<PricesValues>; seen?: SeenPrices; message?: string; outdated?: boolean } | null;

export type DetailsState = {
  values?: DetailsValues;
  errors: Partial<DetailsValues>;
  seen?: SeenDetails;
  message?: string;
  outdated?: boolean;
} | null;

const RULE_REFUSED = "P0001";
const [CHANGED_SINCE, NOW_FIXED, BELOW_A_MILESTONE] = ["PT409", "PT422", "PT412"];
const NO_SUCH_INVESTEE = { investee: "Choose the investee." }, NO_SUCH_INVESTOR = { investor: "Choose the investor." };

/** The database refuses the wrong type of organisation too. Checking here says which field to fix. */
async function checkParties(supabase: Awaited<ReturnType<typeof createClient>>, chosen: { investee: string; investor: string }) {
  const { data: parties, error } = await supabase.from("organizations").select("id, type").in("id", [chosen.investee, chosen.investor]);
  if (error) return { failed: true };
  const isA = (type: "investor" | "investee") => parties.some((p) => p.id === chosen[type] && p.type === type);
  return { failed: false, errors: !isA("investee") ? NO_SUCH_INVESTEE : !isA("investor") ? NO_SUCH_INVESTOR : null };
}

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
  const parties = await checkParties(supabase, transaction);
  if (parties.failed) return notSaved;
  if (parties.errors) return { id, values, errors: parties.errors };

  // Who created it, and the audit entry, are recorded by the database.
  const saved = await insertOnce(supabase, "transactions", id, {
    investee_org_id: transaction.investee,
    investor_org_id: transaction.investor,
    commodity: transaction.commodity,
    commercial_activity: transaction.activity,
    starts_on: transaction.starts,
    ends_on: transaction.ends,
    capital_deployed: transaction.capital,
    expected_volume: transaction.expected,
    unit: transaction.unit,
    deviation_threshold_pct: transaction.threshold,
  });
  if (saved.error) return notSaved;

  refresh(); // Pages the browser kept for the Back button would still show the old totals.
  redirect(`/prudent/transactions/${saved.id}`);
}

/** Changes what procurement is measured against. The database rechecks the alert in the same step. */
export async function updateTerms(_previous: TermsState, form: FormData): Promise<TermsState> {
  await requireRole("prudent");

  const { values, terms, errors } = readTerms(form);
  const id = z.guid().safeParse(form.get("id"));
  const seen = readSeen(form, seenTerms);
  const state = { values, seen, errors: {} };
  if (!terms) return { ...state, errors };
  if (!id.success || !seen) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const { data, error } = await updateIfUnchanged(id.data, { expected_volume: terms.expected, deviation_threshold_pct: terms.threshold }, seen);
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

/** Changes a transaction only over the figures that were on screen: this matches nothing if any of them has changed since. */
async function updateIfUnchanged(id: string, changes: Record<string, unknown>, seen: Record<string, unknown>) {
  const supabase = await createClient();
  let change = supabase.from("transactions").update(changes).eq("id", id);
  for (const [column, value] of Object.entries(seen)) change = value === null ? change.is(column, null) : change.eq(column, value);
  return change.select("id");
}

/** Saves the prices a deal was planned on. The database compares them with the market in the same step. */
export async function updatePrices(_previous: PricesState, form: FormData): Promise<PricesState> {
  await requireRole("prudent");

  const { values, prices, errors } = readPrices(form);
  const id = z.guid().safeParse(form.get("id"));
  const seen = readSeen(form, seenPrices);
  const state = { values, seen, errors: {} };
  if (!prices) return { ...state, errors };
  if (!id.success || !seen) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const { data, error } = await updateIfUnchanged(id.data, {
    purchase_price: prices.purchase, selling_price: prices.selling, other_costs: prices.costs, priced_on: prices.priced, price_alert_pct: prices.alert,
  }, seen);
  if (error) return { ...state, message: "We couldn't save your changes. Please try again." };
  if (data.length === 0) {
    return { ...state, outdated: true, message: "Nothing was saved, because these prices changed after you opened this page. Open the transaction to see how it stands." };
  }

  refresh();
  redirect(`/prudent/transactions/${id.data}`);
}

/** Changes what a transaction is. The database decides what can still change, and saves all of it or none. */
export async function updateDetails(_previous: DetailsState, form: FormData): Promise<DetailsState> {
  await requireRole("prudent");

  const id = z.guid().safeParse(form.get("id"));
  const seen = readSeen(form, seenDetails);
  if (!id.success || !seen) return { errors: {}, message: "We couldn't save this. Reload the page and try again." };
  const { values, details, errors } = readDetails(form, seen);
  const state = { values, seen, errors: {} };
  if (!details) return { ...state, errors };

  const supabase = await createClient();
  const parties = await checkParties(supabase, details);
  const notSaved = { ...state, message: "We couldn't save your changes. Please try again." };
  if (parties.failed) return notSaved;
  if (parties.errors) return { ...state, errors: parties.errors };

  const { error } = await supabase.rpc("update_transaction_details", {
    p_transaction_id: id.data, p_investee: details.investee, p_investor: details.investor, p_commodity: details.commodity,
    p_capital: details.capital, p_unit: details.unit, p_activity: details.activity, p_starts_on: details.starts, p_ends_on: details.ends, p_seen: seen,
  });
  if (error?.code === BELOW_A_MILESTONE) return { ...state, errors: { capital: "A repayment milestone asks for more than this. Withdraw that milestone first." } };
  if (error?.code === CHANGED_SINCE || error?.code === NOW_FIXED) {
    return {
      ...state, outdated: true,
      message: error.code === NOW_FIXED
        ? "Nothing was saved. A report has been published or a repayment recorded, so the parties, commodity, unit and capital are now fixed."
        : "Nothing was saved, because this transaction changed after you opened this page. Open it to see how it stands.",
    };
  }
  if (error) return notSaved;

  refresh();
  redirect(`/prudent/transactions/${id.data}`);
}
