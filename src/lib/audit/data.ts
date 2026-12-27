import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const PAGE_SIZE = 50;
const PAST_THE_END = "PGRST103";

const entry = z
  .object({
    id: z.string(), created_at: z.string(), actor_name: z.string().nullable(), actor_org_name: z.string().nullable(), actor_role: z.string(),
    action: z.string(), report_id: z.string().nullable(), amends_id: z.string().nullable(), metadata: z.record(z.string(), z.unknown()).nullable(),
    record_name: z.string().nullable(),
    transaction_id: z.string().nullable(), transaction_name: z.string().nullable(), transaction_unit: z.string().nullable(),
    party_names: z.record(z.string(), z.string()).nullable(),
  })
  .transform((row) => ({
    id: row.id, at: row.created_at,
    /**
     * Who did it, with their organisation if they aren't Prudent's. Work done outside the app has no
     * signed-in user. New prices can raise or settle an alert, on the server's own connection.
     */
    actor: row.actor_role === "authenticated"
      ? [...new Set([row.actor_name ?? "Unnamed user", row.actor_org_name])].filter(Boolean).join(", ")
      : row.actor_role === "service_role" ? (row.action.startsWith("risk_alerts.") ? "Market update" : "Set-up script") : "Database administrator",
    /** For example "repayments.reversed". */
    action: row.action,
    /** The report it concerns, if there is one and it still exists. */
    reportId: row.report_id,
    /** Whether that report corrects a published one. */
    amendment: row.amends_id !== null,
    /** The record's own words, such as a report's summary or a file's name. */
    record: row.record_name,
    metadata: row.metadata ?? {},
    /** The names of organisations that `metadata` gives only by id. */
    parties: row.party_names ?? {},
    transaction: row.transaction_id === null ? null : { id: row.transaction_id, name: row.transaction_name ?? "Transaction", unit: row.transaction_unit ?? "" },
  }));
export type AuditEntry = z.output<typeof entry>;

/**
 * One page of the audit log, newest first: all of it, or what was done on one transaction or one kind
 * of record. Only Prudent can read the log; row-level security returns nothing to anyone else. Entries
 * are only ever added, so moving to an older page can repeat one but never skip one.
 */
export async function listAudit({ transactionId, kind, page = 1, size = PAGE_SIZE }: { transactionId?: string; kind?: "commodity_prices"; page?: number; size?: number } = {}) {
  const supabase = await createClient();
  let query = supabase
    .from("audit_trail")
    .select("id, created_at, actor_name, actor_org_name, actor_role, action, report_id, amends_id, metadata, record_name, transaction_id, transaction_name, transaction_unit, party_names", { count: "exact" });
  if (transactionId) query = query.eq("transaction_id", transactionId);
  if (kind) query = query.eq("entity_type", kind);
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * size, page * size - 1);
  if (error?.code === PAST_THE_END) return { entries: [], total: 0, pages: 0 };
  if (error) throw new Error(`Could not load the audit trail: ${error.message}`);
  return { entries: z.array(entry).parse(data), total: count ?? 0, pages: Math.ceil((count ?? 0) / size) };
}
