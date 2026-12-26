import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Removes files that an earlier upload stored but never recorded. The database lists them, and the
 * Storage policy refuses to delete any file that has an evidence record, so a mistake here can't
 * remove evidence. If anything fails, the files stay private and the next upload tries again.
 */
export async function clearOrphans(supabase: SupabaseClient) {
  const { data: orphans } = await supabase.rpc("orphaned_evidence");
  if (!Array.isArray(orphans) || orphans.length === 0) return;
  const { data: removed } = await supabase.storage.from("evidence").remove(orphans);
  if (removed?.length) await supabase.rpc("record_evidence_cleanup", { p_files: removed.map((file) => file.name) });
}
