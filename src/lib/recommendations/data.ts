import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { STATUSES } from "./status";

// Read as the signed-in user, so row-level security decides which rows come back: Prudent sees every
// recommendation, an investor or investee only those on their own transactions.
const person = z.object({ full_name: z.string().nullable() }).nullable();
const recommendation = z
  .object({
    id: z.string(), text: z.string(), status: z.enum(STATUSES), status_at: z.string(), created_at: z.string(),
    author: person, mover: person,
    report: z.object({ id: z.string(), summary: z.string().nullable() }),
  })
  .transform((row) => ({
    id: row.id, text: row.text, status: row.status,
    /** The published report whose findings it follows from. */
    report: row.report,
    added: { by: row.author?.full_name ?? null, at: row.created_at },
    /** Who last moved it on, and when. Null while it has only been added. */
    moved: row.status === "open" ? null : { by: row.mover?.full_name ?? null, at: row.status_at },
  }));
export type Recommendation = z.output<typeof recommendation>;

/** The recommendations on a transaction, or from one report, that the signed-in user may see, newest first. */
export async function listRecommendations(on: { transaction_id: string } | { report_id: string }): Promise<Recommendation[]> {
  const supabase = await createClient();
  const [[column, id]] = Object.entries(on);
  const { data, error } = await supabase
    .from("recommendations")
    .select(`
      id, text, status, status_at, created_at,
      author:profiles!recommendations_created_by_fkey(full_name),
      mover:profiles!recommendations_status_by_fkey(full_name),
      report:monitoring_reports!rec_report_on_same_tx(id, summary)`)
    .eq(column, id)
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load recommendations: ${error.message}`);
  return z.array(recommendation).parse(data);
}
