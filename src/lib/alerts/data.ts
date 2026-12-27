import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Read as the signed-in user, so row-level security decides which rows come back. The database raises,
// refreshes and closes alerts itself, from published measurements and published prices only. Nothing in the app writes them.
const shared = {
  id: z.string(), transaction_id: z.string(), status: z.enum(["open", "mitigated"]), title: z.string(), detail: z.string(), threshold_pct: z.number(),
  created_at: z.string(), updated_at: z.string(), resolved_at: z.string().nullable(), resolution: z.string().nullable(),
};
const shortfall = z
  .object({ ...shared, kind: z.literal("shortfall"), report_id: z.string(), expected_volume: z.number(), actual_volume: z.number(), unit: z.string(), deviation_pct: z.number() })
  .transform((row) => ({
    ...common(row), kind: row.kind,
    /** The published report the verified volume came from. */
    reportId: row.report_id,
    expectedVolume: row.expected_volume, verifiedVolume: row.actual_volume, unit: row.unit, shortfallPct: row.deviation_pct,
  }));
const priceFall = z
  .object({ ...shared, kind: z.literal("price_fall"), base_month: z.string(), base_price: z.number(), latest_month: z.string(), latest_price: z.number(), fall_pct: z.number() })
  .transform((row) => ({
    ...common(row), kind: row.kind,
    /** The reference price in naira per tonne, in the month the deal was priced and in the latest one. */
    base: { month: row.base_month.slice(0, 7), price: row.base_price }, latest: { month: row.latest_month.slice(0, 7), price: row.latest_price },
    fallPct: row.fall_pct,
  }));
const alert = z.union([shortfall, priceFall]);
export type Alert = z.output<typeof alert>;
export type ShortfallAlert = z.output<typeof shortfall>;
export type PriceAlert = z.output<typeof priceFall>;

function common(row: z.output<z.ZodObject<typeof shared>>) {
  return {
    id: row.id, transactionId: row.transaction_id, open: row.status === "open", title: row.title,
    /** Why it was raised, in a sentence that states every figure below. */
    explanation: row.detail,
    thresholdPct: row.threshold_pct,
    raisedAt: row.created_at,
    /** When an open alert last took on new figures. Null if it still says what it said when it was raised. */
    updatedAt: row.status === "open" && row.updated_at !== row.created_at ? row.updated_at : null,
    closed: row.resolved_at && { at: row.resolved_at, why: row.resolution },
  };
}

/** Risk alerts the signed-in user may see, newest first: every one on a transaction, or all that are open. */
export async function listAlerts(filter: { transactionId: string } | "open"): Promise<Alert[]> {
  const supabase = await createClient();
  const [column, value] = filter === "open" ? ["status", "open"] : ["transaction_id", filter.transactionId];
  const { data, error } = await supabase
    .from("risk_alerts")
    .select(`id, transaction_id, kind, status, title, detail, report_id, expected_volume, actual_volume, unit, deviation_pct,
      base_month, base_price, latest_month, latest_price, fall_pct, threshold_pct, created_at, updated_at, resolved_at, resolution`)
    .eq("auto_generated", true) // The only kind there is. One added by hand would have no figures to show.
    .eq(column, value)
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load risk alerts: ${error.message}`);
  return z.array(alert).parse(data);
}
