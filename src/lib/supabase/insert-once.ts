import "server-only";
import { randomUUID } from "node:crypto";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

const UNIQUE_VIOLATION = "23505";

/**
 * Adds a row under an id its form was given when it was opened, so a double click or a retry adds nothing
 * new. If that id already holds something else, an old form was left open and now says something new, so it
 * is added as its own row.
 */
export async function insertOnce(
  supabase: SupabaseClient, table: string, id: string, row: Record<string, string | null>,
): Promise<{ id: string; error: PostgrestError | null }> {
  const { error } = await supabase.from(table).insert({ id, ...row });
  if (error?.code !== UNIQUE_VIOLATION) return { id, error };

  const { data: existing, error: readError } = await supabase
    .from(table).select(Object.keys(row).join(", ")).eq("id", id).maybeSingle<Record<string, unknown>>();
  if (readError) return { id, error: readError };
  const same = existing && Object.entries(row).every(([column, value]) =>
    typeof existing[column] === "number" ? value !== null && existing[column] === Number(value) : existing[column] === value);
  if (same) return { id, error: null };

  const savedAs = randomUUID();
  return { id: savedAs, error: (await supabase.from(table).insert({ id: savedAs, ...row })).error };
}
