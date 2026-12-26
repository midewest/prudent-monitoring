"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { clearOrphans } from "./clean-up";
import { detectType, displayName, MAX_BYTES, RULES, TOO_LARGE } from "./file-rules";

export type EvidenceState = { message: string } | null;

const guid = z.guid();
const NOT_A_DRAFT = "Evidence can only change while the report is a draft. Nothing was changed.";
const NOT_PERMITTED = "42501";
const RULE_REFUSED = "P0001";

/**
 * Uploads with the user's own session, so the Storage policies decide. Not a signed upload URL: those
 * skip the policies and would still work after the report was published.
 */
export async function uploadEvidence(_previous: EvidenceState, form: FormData): Promise<EvidenceState> {
  await requireRole("prudent");

  const report = guid.safeParse(form.get("report"));
  if (!report.success) return { message: "We couldn't add that file. Reload the page and try again." };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { message: "Choose a file to upload." };
  if (file.size > MAX_BYTES) return { message: TOO_LARGE };
  const bytes = await file.arrayBuffer();
  const kind = detectType(new Uint8Array(bytes, 0, Math.min(16, bytes.byteLength)));
  if (!kind) return { message: `That isn't a file we accept. Use ${RULES}` };

  const supabase = await createClient();
  const { data: draft, error: readError } = await supabase
    .from("monitoring_reports").select("status").eq("id", report.data).maybeSingle();
  if (readError) return { message: "We couldn't add that file. Please try again." };
  if (draft?.status !== "draft") { refresh(); return { message: NOT_A_DRAFT }; }

  // The path is ours, never the user's. The policies tie it to the report by its folder.
  const id = randomUUID();
  const path = `${report.data}/${id}.${kind.extension}`;
  const bucket = supabase.storage.from("evidence");
  const { error: uploadError } = await bucket.upload(path, bytes, { contentType: kind.type, upsert: false });
  if (uploadError) return { message: "We couldn't upload that file. Please try again." };

  // Until this record exists nobody but Prudent can open the file. It is also what gets audited.
  const { error } = await supabase.from("evidence_files").insert({
    id, report_id: report.data, storage_path: path, file_name: displayName(file.name, kind.extension), file_type: kind.type,
  });
  if (error) {
    await bucket.remove([path]); // If this fails too, a later upload clears it.
    refresh();
    return { message: refusedByRule(error.code) ? NOT_A_DRAFT : "We couldn't add that file. Please try again." };
  }
  await clearOrphans(supabase);
  refresh();
  return null;
}

export async function removeEvidence(_previous: EvidenceState, form: FormData): Promise<EvidenceState> {
  await requireRole("prudent");
  const id = guid.safeParse(form.get("id"));
  if (!id.success) return { message: "We couldn't remove that file. Reload the page and try again." };

  const supabase = await createClient();
  // The record first: a file without a record is harmless, a record without its file is not.
  const { data, error } = await supabase.from("evidence_files").delete().eq("id", id.data).select("storage_path");
  if (error && !refusedByRule(error.code)) return { message: "We couldn't remove that file. Please try again." };
  refresh();
  if (error || data.length === 0) return { message: "That file is no longer there to remove, or the report is no longer a draft." };
  await supabase.storage.from("evidence").remove([data[0].storage_path]);
  return null;
}

const refusedByRule = (code: string) => code === NOT_PERMITTED || code === RULE_REFUSED;
