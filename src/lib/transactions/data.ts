import "server-only";
import { z } from "zod";
import { outstandingExposure, procurement, totalRepaid } from "@/lib/calculations";
import { createClient } from "@/lib/supabase/server";

// Read as the signed-in user, so row-level security decides which rows come back.
const COLUMNS = `
  id, commodity, unit, capital_deployed, expected_volume, actual_volume, deviation_threshold_pct, created_at, verified_report_id, investor_org_id,
  investee:organizations!transactions_investee_org_id_fkey(id, name),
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
    investee: party,
    investor_org_id: z.string(),
    investor: party.nullable(), // The database does not show an investee who their investor is.
    repayments: z.array(entry),
  })
  .transform((row) => ({
    id: row.id,
    commodity: row.commodity,
    unit: row.unit,
    investee: row.investee,
    investor: row.investor ?? { id: row.investor_org_id, name: "Not shown" },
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
