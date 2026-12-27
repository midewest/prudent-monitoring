import "server-only";
import { z } from "zod";
import { outstandingExposure, procurement, totalRepaid } from "@/lib/calculations";
import { investeeProfile, PROFILE_COLUMNS } from "@/lib/investees/data";
import { createClient } from "@/lib/supabase/server";

// Read as the signed-in user, so row-level security decides which rows come back.
const COLUMNS = `
  id, commodity, unit, capital_deployed, expected_volume, actual_volume, deviation_threshold_pct, created_at, verified_report_id,
  commercial_activity, starts_on, ends_on, purchase_price, selling_price, other_costs, priced_on, price_alert_pct,
  investee:organizations!transactions_investee_org_id_fkey(${PROFILE_COLUMNS}),
  investor:organizations!transactions_investor_org_id_fkey(id, name),
  repayments(id, amount, recorded_at, reverses_id, reason, recorder:profiles!repayments_recorded_by_fkey(full_name))`;

const party = z.object({ id: z.string(), name: z.string() });
const entry = z
  .object({
    id: z.string(), amount: z.number(), recorded_at: z.string(), reverses_id: z.string().nullable(), reason: z.string().nullable(),
    recorder: z.object({ full_name: z.string().nullable() }).nullable(),
  })
  .transform((row) => ({
    id: row.id,
    /** Negative for a reversal. */
    amount: row.amount,
    recordedAt: row.recorded_at,
    recordedBy: row.recorder?.full_name ?? null,
    /** On a reversal: which repayment it takes back out, and why. */
    reverses: row.reverses_id && { id: row.reverses_id, reason: row.reason },
  }));
export type RepaymentEntry = z.output<typeof entry> & { reversed: boolean };

/** Oldest first, marking the repayments that a later entry reversed. */
function ledger(entries: z.output<typeof entry>[]): RepaymentEntry[] {
  const reversed = new Set(entries.map((e) => e.reverses && e.reverses.id));
  return entries
    .map((e) => ({ ...e, reversed: reversed.has(e.id) }))
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id));
}

const transaction = z
  .object({
    id: z.string(),
    commodity: z.string(),
    unit: z.string(),
    capital_deployed: z.number(),
    expected_volume: z.number().nullable(),
    actual_volume: z.number().nullable(),
    deviation_threshold_pct: z.number(),
    created_at: z.string(),
    verified_report_id: z.string().nullable(),
    commercial_activity: z.string().nullable(),
    starts_on: z.string().nullable(),
    ends_on: z.string().nullable(),
    purchase_price: z.number().nullable(),
    selling_price: z.number().nullable(),
    other_costs: z.number().nullable(),
    priced_on: z.string().nullable(),
    price_alert_pct: z.number(),
    investee: investeeProfile,
    investor: party,
    repayments: z.array(entry),
  })
  .transform((row) => ({
    id: row.id,
    commodity: row.commodity,
    unit: row.unit,
    investee: row.investee,
    investor: row.investor,
    /** What the business is doing with the capital, and between which dates. */
    activity: row.commercial_activity,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    createdAt: row.created_at,
    capitalDeployed: row.capital_deployed,
    /** Repayments and reversals, oldest first. */
    repayments: ledger(row.repayments),
    repaid: totalRepaid(row.repayments),
    outstanding: outstandingExposure(row.capital_deployed, row.repayments),
    expectedVolume: row.expected_volume,
    /** Set only when a report is published, so it is always an independently verified figure. */
    verifiedVolume: row.actual_volume,
    /** The published report that figure came from. */
    verifiedReportId: row.verified_report_id,
    thresholdPct: row.deviation_threshold_pct,
    procurement: procurement(row.expected_volume, row.actual_volume, row.deviation_threshold_pct),
    /** What the deal was planned on, in naira per unit of goods. The database holds all four or none. */
    prices: row.purchase_price === null || row.selling_price === null || row.other_costs === null || row.priced_on === null
      ? null : { purchase: row.purchase_price, selling: row.selling_price, otherCosts: row.other_costs, pricedOn: row.priced_on },
    /** An alert is raised when the reference price has fallen by more than this since the month the deal was priced. */
    priceAlertPct: row.price_alert_pct,
  }));

export type Transaction = z.output<typeof transaction>;

/** Every transaction the signed-in user may see, newest first. */
export async function listTransactions(): Promise<Transaction[]> {
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from("transactions")
    .select(COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load transactions: ${error.message}`);
  // Supabase caps the rows in one reply. Totals from a partial list would be wrong without looking it.
  if (count !== data.length) throw new Error(`Loaded ${data.length} of ${count} transactions`);
  return z.array(transaction).parse(data);
}

/** One transaction, or null if it does not exist or the signed-in user may not see it. */
export async function getTransaction(id: string): Promise<Transaction | null> {
  if (!z.guid().safeParse(id).success) return null; // guid: any id Postgres accepts, which the seed ids need
  const supabase = await createClient();
  const { data, error } = await supabase.from("transactions").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the transaction: ${error.message}`);
  return data && transaction.parse(data);
}

/** The organisations a transaction can be assigned to. */
export async function listParties() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("organizations").select("id, name, type").order("name");
  if (error) throw new Error(`Could not load organisations: ${error.message}`);
  const parties = z.array(party.extend({ type: z.enum(["investor", "investee"]) })).parse(data);
  return {
    investors: parties.filter((p) => p.type === "investor"),
    investees: parties.filter((p) => p.type === "investee"),
  };
}
