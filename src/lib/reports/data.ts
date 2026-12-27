import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Read as the signed-in user, so row-level security decides which rows come back: Prudent sees every
// report, an investor or investee only published ones on their own transactions.
const status = z.enum(["draft", "verified", "published"]);
export type ReportStatus = z.output<typeof status>;

const person = z.object({ full_name: z.string().nullable() }).nullable();
const signature = (by: z.output<typeof person>, at: string | null) => at && { by: by?.full_name ?? null, at };

const listed = z
  .object({
    id: z.string(), transaction_id: z.string(), status, summary: z.string().nullable(), reported_volume: z.number().nullable(),
    created_at: z.string(), published_at: z.string().nullable(), amends_id: z.string().nullable(), amendment_reason: z.string().nullable(),
  })
  .transform((row) => ({
    id: row.id, transactionId: row.transaction_id, status: row.status, summary: row.summary,
    /** The published report this one corrects, if it is an amendment, and why. */
    amendsId: row.amends_id, amendmentReason: row.amendment_reason,
    /** What was reported. It counts as verified only once the report is published. */
    reportedVolume: row.reported_volume,
    createdAt: row.created_at, publishedAt: row.published_at,
  }));
export type ListedReport = z.output<typeof listed>;

const LISTED = "id, transaction_id, status, summary, reported_volume, created_at, published_at, amends_id, amendment_reason";

/** The reports published most recently on any transaction the signed-in user may see. */
export async function latestReports(count: number): Promise<ListedReport[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("monitoring_reports")
    .select(LISTED)
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .order("id")
    .limit(count);
  if (error) throw new Error(`Could not load reports: ${error.message}`);
  return z.array(listed).parse(data);
}

/** The reports on one transaction that the signed-in user may see, newest first. */
export async function listReports(transactionId: string): Promise<ListedReport[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("monitoring_reports")
    .select(LISTED)
    .eq("transaction_id", transactionId)
    .order("created_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load reports: ${error.message}`);
  return z.array(listed).parse(data);
}

const report = z
  .object({
    id: z.string(), transaction_id: z.string(), status,
    summary: z.string().nullable(), findings: z.string().nullable(), reported_volume: z.number().nullable(),
    created_at: z.string(), verified_at: z.string().nullable(), published_at: z.string().nullable(), updated_at: z.string(),
    amends_id: z.string().nullable(), amendment_reason: z.string().nullable(),
    author: person, verifier: person, publisher: person,
    evidence_files: z.array(z.object({ id: z.string(), file_name: z.string(), created_at: z.string() })),
  })
  .transform((row) => ({
    id: row.id, transactionId: row.transaction_id, status: row.status,
    summary: row.summary, findings: row.findings, reportedVolume: row.reported_volume,
    amendsId: row.amends_id, amendmentReason: row.amendment_reason,
    /** Changes whenever the report or its evidence does. Kept as text: a Date would drop microseconds. */
    version: row.updated_at,
    created: { by: row.author?.full_name ?? null, at: row.created_at },
    verified: signature(row.verifier, row.verified_at),
    published: signature(row.publisher, row.published_at),
    evidence: row.evidence_files
      .map((file) => ({ id: file.id, name: file.file_name, addedAt: file.created_at }))
      .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id)),
  }));
export type Report = z.output<typeof report>;

/** One report, or null if it does not exist or the signed-in user may not see it. */
export async function getReport(id: string): Promise<Report | null> {
  if (!z.guid().safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("monitoring_reports")
    .select(`
      id, transaction_id, status, summary, findings, reported_volume, created_at, verified_at, published_at, updated_at, amends_id, amendment_reason,
      author:profiles!monitoring_reports_created_by_fkey(full_name),
      verifier:profiles!monitoring_reports_verified_by_fkey(full_name),
      publisher:profiles!monitoring_reports_published_by_fkey(full_name),
      evidence_files(id, file_name, created_at)`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the report: ${error.message}`);
  return data && report.parse(data);
}
