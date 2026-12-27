import "server-only";
import { z } from "zod";
import { MILESTONE_STATES, milestoneProgress } from "@/lib/calculations";
import { todayInLagos } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { Transaction } from "@/lib/transactions/data";

// Read as the signed-in user, so row-level security decides which rows come back: an investor or investee
// sees only what was agreed on their own transactions.
const milestone = z
  .object({
    id: z.string(), transaction_id: z.string(), title: z.string(), due_date: z.string(), status: z.enum(["pending", "completed", "withdrawn"]),
    target_volume: z.number().nullable(), target_repaid: z.number().nullable(), completed_on: z.string().nullable(), status_at: z.string(),
    report: z.object({ id: z.string(), summary: z.string().nullable() }).nullable(),
  })
  .transform((row) => ({
    id: row.id, transactionId: row.transaction_id, title: row.title, dueDate: row.due_date, status: row.status,
    /** At most one of these is set. Without either, a published report confirms it. */
    targetVolume: row.target_volume, targetRepaid: row.target_repaid,
    /** Set only when completed by a report: the day it happened, and the report that confirms it. */
    completedOn: row.completed_on, report: row.report,
    /** When it was last completed, reopened or withdrawn. */
    movedAt: row.status_at,
  }));

export type Milestone = z.output<typeof milestone> & ReturnType<typeof milestoneProgress>;

/** What was agreed on these transactions and how each stands today, in the order they fall due. */
export async function listMilestones(transactions: Transaction[]): Promise<Milestone[]> {
  if (transactions.length === 0) return [];
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from("milestones")
    .select(`
      id, transaction_id, title, due_date, status, target_volume, target_repaid, completed_on, status_at,
      report:monitoring_reports!milestone_report_on_same_tx(id, summary)`, { count: "exact" })
    .in("transaction_id", transactions.map((t) => t.id))
    .order("due_date")
    .order("id");
  if (error) throw new Error(`Could not load milestones: ${error.message}`);
  // Supabase caps the rows in one reply. A missing one could be the one that is overdue.
  if (count !== data.length) throw new Error(`Loaded ${data.length} of ${count} milestones`);
  const today = todayInLagos();
  return z.array(milestone).parse(data).flatMap((row) => {
    const transaction = transactions.find((t) => t.id === row.transactionId);
    return transaction ? [{ ...row, ...milestoneProgress(row, transaction, today) }] : [];
  });
}

/** How many milestones are in each state. */
export const countStates = (milestones: Milestone[]) =>
  Object.fromEntries(MILESTONE_STATES.map((state) => [state, milestones.filter((m) => m.state === state).length])) as Record<Milestone["state"], number>;
